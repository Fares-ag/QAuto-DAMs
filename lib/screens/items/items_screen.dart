import 'dart:async';
import 'dart:math' as math;

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_cache_manager/flutter_cache_manager.dart';
import 'package:provider/provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/firestore_models.dart';
import '../../models/item_status.dart';
import '../../providers/permission_providers.dart';
import '../../providers/service_providers.dart';
import '../../services/firebase_services.dart';
import '../../services/cache_service.dart';
import '../../services/item_list_sync.dart';
import '../../theme/app_theme.dart';
import '../../utils/network_utils.dart';
import '../../utils/operator_layout.dart';
import '../../utils/responsive_helper.dart';
import '../../utils/app_spacing.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/error_retry_widget.dart';
import '../../widgets/network_error_widget.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';
import '../qr/bulk_qr_print_screen.dart';
import '../qr/qr_scanner_screen.dart';
import 'all_items_screen.dart';
import 'bulk_assign_screen.dart';
import 'item_detail_screen.dart';

// Custom cache manager for faster image loading with optimized settings
final _imageCacheManager = CacheManager(
  Config(
    'item_images',
    stalePeriod: const Duration(days: 30), // Longer cache for faster loads
    maxNrOfCacheObjects: 500, // More cached images
  ),
);

class ItemsScreen extends ConsumerStatefulWidget {
  const ItemsScreen({super.key});

  @override
  ConsumerState<ItemsScreen> createState() => _ItemsScreenState();
}

class _ItemsScreenState extends ConsumerState<ItemsScreen> {
  final TextEditingController _searchCtrl = TextEditingController();
  static const String _filtersCacheKey = 'items_filters_v1';
  String? _selectedDeptId;
  String? _selectedCategoryId;
  String? _selectedStatus;
  // Check-out filter: null (all), [_checkoutFilterOut] or
  // [_checkoutFilterOverdue].
  String? _checkoutFilter;
  static const String _checkoutFilterOut = 'checked_out';
  static const String _checkoutFilterOverdue = 'overdue';
  List<Department> _departments = const [];
  List<Category> _categories = const [];
  // Cache department/category lookups for O(1) access instead of O(n) firstWhere
  Map<String, Department> _deptMap = {};

  /// Staff id → name, for "Assigned to …" (the item stores the id).
  Map<String, String> _staffNames = const {};

  /// Lets a page change start the new page at its top.
  final ScrollController _listController = ScrollController();
  Map<String, Category> _catMap = {};
  Map<String, Department> _deptNameMapLower = {};
  Map<String, Category> _catNameMapLower = {};
  bool _isGridView = false;
  String _sortBy = 'name';
  bool _sortAscending = true;
  bool _filtersExpanded = false;
  Timer? _searchDebounce;

  // ── Items state ──────────────────────────────────────────────────────────
  // _rawItems = full accumulated list from all loaded pages.
  // _visibleItems = filtered/sorted projection of _rawItems (client-side only).
  final List<InventoryItem> _rawItems = [];
  List<InventoryItem> _visibleItems = const [];
  bool _isLoading = false;
  bool _isLoadingMore = false;
  // Progressive loading: pages of _pageSize items loaded one at a time.
  // _allLoaded = true once the last page arrives.
  static const int _pageSize = 50;
  bool _allLoaded = false;
  Object? _error;

  // Bumped every time a network load starts. A load that finds the counter
  // has moved on drops its result, so a slow earlier load can never overwrite
  // a newer one.
  int _loadGeneration = 0;
  // True while a refresh runs behind a list that is already on screen.
  bool _isSilentRefreshing = false;

  // Live updates: a listener for items created or changed since the list was
  // loaded, merged into [_rawItems] by id. See [ItemChangeFeed].
  ItemChangeFeed? _feed;
  // Items reported deleted while a load is in flight, so a page that was read
  // before the delete cannot put them back.
  final Set<String> _removedDuringLoad = <String>{};

  // Display pagination (separate from the network fetch page size above):
  // _visibleItems is sliced into fixed-size pages, navigated via the
  // pagination bar at the bottom of the list instead of showing everything
  // at once.
  static const int _itemsPerPage = 20;
  int _currentPage = 1;

  // Memoized stats - recomputed only when _visibleItems reference changes.
  Map<String, int>? _statsCache;
  List<InventoryItem>? _statsCacheKey;

  // Track when we last fetched from network so we can skip redundant
  // background refetches if the cache is fresh (<5 min old).
  DateTime? _lastNetworkFetch;
  static const Duration _networkFreshness = Duration(minutes: 5);

  final _cache = CacheService.instance;

  @override
  void initState() {
    super.initState();
    _restoreFilters();
    Future.microtask(_bootstrapFilters);
    _searchCtrl.addListener(_onSearchChanged);
    _loadItems();
  }

  void _onSearchChanged() {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 250), () {
      if (!mounted) return;
      // Local filter only - no network call. Search filtering is instant
      // because all items are already in memory.
      _currentPage = 1;
      _applyFiltersAndSort();
      _persistFilters();
    });
  }

  void _restoreFilters() {
    final cached = _cache.get<Map<String, dynamic>>(_filtersCacheKey);
    if (cached == null) return;
    setState(() {
      _selectedDeptId = cached['deptId'] as String?;
      _selectedCategoryId = cached['categoryId'] as String?;
      final cachedStatus = cached['status'] as String?;
      _selectedStatus =
          ItemStatus.all.contains(cachedStatus) ? cachedStatus : null;
      final cachedCheckout = cached['checkout'] as String?;
      _checkoutFilter = (cachedCheckout == _checkoutFilterOut ||
              cachedCheckout == _checkoutFilterOverdue)
          ? cachedCheckout
          : null;
      _sortBy = (cached['sortBy'] as String?) ?? _sortBy;
      _sortAscending = (cached['sortAscending'] as bool?) ?? _sortAscending;
      _isGridView = (cached['gridView'] as bool?) ?? _isGridView;
      _filtersExpanded =
          (cached['filtersExpanded'] as bool?) ?? _filtersExpanded;
      final search = cached['search'] as String?;
      if (search != null && search.isNotEmpty) {
        _searchCtrl.text = search;
      }
    });
  }

  void _persistFilters() {
    _cache.set(_filtersCacheKey, <String, dynamic>{
      'deptId': _selectedDeptId,
      'categoryId': _selectedCategoryId,
      'status': _selectedStatus,
      'checkout': _checkoutFilter,
      'sortBy': _sortBy,
      'sortAscending': _sortAscending,
      'gridView': _isGridView,
      'filtersExpanded': _filtersExpanded,
      'search': _searchCtrl.text.trim(),
    });
  }

  /// Full resync from the network. Use only for the explicit refresh button
  /// or pull-to-refresh - NOT for filter/sort/search changes.
  ///
  /// The list stays on screen while the fresh copy loads and is swapped in
  /// when complete; the skeleton only shows when there is nothing to keep.
  /// Completes when the refresh has finished, so pull-to-refresh keeps its
  /// indicator up for the right amount of time.
  Future<void> _refreshItems() async {
    if (!mounted) return;
    await _fetchItemsProgressively(
      showSpinner: _rawItems.isEmpty,
      userInitiated: true,
    );
  }

  // ── Live updates ─────────────────────────────────────────────────────────

  /// (Re)starts the change listener from the newest data now in the list.
  /// If it cannot start or later fails, the list simply stops updating on its
  /// own and manual refresh keeps working.
  void _startLiveSync() {
    if (!mounted) return;
    try {
      final feed =
          _feed ??= ItemChangeFeed(firestore: ref.read(firestoreProvider));
      feed.start(
        since: ItemListSync.listenFrom(_rawItems, now: DateTime.now()),
        onChanges: _onLiveChanges,
        onError: (error) => debugPrint(
            'Live item updates stopped ($error); refresh still works.'),
      );
    } catch (e) {
      debugPrint('Live item updates unavailable: $e');
    }
  }

  /// Folds created/changed/deleted items into the list without a reload.
  void _onLiveChanges(ItemChangeBatch batch) {
    if (!mounted || batch.isEmpty) return;
    _removedDuringLoad.addAll(batch.removedIds);
    for (final item in batch.upserts) {
      _removedDuringLoad.remove(item.id);
    }
    final merged = ItemListSync.applyBatch(_rawItems, batch);
    _rawItems
      ..clear()
      ..addAll(merged);
    _applyFiltersAndSort();
    if (_allLoaded) {
      // Keep the shared in-memory copy current for other screens.
      _cache.set(
        CacheKeys.items(null, null),
        List<InventoryItem>.from(_rawItems),
        ttl: const Duration(minutes: 30),
      );
    }
  }

  /// Called when the detail page for [itemId] closes. A delete made there is
  /// not visible to the change listener unless the item was recently edited,
  /// so look the item up once (local cache first) and drop it if it is gone.
  Future<void> _onItemDetailClosed(String itemId) async {
    final feed = _feed;
    if (feed == null) return;
    final batch = await feed.refetch(itemId, preferCache: true);
    if (batch == null || !mounted) return;
    _onLiveChanges(batch);
  }

  /// Apply filters + sort to the in-memory raw item list. This is local only,
  /// no network calls. Runs in microtask so chained filter changes coalesce.
  void _applyFiltersAndSort() {
    if (!mounted) return;
    final raw = _rawItems;
    if (raw.isEmpty) {
      if (_visibleItems.isNotEmpty) {
        setState(() {
          _visibleItems = const [];
          _statsCacheKey = null;
          _statsCache = null;
        });
      }
      return;
    }

    final searchQuery = _searchCtrl.text.trim().toLowerCase();
    final hasSearch = searchQuery.isNotEmpty;
    final dept = (_selectedDeptId != null && _selectedDeptId!.isNotEmpty)
        ? _deptMap[_selectedDeptId!]
        : null;
    final cat = (_selectedCategoryId != null && _selectedCategoryId!.isNotEmpty)
        ? _catMap[_selectedCategoryId!]
        : null;
    final statusLower = (_selectedStatus != null && _selectedStatus!.isNotEmpty)
        ? _selectedStatus!.toLowerCase()
        : null;
    final checkoutFilter = _checkoutFilter;
    final now = DateTime.now();

    // Single pass filter (avoids multiple .where().toList() copies).
    final filtered = <InventoryItem>[];
    for (final item in raw) {
      if (checkoutFilter == _checkoutFilterOut && !item.isCheckedOut) continue;
      if (checkoutFilter == _checkoutFilterOverdue && !item.isOverdueAt(now)) {
        continue;
      }
      if (dept != null && !_matchesDepartment(item, dept)) continue;
      if (cat != null && !_matchesCategory(item, cat)) continue;
      // Through normalize, so older "available" rows count as active, the
      // way their row label and the Available tile already treat them.
      if (statusLower != null &&
          ItemStatus.normalize(item.status) != statusLower) {
        continue;
      }
      if (hasSearch) {
        final name = item.name.toLowerCase();
        final asset = item.assetId.toLowerCase();
        final desc = (item.description ?? '').toLowerCase();
        if (!name.contains(searchQuery) &&
            !asset.contains(searchQuery) &&
            !desc.contains(searchQuery)) {
          continue;
        }
      }
      filtered.add(item);
    }

    filtered.sort((a, b) {
      int comparison;
      switch (_sortBy) {
        case 'assetId':
          comparison = a.assetId.compareTo(b.assetId);
          break;
        case 'status':
          comparison = (a.status ?? '').compareTo(b.status ?? '');
          break;
        case 'purchaseDate':
          if (a.purchaseDate == null && b.purchaseDate == null) {
            comparison = 0;
          } else if (a.purchaseDate == null) {
            comparison = 1;
          } else if (b.purchaseDate == null) {
            comparison = -1;
          } else {
            comparison = a.purchaseDate!.compareTo(b.purchaseDate!);
          }
          break;
        case 'name':
        default:
          comparison = a.name.compareTo(b.name);
      }
      return _sortAscending ? comparison : -comparison;
    });

    setState(() {
      _visibleItems = filtered;
      // Invalidate stats memoization since visible set changed.
      _statsCacheKey = null;
      _statsCache = null;
    });
  }

  Future<void> _bootstrapFilters() async {
    try {
      // Load in parallel for better performance
      final deptSvc = context.read<DepartmentService>();
      final catSvc = context.read<CatalogService>();
      final staffSvc = context.read<StaffService>();
      final results = await Future.wait([
        // Inactive departments included: items may still belong to one, and
        // their rows should show its name, not its id.
        deptSvc.listDepartments(includeInactive: true),
        catSvc.listCategories(includeInactive: true),
      ]);
      final ds = results[0] as List<Department>;
      final cs = results[1] as List<Category>;
      var staffNames = const <String, String>{};
      try {
        final staff = await staffSvc.listStaff(activeOnly: false);
        staffNames = {for (final s in staff) s.id: s.displayName};
      } catch (e) {
        debugPrint('Items: staff names not loaded: $e');
      }
      if (!context.mounted) return;
      // Build lookup maps for O(1) access
      final deptMap = <String, Department>{};
      final catMap = <String, Category>{};
      final deptNameMapLower = <String, Department>{};
      final catNameMapLower = <String, Category>{};
      for (final dept in ds) {
        deptMap[dept.id] = dept;
        deptNameMapLower[dept.name.trim().toLowerCase()] = dept;
      }
      for (final cat in cs) {
        catMap[cat.id] = cat;
        catNameMapLower[cat.name.trim().toLowerCase()] = cat;
      }

      setState(() {
        // Only active departments are offered as a filter.
        _departments = ds.where((d) => d.isActive).toList();
        _categories = cs;
        _staffNames = staffNames;
        _deptMap = deptMap;
        _catMap = catMap;
        _deptNameMapLower = deptNameMapLower;
        _catNameMapLower = catNameMapLower;
      });
      // Re-apply filters now that dept/cat lookups are populated (only changes
      // visible items if a filter relies on these maps).
      if (_rawItems.isNotEmpty) {
        _applyFiltersAndSort();
      }
    } catch (_) {
      // best-effort; keep UI functional without filters loaded
    }
  }

  bool _matchesDepartment(InventoryItem item, Department dept) {
    final itemDept = item.departmentId.trim();
    if (itemDept.isEmpty) return false;
    if (itemDept == dept.id) return true;
    return itemDept.toLowerCase() == dept.name.trim().toLowerCase();
  }

  bool _matchesCategory(InventoryItem item, Category cat) {
    final itemCat = item.categoryId.trim();
    if (itemCat.isEmpty) return false;
    if (itemCat == cat.id) return true;
    return itemCat.toLowerCase() == cat.name.trim().toLowerCase();
  }

  String _departmentLabelFor(InventoryItem item) {
    final deptId = item.departmentId.trim();
    if (deptId.isEmpty) return 'Unassigned';
    final byId = _deptMap[deptId];
    if (byId != null) return byId.name;
    final byName = _deptNameMapLower[deptId.toLowerCase()];
    if (byName != null) return byName.name;
    return deptId;
  }

  /// The name for an item's assignee, or null to show what is stored.
  String? _assigneeLabelFor(InventoryItem item) {
    final stored = item.assignedTo?.trim() ?? '';
    return stored.isEmpty ? null : _staffNames[stored];
  }

  String _categoryLabelFor(InventoryItem item) {
    final catId = item.categoryId.trim();
    if (catId.isEmpty) return 'Uncategorized';
    final byId = _catMap[catId];
    if (byId != null) return byId.name;
    final byName = _catNameMapLower[catId.toLowerCase()];
    if (byName != null) return byName.name;
    return catId;
  }

  /// First load: show whatever is cached straight away, then bring it up to
  /// date from the network and start listening for changes.
  Future<void> _loadItems() async {
    if (_isLoading) return;
    if (!mounted) return;

    // Tier 1: in-memory cache — synchronous, instant.
    final cached = _cache.get<List<InventoryItem>>(CacheKeys.items(null, null));
    if (cached != null && cached.isNotEmpty) {
      setState(() {
        _rawItems
          ..clear()
          ..addAll(cached);
        // Treat the cache as a full load so UI shows all items immediately.
        _allLoaded = true;
        _isLoading = false;
      });
      _applyFiltersAndSort();
      _startLiveSync();

      // Skip background refetch if we already loaded recently this session.
      final lastFetch = _lastNetworkFetch;
      if (lastFetch != null &&
          DateTime.now().difference(lastFetch) < _networkFreshness) {
        return;
      }
      // Silent background refresh, swapped in when complete.
      unawaited(_fetchItemsProgressively(showSpinner: false));
      return;
    }

    // Tier 2: Firestore disk cache — instant if items were ever loaded before.
    final generation = _loadGeneration;
    try {
      final catalog = context.read<CatalogService>();
      final disk = await catalog.listAllItemsFromDisk();
      // A refresh started while the disk read was running: let it win.
      if (!mounted || generation != _loadGeneration) return;
      if (disk.isNotEmpty) {
        _cache.set(
          CacheKeys.items(null, null),
          disk,
          ttl: const Duration(minutes: 30),
        );
        setState(() {
          _rawItems
            ..clear()
            ..addAll(disk);
          _allLoaded = true;
          _isLoading = false;
        });
        _applyFiltersAndSort();
        _startLiveSync();
        unawaited(_fetchItemsProgressively(showSpinner: false));
        return;
      }
    } catch (_) {/* fall through to network */}
    if (!mounted || generation != _loadGeneration) return;

    // Tier 3: nothing cached — foreground progressive load with skeleton.
    await _fetchItemsProgressively(showSpinner: true);
  }

  /// Reads every item from the network, [_pageSize] at a time.
  ///
  /// With [showSpinner] (nothing on screen yet) each page is shown as it
  /// arrives, so the first items appear quickly. Otherwise the current list
  /// stays put and the fresh copy replaces it in one step when the last page
  /// is in — no shrinking list, no flicker.
  ///
  /// Only the most recent call may touch the list: every call takes a new
  /// [_loadGeneration] and gives up as soon as it is no longer the latest.
  Future<void> _fetchItemsProgressively({
    required bool showSpinner,
    bool userInitiated = false,
  }) async {
    if (!mounted) return;
    final generation = ++_loadGeneration;
    bool isCurrent() => mounted && generation == _loadGeneration;

    final catalog = context.read<CatalogService>();
    // Only a refresh the user started reports failures, and only those run
    // after the first build. The automatic one can start inside initState,
    // where looking up inherited widgets is not allowed.
    final messenger =
        userInitiated ? ScaffoldMessenger.maybeOf(context) : null;
    _removedDuringLoad.clear();
    // Listen from now, so changes made while the pages arrive are not missed.
    if (!(_feed?.isRunning ?? false)) _startLiveSync();

    setState(() {
      _error = null;
      _isLoading = showSpinner;
      _isLoadingMore = false;
      _isSilentRefreshing = !showSpinner;
      if (showSpinner) _allLoaded = false;
    });

    final fetched = <InventoryItem>[];
    String? cursorName;
    String? cursorId;

    try {
      // Offline, a query answers from the local cache, which may hold only
      // part of the collection. Never let that replace a full list.
      final hasNet = await NetworkUtils.hasInternetConnection();
      if (!isCurrent()) return;
      if (!hasNet) throw Exception('No internet connection');
      if (showSpinner) setState(() => _isLoadingMore = true);

      while (true) {
        final page = await catalog.listItemsPage(
          limit: _pageSize,
          startAfterName: cursorName,
          startAfterId: cursorId,
        );
        if (!isCurrent()) return;

        fetched.addAll(page);
        if (page.isNotEmpty) {
          cursorName = page.last.name;
          cursorId = page.last.id;
        }
        final isLastPage = page.length < _pageSize;

        if (showSpinner) {
          // Fold the page into what is on screen by id: a live change may
          // already have delivered some of these items.
          final merged = ItemListSync.merge(
            _rawItems,
            page,
            removedIds: _removedDuringLoad,
          );
          setState(() {
            _rawItems
              ..clear()
              ..addAll(merged);
            _allLoaded = isLastPage;
            _isLoading = false;
            _isLoadingMore = !isLastPage;
          });
          // Re-filter/sort after each batch so new items appear immediately.
          _applyFiltersAndSort();
        } else if (isLastPage) {
          // The fresh copy is the truth (it also drops items deleted on other
          // devices). Keep only live changes that landed during the fetch and
          // are newer than the page that was read.
          final merged = ItemListSync.merge(
            fetched,
            _rawItems,
            removedIds: _removedDuringLoad,
            appendNew: false,
            incomingMustBeNewer: true,
          );
          setState(() {
            _rawItems
              ..clear()
              ..addAll(merged);
            _allLoaded = true;
            _isSilentRefreshing = false;
          });
          _applyFiltersAndSort();
        }

        if (!isLastPage) {
          if (showSpinner) {
            // Let other screens see partial results while the rest arrives.
            _cache.set(
              CacheKeys.items(null, null),
              List<InventoryItem>.from(_rawItems),
              ttl: const Duration(minutes: 30),
            );
          }
          continue;
        }

        // Last page: persist once (repeated SharedPreferences writes for
        // hundreds of items per fetch would be wasteful).
        if (_rawItems.isNotEmpty) {
          _cache.setAndPersist<InventoryItem>(
            CacheKeys.items(null, null),
            List<InventoryItem>.from(_rawItems),
            (i) => i.toCacheJson(),
            (i) => i.id,
            ttl: const Duration(minutes: 30),
          );
        } else {
          _cache.remove(CacheKeys.items(null, null));
        }
        _lastNetworkFetch = DateTime.now();
        _removedDuringLoad.clear();
        // Restart the listener from the newest server stamp just read, so it
        // also covers anything that changed while the pages were loading.
        _startLiveSync();
        break;
      }
    } catch (e) {
      if (!isCurrent()) return;
      if (showSpinner) {
        setState(() {
          _isLoading = false;
          _isLoadingMore = false;
          _error = e;
        });
      } else {
        debugPrint('Background items refresh error: $e');
        setState(() => _isSilentRefreshing = false);
        if (userInitiated) {
          messenger?.showSnackBar(
            SnackBar(
              content: Text(
                'Could not refresh, so this is the last loaded list. '
                '${NetworkUtils.getErrorMessage(e)}',
              ),
            ),
          );
        }
      }
    }
  }

  // Single-pass stats calculation, memoized by list reference to avoid
  // re-iterating on every rebuild (theme changes, FAB taps, etc).
  Map<String, int> _calculateStats(List<InventoryItem> items) {
    if (identical(_statsCacheKey, items) && _statsCache != null) {
      return _statsCache!;
    }

    int assigned = 0;
    int available = 0;
    int maintenance = 0;
    for (final item in items) {
      if (item.assignedTo != null && item.assignedTo!.isNotEmpty) {
        assigned++;
      }
      // "Available" = in service and not assigned to anyone.
      final status = ItemStatus.normalize(item.status);
      final isAssigned =
          item.assignedTo != null && item.assignedTo!.isNotEmpty;
      if (status == ItemStatus.active && !isAssigned) {
        available++;
      } else if (status == ItemStatus.maintenance) {
        maintenance++;
      }
    }

    final stats = <String, int>{
      'total': items.length,
      'assigned': assigned,
      'available': available,
      'maintenance': maintenance,
    };
    _statsCache = stats;
    _statsCacheKey = items;
    return stats;
  }

  @override
  void dispose() {
    _loadGeneration++; // abandon any load still in flight
    _feed?.stop();
    _searchDebounce?.cancel();
    _searchCtrl.removeListener(_onSearchChanged);
    _searchCtrl.dispose();
    _listController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(bottom: false, child: _buildBody()),
    );
  }

  /// Second-line label for a row: the department, or the category when the
  /// item has no department.
  String _placeLabelFor(InventoryItem item) {
    if (item.departmentId.trim().isNotEmpty) return _departmentLabelFor(item);
    if (item.categoryId.trim().isNotEmpty) return _categoryLabelFor(item);
    return '';
  }

  double _horizontalPadding(BuildContext context) =>
      math.max(ResponsiveHelper.responsivePadding(context).left, 20);

  /// Opens the full asset list from whatever is cached, so it shows at once.
  void _openAllAssets() {
    final cached = _cache.get<List<InventoryItem>>(CacheKeys.items(null, null));
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => AllItemsScreen(
          items: cached ?? _rawItems,
          // The whole collection, so its filters can run locally.
          itemsAreComplete: _allLoaded,
        ),
      ),
    );
  }

  void _toggleGridView() {
    setState(() {
      _isGridView = !_isGridView;
    });
    _persistFilters();
  }

  /// Secondary actions, kept one tap away behind the header's "more" button.
  Future<void> _showActionsSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      showDragHandle: true,
      builder: (sheetContext) {
        void run(VoidCallback action) {
          Navigator.of(sheetContext).pop();
          if (mounted) action();
        }

        return SafeArea(
          child: ListView(
            shrinkWrap: true,
            padding: const EdgeInsets.only(bottom: 8),
            children: [
              ListTile(
                leading: const Icon(Icons.view_list_rounded),
                title: const Text('View all assets'),
                onTap: () => run(_openAllAssets),
              ),
              ListTile(
                leading: const Icon(Icons.manage_search_rounded),
                title: const Text('Advanced search'),
                onTap: () => run(() {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => AllItemsScreen(items: _visibleItems),
                    ),
                  );
                }),
              ),
              ListTile(
                leading: const Icon(Icons.qr_code_scanner_rounded),
                title: const Text('Scan QR code'),
                onTap: () => run(() {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const QrScannerScreen(),
                    ),
                  );
                }),
              ),
              ItemManagementOnly(
                child: ListTile(
                  leading: const Icon(Icons.print_outlined),
                  title: const Text('Print QR codes'),
                  onTap: () => run(() {
                    Navigator.of(context)
                        .pushNamed(BulkQrPrintScreen.routeName);
                  }),
                ),
              ),
              ItemManagementOnly(
                child: ListTile(
                  leading: const Icon(Icons.group_add_outlined),
                  title: const Text('Bulk assign'),
                  onTap: () => run(() {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const BulkAssignScreen(),
                      ),
                    );
                  }),
                ),
              ),
              ListTile(
                leading: Icon(_isGridView
                    ? Icons.view_agenda_outlined
                    : Icons.grid_view_rounded),
                title: Text(_isGridView ? 'List view' : 'Grid view'),
                onTap: () => run(_toggleGridView),
              ),
              ListTile(
                leading: const Icon(Icons.refresh_rounded),
                title: const Text('Refresh'),
                onTap: () => run(_refreshItems),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildHeader(BuildContext context) {
    final count = porcelainCount(_rawItems.length);
    return PorcelainPageHeader(
      eyebrow: _rawItems.isEmpty
          ? null
          : '$count${_allLoaded ? '' : '+'} ${_rawItems.length == 1 ? 'asset' : 'assets'}',
      title: 'Items',
      actions: [
        PorcelainIconButton(
          icon: Icons.more_horiz_rounded,
          tooltip: 'More actions',
          onPressed: _showActionsSheet,
        ),
        ItemManagementOnly(
          child: PorcelainInkButton(
            icon: Icons.add_rounded,
            tooltip: 'Add item',
            onPressed: () => Navigator.of(context).pushNamed('/items/add'),
          ),
        ),
      ],
    );
  }

  Widget _buildBody() {
    final hPad = _horizontalPadding(context);

    if (_isLoading && _rawItems.isEmpty) {
      return SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(hPad, 20, hPad, AppSpacing.lg),
        child: Column(
          children: [
            _buildHeader(context),
            AppSpacing.gapXl,
            const SkeletonList(itemCount: 8, itemHeight: 80),
          ],
        ),
      );
    }

    if (_error != null && _rawItems.isEmpty) {
      return NetworkUtils.isNetworkError(_error!)
          ? NetworkErrorWidget(
              error: _error!,
              onRetry: _refreshItems,
            )
          : ErrorRetryWidget(
              message: NetworkUtils.getErrorMessage(_error!),
              onRetry: _refreshItems,
            );
    }

    final items = _visibleItems;
    final stats = _calculateStats(items);

    // Counts for the quick filter chips, over everything loaded (not just
    // the filtered view).
    final now = DateTime.now();
    var outCount = 0;
    var overdueCount = 0;
    for (final item in _rawItems) {
      if (!item.isCheckedOut) continue;
      outCount++;
      if (item.isOverdueAt(now)) overdueCount++;
    }

    // Slice the filtered list into a fixed-size page. _currentPage is
    // clamped here (rather than mutated) so a shrinking filtered set never
    // throws — it self-corrects once the user picks a valid page again.
    final totalPages =
        items.isEmpty ? 1 : (items.length / _itemsPerPage).ceil();
    final currentPage = _currentPage < 1
        ? 1
        : (_currentPage > totalPages ? totalPages : _currentPage);
    final pageStart = (currentPage - 1) * _itemsPerPage;
    final pageEndUnclamped = pageStart + _itemsPerPage;
    final pageEnd =
        pageEndUnclamped > items.length ? items.length : pageEndUnclamped;
    final pageItems = items.sublist(pageStart, pageEnd);

    final role = ref.watch(currentUserDataProvider).valueOrNull?.role;
    final compact = isOperatorLayoutRole(role);

    // Room for the floating navigation bar under the last row.
    final bottomInset = math.max(
      rootShellTabScrollBottomInset(context, compact: compact),
      110 + MediaQuery.paddingOf(context).bottom,
    );

    return RefreshIndicator(
      onRefresh: _refreshItems,
      child: CustomScrollView(
        controller: _listController,
        // Keep ~1.5 viewports of items rendered above and below the visible
        // area so quick scrolls don't tear down image widgets and force a
        // re-decode when scrolling back. Pairs with memCacheWidth limits and
        // the 500 MB global imageCache configured in main.dart.
        cacheExtent: MediaQuery.of(context).size.height * 1.5,
        slivers: [
          // Background refresh behind a list that is already on screen: a
          // hairline bar, so nothing jumps.
          if (_isSilentRefreshing)
            const SliverToBoxAdapter(
              child: LinearProgressIndicator(minHeight: 2),
            ),

          SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.fromLTRB(hPad, 20, hPad, 0),
              child: _buildHeader(context),
            ),
          ),

          // Progressive-load progress banner — only shown while loading pages.
          if (_isLoadingMore || (!_allLoaded && _rawItems.isNotEmpty))
            SliverToBoxAdapter(
              child: _LoadingProgressBanner(
                loaded: _rawItems.length,
                allLoaded: _allLoaded,
              ),
            ),

          // Search and Filters
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.only(top: 18),
              child: _EnhancedFiltersBar(
                horizontalPadding: hPad,
                searchController: _searchCtrl,
                departments: _departments,
                categories: _categories,
                selectedDeptId: _selectedDeptId,
                selectedCategoryId: _selectedCategoryId,
                selectedStatus: _selectedStatus,
                checkoutFilter: _checkoutFilter,
                outCount: outCount,
                overdueCount: overdueCount,
                onCheckoutFilterChanged: (value) {
                  _checkoutFilter = value;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                  // Needed when the filtered list was and stays empty.
                  setState(() {});
                },
                onQuickFiltersCleared: () {
                  _checkoutFilter = null;
                  _selectedStatus = null;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                  setState(() {});
                },
                sortBy: _sortBy,
                sortAscending: _sortAscending,
                filtersExpanded: _filtersExpanded,
                onFiltersToggle: () {
                  setState(() {
                    _filtersExpanded = !_filtersExpanded;
                  });
                  _persistFilters();
                },
                onDeptChanged: (deptId) {
                  _selectedDeptId =
                      (deptId == null || deptId.isEmpty) ? null : deptId;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                },
                onCategoryChanged: (catId) {
                  _selectedCategoryId =
                      (catId == null || catId.isEmpty) ? null : catId;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                },
                onStatusChanged: (status) {
                  _selectedStatus =
                      (status == null || status.isEmpty) ? null : status;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                  // The chip must show its new state even when the filtered
                  // list was and stays empty.
                  setState(() {});
                },
                onSortChanged: (sortBy, ascending) {
                  _sortBy = sortBy;
                  _sortAscending = ascending;
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                },
                onClear: () {
                  _selectedDeptId = null;
                  _selectedCategoryId = null;
                  _selectedStatus = null;
                  _checkoutFilter = null;
                  _searchCtrl.clear();
                  _currentPage = 1;
                  _persistFilters();
                  _applyFiltersAndSort();
                  setState(() {});
                },
              ),
            ),
          ),

          // Quick Stats: one quiet card.
          SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.fromLTRB(hPad, 14, hPad, 0),
              child: _QuickStatsCard(stats: stats, allLoaded: _allLoaded),
            ),
          ),

          // Items List/Grid
          if (items.isEmpty && !_isLoading)
            SliverFillRemaining(
              hasScrollBody: false,
              child: EmptyState(
                icon: Icons.inventory_2_outlined,
                title: 'No items found',
                message: _allLoaded
                    ? 'Try adjusting your filters or add a new item.'
                    : 'Still loading items, try again in a moment.',
                // Offered only when the inventory itself is empty; with a
                // search or filter on, "add" is not the way out.
                action: _allLoaded && _rawItems.isEmpty
                    ? ItemManagementOnly(
                        child: FilledButton.icon(
                          onPressed: () =>
                              Navigator.of(context).pushNamed('/items/add'),
                          icon: const Icon(Icons.add_rounded),
                          label: const Text('Add First Item'),
                        ),
                      )
                    : null,
              ),
            )
          else if (_isGridView)
            SliverPadding(
              padding: EdgeInsets.fromLTRB(hPad, 16, hPad, 0),
              sliver: SliverGrid(
                gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount:
                      math.max(2, ResponsiveHelper.gridColumns(context)),
                  crossAxisSpacing: 12,
                  mainAxisSpacing: 12,
                  childAspectRatio:
                      ResponsiveHelper.isMobile(context) ? 0.75 : 0.85,
                ),
                delegate: SliverChildBuilderDelegate(
                  (context, index) {
                    if (index >= pageItems.length) return null;
                    final item = pageItems[index];
                    return RepaintBoundary(
                      key: ValueKey(item.id),
                      child: _ItemCard(
                        item: item,
                        departmentLabel: _placeLabelFor(item),
                        assigneeLabel: _assigneeLabelFor(item),
                        onDetailClosed: () => _onItemDetailClosed(item.id),
                      ),
                    );
                  },
                  childCount: pageItems.length,
                  addAutomaticKeepAlives: false,
                  addRepaintBoundaries: false,
                  findChildIndexCallback: (key) {
                    if (key is ValueKey<String>) {
                      final idx =
                          pageItems.indexWhere((i) => i.id == key.value);
                      return idx >= 0 ? idx : null;
                    }
                    return null;
                  },
                ),
              ),
            )
          else
            SliverPadding(
              padding: EdgeInsets.fromLTRB(hPad, 16, hPad, 0),
              sliver: SliverList(
                delegate: SliverChildBuilderDelegate(
                  (context, index) {
                    if (index >= pageItems.length) return null;
                    final item = pageItems[index];
                    return RepaintBoundary(
                      key: ValueKey(item.id),
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: _EnhancedItemCard(
                          item: item,
                          departmentLabel: _placeLabelFor(item),
                          assigneeLabel: _assigneeLabelFor(item),
                          onDetailClosed: () => _onItemDetailClosed(item.id),
                        ),
                      ),
                    );
                  },
                  childCount: pageItems.length,
                  addAutomaticKeepAlives: false,
                  addRepaintBoundaries: false,
                  findChildIndexCallback: (key) {
                    if (key is ValueKey<String>) {
                      final idx =
                          pageItems.indexWhere((i) => i.id == key.value);
                      return idx >= 0 ? idx : null;
                    }
                    return null;
                  },
                ),
              ),
            ),

          // Bottom footer: shows "loaded X items" once all pages arrive.
          SliverToBoxAdapter(
            child: _ListFooter(
              loaded: _rawItems.length,
              visible: items.length,
              allLoaded: _allLoaded,
              isLoading: _isLoadingMore,
            ),
          ),

          if (totalPages > 1)
            SliverToBoxAdapter(
              child: _PaginationBar(
                currentPage: currentPage,
                totalPages: totalPages,
                onPageChanged: (page) {
                  setState(() => _currentPage = page);
                  // Start the new page at its top, not at the pager.
                  if (_listController.hasClients) _listController.jumpTo(0);
                },
              ),
            ),
          SliverToBoxAdapter(child: SizedBox(height: bottomInset)),
        ],
      ),
    );
  }
}

/// The list's headline numbers in one quiet white card.
class _QuickStatsCard extends StatelessWidget {
  const _QuickStatsCard({required this.stats, required this.allLoaded});

  final Map<String, int> stats;
  final bool allLoaded;

  @override
  Widget build(BuildContext context) {
    final entries = <(String, int)>[
      ('Total${allLoaded ? '' : '+'}', stats['total'] ?? 0),
      ('Assigned', stats['assigned'] ?? 0),
      ('Available', stats['available'] ?? 0),
      ('Maintenance', stats['maintenance'] ?? 0),
    ];

    return PorcelainCard(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 14),
      child: IntrinsicHeight(
        child: Row(
          children: [
            for (var i = 0; i < entries.length; i++) ...[
              if (i > 0)
                const VerticalDivider(
                    width: 1, thickness: 1, color: AppTheme.lightBorder),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        porcelainCount(entries[i].$2),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 20,
                          height: 1.15,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.5,
                          color: AppTheme.primary,
                          fontFeatures: [FontFeature.tabularFigures()],
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        entries[i].$1,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: AppTheme.lightTextSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

// ── Loading progress banner ──────────────────────────────────────────────────

class _LoadingProgressBanner extends StatelessWidget {
  const _LoadingProgressBanner({
    required this.loaded,
    required this.allLoaded,
  });

  final int loaded;
  final bool allLoaded;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        decoration: BoxDecoration(
          color: AppTheme.lightSurface,
          borderRadius: BorderRadius.circular(22),
        ),
        child: Row(
          children: [
            SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(
                strokeWidth: 1.5,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(width: 10),
            Text(
              'Loading items… $loaded loaded so far',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── List footer ───────────────────────────────────────────────────────────────

class _ListFooter extends StatelessWidget {
  const _ListFooter({
    required this.loaded,
    required this.visible,
    required this.allLoaded,
    required this.isLoading,
  });

  final int loaded;
  final int visible;
  final bool allLoaded;
  final bool isLoading;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final String label;
    if (!allLoaded || isLoading) {
      label = 'Loading more… $loaded items so far';
    } else if (visible < loaded) {
      label = 'Showing $visible of $loaded items';
    } else {
      label = '$loaded items total';
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 24),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          if (!allLoaded || isLoading) ...[
            SizedBox(
              width: 12,
              height: 12,
              child: CircularProgressIndicator(
                strokeWidth: 1.5,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
            const SizedBox(width: 8),
          ],
          Text(
            label,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

// ── Pagination bar ────────────────────────────────────────────────────────────

/// Right-aligned pager: prev/next arrows around numbered page pills, with an
/// ellipsis collapsing runs of skipped pages. Clicking a number jumps
/// straight to that page instead of scrolling through everything at once.
class _PaginationBar extends StatelessWidget {
  const _PaginationBar({
    required this.currentPage,
    required this.totalPages,
    required this.onPageChanged,
  });

  final int currentPage;
  final int totalPages;
  final ValueChanged<int> onPageChanged;

  static const String _ellipsis = '…';

  List<Object> _pageEntries() {
    if (totalPages <= 7) {
      return List<Object>.generate(totalPages, (i) => i + 1);
    }
    final pages = <int>{1, totalPages, currentPage};
    if (currentPage - 1 >= 1) pages.add(currentPage - 1);
    if (currentPage + 1 <= totalPages) pages.add(currentPage + 1);
    final sorted = pages.toList()..sort();
    final entries = <Object>[];
    for (var i = 0; i < sorted.length; i++) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) entries.add(_ellipsis);
      entries.add(sorted[i]);
    }
    return entries;
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      child: Align(
        alignment: Alignment.center,
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              _PageArrowButton(
                icon: Icons.arrow_back_rounded,
                enabled: currentPage > 1,
                onTap: () => onPageChanged(currentPage - 1),
              ),
              const SizedBox(width: 8),
              Row(
                children: [
                  for (final entry in _pageEntries()) ...[
                    if (entry == _ellipsis)
                      const _PageEllipsis()
                    else
                      _PageNumberButton(
                        page: entry as int,
                        isActive: entry == currentPage,
                        onTap: () => onPageChanged(entry),
                      ),
                    const SizedBox(width: 2),
                  ],
                ],
              ),
              const SizedBox(width: 6),
              _PageArrowButton(
                icon: Icons.arrow_forward_rounded,
                enabled: currentPage < totalPages,
                onTap: () => onPageChanged(currentPage + 1),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PageNumberButton extends StatelessWidget {
  const _PageNumberButton({
    required this.page,
    required this.isActive,
    required this.onTap,
  });

  final int page;
  final bool isActive;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return SizedBox(
      width: 40,
      height: 40,
      child: Material(
        color: isActive ? AppTheme.primary : Colors.transparent,
        borderRadius: BorderRadius.circular(20),
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: isActive ? null : onTap,
          child: Center(
            child: Text(
              '$page',
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: isActive ? Colors.white : cs.onSurface,
                    fontWeight: FontWeight.w700,
                  ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PageEllipsis extends StatelessWidget {
  const _PageEllipsis();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 40,
      height: 40,
      child: Center(
        child: Text(
          '…',
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: Theme.of(context).colorScheme.onSurfaceVariant,
              ),
        ),
      ),
    );
  }
}

class _PageArrowButton extends StatelessWidget {
  const _PageArrowButton({
    required this.icon,
    required this.enabled,
    required this.onTap,
  });

  final IconData icon;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return SizedBox(
      width: 40,
      height: 40,
      child: Material(
        color: cs.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(20),
          onTap: enabled ? onTap : null,
          child: Icon(
            icon,
            size: 20,
            color: enabled ? AppTheme.primary : cs.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

/// Search pill, quick filter chips and the collapsible filter panel.
class _EnhancedFiltersBar extends StatelessWidget {
  const _EnhancedFiltersBar({
    required this.horizontalPadding,
    required this.searchController,
    required this.departments,
    required this.categories,
    required this.selectedDeptId,
    required this.selectedCategoryId,
    required this.selectedStatus,
    required this.checkoutFilter,
    required this.outCount,
    required this.overdueCount,
    required this.onCheckoutFilterChanged,
    required this.onQuickFiltersCleared,
    required this.sortBy,
    required this.sortAscending,
    required this.filtersExpanded,
    required this.onFiltersToggle,
    required this.onDeptChanged,
    required this.onCategoryChanged,
    required this.onStatusChanged,
    required this.onSortChanged,
    required this.onClear,
  });

  final double horizontalPadding;
  final TextEditingController searchController;
  final List<Department> departments;
  final List<Category> categories;
  final String? selectedDeptId;
  final String? selectedCategoryId;
  final String? selectedStatus;
  final String? checkoutFilter;
  final int outCount;
  final int overdueCount;
  final ValueChanged<String?> onCheckoutFilterChanged;

  /// "All": clears the check-out and status chips, leaving search, department
  /// and category as they are.
  final VoidCallback onQuickFiltersCleared;
  final String sortBy;
  final bool sortAscending;
  final bool filtersExpanded;
  final VoidCallback onFiltersToggle;
  final ValueChanged<String?> onDeptChanged;
  final ValueChanged<String?> onCategoryChanged;
  final ValueChanged<String?> onStatusChanged;
  final void Function(String, bool) onSortChanged;
  final VoidCallback onClear;

  static const _sortOptions = <String>[
    'name',
    'assetId',
    'status',
    'purchaseDate'
  ];

  @override
  Widget build(BuildContext context) {
    final hasActiveFilters = selectedDeptId != null ||
        selectedCategoryId != null ||
        selectedStatus != null ||
        checkoutFilter != null ||
        searchController.text.trim().isNotEmpty;
    // Filters that live in the panel, so are not visible as chips.
    final panelFiltersActive =
        selectedDeptId != null || selectedCategoryId != null;
    final outSelected =
        checkoutFilter == _ItemsScreenState._checkoutFilterOut;
    final overdueSelected =
        checkoutFilter == _ItemsScreenState._checkoutFilterOverdue;

    final chips = <Widget>[
      PorcelainFilterChip(
        label: 'All',
        selected: checkoutFilter == null && selectedStatus == null,
        onTap: onQuickFiltersCleared,
      ),
      PorcelainFilterChip(
        label: 'Checked out',
        count: outCount,
        selected: outSelected,
        onTap: () => onCheckoutFilterChanged(
          outSelected ? null : _ItemsScreenState._checkoutFilterOut,
        ),
      ),
      PorcelainFilterChip(
        label: 'Overdue',
        count: overdueCount,
        selected: overdueSelected,
        onTap: () => onCheckoutFilterChanged(
          overdueSelected ? null : _ItemsScreenState._checkoutFilterOverdue,
        ),
      ),
      for (final status in ItemStatus.all)
        PorcelainFilterChip(
          label: ItemStatus.label(status),
          selected: selectedStatus == status,
          onTap: () =>
              onStatusChanged(selectedStatus == status ? null : status),
        ),
      if (hasActiveFilters)
        PorcelainFilterChip(
          label: 'Clear all',
          icon: Icons.close_rounded,
          selected: false,
          onTap: onClear,
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
          child: PorcelainSearchField(
            controller: searchController,
            hintText: 'Name, asset ID or description',
            trailing: PorcelainFieldButton(
              icon: Icons.tune_rounded,
              tooltip: filtersExpanded ? 'Hide filters' : 'Show filters',
              active: filtersExpanded || panelFiltersActive,
              onPressed: onFiltersToggle,
            ),
          ),
        ),
        const SizedBox(height: 14),
        SizedBox(
          height: 42,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: EdgeInsets.symmetric(horizontal: horizontalPadding),
            itemCount: chips.length,
            separatorBuilder: (_, __) => const SizedBox(width: 8),
            itemBuilder: (_, index) => chips[index],
          ),
        ),

        // Filters (collapsible): department, category and sort.
        if (filtersExpanded)
          Padding(
            padding: EdgeInsets.fromLTRB(
                horizontalPadding, 14, horizontalPadding, 0),
            child: PorcelainCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Filters and sort',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 12,
                    runSpacing: 12,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      SizedBox(
                        width: ResponsiveHelper.isMobile(context)
                            ? double.infinity
                            : 200,
                        child: DropdownButtonFormField<String>(
                          value: selectedDeptId ?? '',
                          isExpanded: true,
                          decoration:
                              const InputDecoration(labelText: 'Department'),
                          items: <DropdownMenuItem<String>>[
                            const DropdownMenuItem(
                                value: '', child: Text('All Departments')),
                            ...departments.map(
                              (d) => DropdownMenuItem(
                                  value: d.id, child: Text(d.name)),
                            ),
                          ],
                          onChanged: onDeptChanged,
                        ),
                      ),
                      SizedBox(
                        width: ResponsiveHelper.isMobile(context)
                            ? double.infinity
                            : 200,
                        child: DropdownButtonFormField<String>(
                          value: selectedCategoryId ?? '',
                          isExpanded: true,
                          decoration:
                              const InputDecoration(labelText: 'Category'),
                          items: <DropdownMenuItem<String>>[
                            const DropdownMenuItem(
                                value: '', child: Text('All Categories')),
                            ...categories.map(
                              (c) => DropdownMenuItem(
                                  value: c.id, child: Text(c.name)),
                            ),
                          ],
                          onChanged: onCategoryChanged,
                        ),
                      ),
                      Row(
                        mainAxisSize: ResponsiveHelper.isMobile(context)
                            ? MainAxisSize.max
                            : MainAxisSize.min,
                        children: [
                          Flexible(
                            child: SizedBox(
                              width: ResponsiveHelper.isMobile(context)
                                  ? double.infinity
                                  : 180,
                              child: DropdownButtonFormField<String>(
                                value: sortBy,
                                isExpanded: true,
                                decoration: const InputDecoration(
                                    labelText: 'Sort by'),
                                items: _sortOptions
                                    .map(
                                      (s) => DropdownMenuItem(
                                        value: s,
                                        child: Text(s == 'purchaseDate'
                                            ? 'Purchase Date'
                                            : s == 'assetId'
                                                ? 'Asset ID'
                                                : s
                                                        .substring(0, 1)
                                                        .toUpperCase() +
                                                    s.substring(1)),
                                      ),
                                    )
                                    .toList(),
                                onChanged: (value) {
                                  if (value != null) {
                                    onSortChanged(value, sortAscending);
                                  }
                                },
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          PorcelainFieldButton(
                            icon: sortAscending
                                ? Icons.arrow_upward_rounded
                                : Icons.arrow_downward_rounded,
                            tooltip: sortAscending ? 'Ascending' : 'Descending',
                            onPressed: () =>
                                onSortChanged(sortBy, !sortAscending),
                          ),
                        ],
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// The item's photo for a row tile or grid card, or null when it has none
/// (the tile then shows its neutral icon).
Widget? _itemPhoto(
  InventoryItem item, {
  required int cacheWidth,
  double? size,
}) {
  final url = item.thumbnailUrl;
  if (url == null || url.isEmpty) return null;
  return CachedNetworkImage(
    imageUrl: url,
    width: size ?? double.infinity,
    height: size ?? double.infinity,
    fit: BoxFit.cover,
    cacheManager: _imageCacheManager,
    // Decode small: a row thumb is 48px and a grid photo ~200px wide, so
    // thousands of them fit in the image cache instead of a few full-size
    // bitmaps evicting each other.
    memCacheWidth: cacheWidth,
    // Keep showing the previously-decoded image when the widget is rebuilt,
    // and no fade, so scrolling back to a seen item never flashes.
    useOldImageOnUrlChange: true,
    fadeInDuration: Duration.zero,
    fadeOutDuration: Duration.zero,
    httpHeaders: const {
      'Cache-Control': 'max-age=2592000', // 30 days
    },
    placeholder: (context, url) => const SizedBox.shrink(),
    errorWidget: (context, url, error) => const Icon(
      Icons.broken_image_outlined,
      size: 20,
      color: AppTheme.lightTextSecondary,
    ),
  );
}

/// Grid card for one item.
class _ItemCard extends StatelessWidget {
  const _ItemCard({
    required this.item,
    required this.departmentLabel,
    this.assigneeLabel,
    this.onDetailClosed,
  });

  final InventoryItem item;
  final String departmentLabel;
  final String? assigneeLabel;

  /// Called after the item's detail page has been closed.
  final VoidCallback? onDetailClosed;

  @override
  Widget build(BuildContext context) {
    return PorcelainItemGridCard(
      item: item,
      place: departmentLabel,
      assignee: assigneeLabel,
      image: _itemPhoto(item, cacheWidth: 400),
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ItemDetailScreen(item: item),
          ),
        );
        onDetailClosed?.call();
      },
    );
  }
}

/// List row for one item.
class _EnhancedItemCard extends StatelessWidget {
  const _EnhancedItemCard({
    required this.item,
    required this.departmentLabel,
    this.assigneeLabel,
    this.onDetailClosed,
  });

  final InventoryItem item;
  final String departmentLabel;
  final String? assigneeLabel;

  /// Called after the item's detail page has been closed.
  final VoidCallback? onDetailClosed;

  @override
  Widget build(BuildContext context) {
    return PorcelainItemRow(
      item: item,
      place: departmentLabel,
      assignee: assigneeLabel,
      image: _itemPhoto(item, cacheWidth: 160, size: 48),
      onTap: () async {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => ItemDetailScreen(item: item),
          ),
        );
        onDetailClosed?.call();
      },
    );
  }
}
