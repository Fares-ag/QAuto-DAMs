import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../navigation/app_router.dart';
import '../../services/firebase_services.dart';
import '../../services/cache_service.dart';
import '../../services/item_list_sync.dart';
import '../../theme/app_theme.dart';
import '../../utils/network_utils.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/error_retry_widget.dart';
import '../../widgets/network_error_widget.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';

class AllItemsScreen extends StatefulWidget {
  const AllItemsScreen({
    super.key,
    this.items,
    this.itemsAreComplete = false,
  });

  /// Items to show straight away. When null the screen loads everything.
  final List<InventoryItem>? items;

  /// True when [items] is the whole collection rather than a filtered subset.
  /// Filters and search then run locally with no further network reads.
  final bool itemsAreComplete;

  @override
  State<AllItemsScreen> createState() => _AllItemsScreenState();
}

class _AllItemsScreenState extends State<AllItemsScreen> {
  final _searchController = TextEditingController();
  Timer? _searchDebounce;
  String _lastSearchQuery = '';
  static const String _filtersCacheKey = 'all_items_filters_v1';
  String? _selectedDepartmentId;
  String? _selectedCategoryId;
  String _sortBy = 'name';
  bool _sortAscending = true;

  /// Everything the filters are applied to.
  List<InventoryItem> _sourceItems = const [];

  /// False while [_sourceItems] is only the subset handed in by the caller;
  /// the first filter change then loads the whole collection.
  bool _sourceComplete = false;

  /// [_sourceItems] after the current filters and sort.
  List<InventoryItem> _filteredItems = [];
  List<Department> _departments = [];
  List<Category> _categories = [];
  Map<String, Department> _deptMap = {};

  /// Staff id → name, for "Assigned to …" (the item stores the id).
  Map<String, String> _staffNames = const {};
  Map<String, Department> _deptNameMapLower = {};
  Map<String, Category> _catMap = {};
  Map<String, Category> _catNameMapLower = {};
  bool _isLoading = false;
  Object? _error;
  final _cache = CacheService.instance;

  // Bumped whenever a load starts; a load that is no longer the latest drops
  // its result instead of overwriting newer data.
  int _loadGeneration = 0;

  // Live updates for items created or changed while the screen is open.
  ItemChangeFeed? _feed;

  @override
  void initState() {
    super.initState();
    _restoreFilters();
    _lastSearchQuery = _searchController.text.trim();

    final handedIn = widget.items;
    if (handedIn != null) {
      // Copy: sorting must not reorder the caller's list.
      _sourceItems = List<InventoryItem>.of(handedIn);
      _sourceComplete = widget.itemsAreComplete;
    } else {
      // Show the shared in-memory copy instantly, then bring it up to date.
      final cached =
          _cache.get<List<InventoryItem>>(CacheKeys.items(null, null));
      if (cached != null && cached.isNotEmpty) {
        _sourceItems = List<InventoryItem>.of(cached);
        _sourceComplete = true;
      }
    }
    _filteredItems = _computeFiltered();

    _searchController.addListener(_onSearchChanged);
    _loadFilters();
    _startLiveSync();
    if (handedIn == null) {
      _loadItems();
    }
  }

  Future<void> _loadFilters() async {
    final deptService = context.read<DepartmentService>();
    final catalog = context.read<CatalogService>();

    try {
      final staffService = context.read<StaffService>();
      // Inactive departments included, so their items show a name.
      final departments =
          await deptService.listDepartments(includeInactive: true);
      final categories = await catalog.listCategories();
      var staffNames = const <String, String>{};
      try {
        final staff = await staffService.listStaff(activeOnly: false);
        staffNames = {for (final s in staff) s.id: s.displayName};
      } catch (e) {
        debugPrint('All assets: staff names not loaded: $e');
      }
      if (!mounted) return;

      setState(() {
        // Only active departments are offered as a filter.
        _departments = departments.where((d) => d.isActive).toList();
        _categories = categories;
        _staffNames = staffNames;
        _deptMap = {for (final d in departments) d.id: d};
        _deptNameMapLower = {
          for (final d in departments) d.name.trim().toLowerCase(): d
        };
        _catMap = {for (final c in categories) c.id: c};
        _catNameMapLower = {
          for (final c in categories) c.name.trim().toLowerCase(): c
        };
        // A restored department/category filter can only be applied once the
        // lookups exist.
        _filteredItems = _computeFiltered();
      });
    } catch (e) {
      // The list still works without the filter dropdowns.
      debugPrint('Could not load departments/categories: $e');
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

  /// Second-line label for a row: the department, or the category when the
  /// item has no department.
  String _placeLabelFor(InventoryItem item) {
    if (item.departmentId.trim().isNotEmpty) return _departmentLabelFor(item);
    if (item.categoryId.trim().isNotEmpty) return _categoryLabelFor(item);
    return '';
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

  String _categoryLabelFor(InventoryItem item) {
    final catId = item.categoryId.trim();
    if (catId.isEmpty) return 'Uncategorized';
    final byId = _catMap[catId];
    if (byId != null) return byId.name;
    final byName = _catNameMapLower[catId.toLowerCase()];
    if (byName != null) return byName.name;
    return catId;
  }

  // ── Local filter + sort ──────────────────────────────────────────────────

  int _compareItems(InventoryItem a, InventoryItem b) {
    int comparison = 0;
    switch (_sortBy) {
      case 'name':
        comparison = a.name.compareTo(b.name);
        break;
      case 'assetId':
        comparison = a.assetId.compareTo(b.assetId);
        break;
      case 'status':
        comparison = (a.status ?? '').compareTo(b.status ?? '');
        break;
      case 'purchaseDate':
        final aDate = a.purchaseDate ?? DateTime(1970);
        final bDate = b.purchaseDate ?? DateTime(1970);
        comparison = aDate.compareTo(bDate);
        break;
    }
    return _sortAscending ? comparison : -comparison;
  }

  /// [_sourceItems] narrowed by department, category and search, then sorted.
  /// Pure and local: no network.
  List<InventoryItem> _computeFiltered() {
    final dept = (_selectedDepartmentId != null &&
            _selectedDepartmentId!.isNotEmpty)
        ? _deptMap[_selectedDepartmentId]
        : null;
    final cat =
        (_selectedCategoryId != null && _selectedCategoryId!.isNotEmpty)
            ? _catMap[_selectedCategoryId]
            : null;
    final query = _searchController.text.trim().toLowerCase();

    final result = <InventoryItem>[];
    for (final item in _sourceItems) {
      if (dept != null && !_matchesDepartment(item, dept)) continue;
      if (cat != null && !_matchesCategory(item, cat)) continue;
      if (query.isNotEmpty &&
          !item.name.toLowerCase().contains(query) &&
          !item.assetId.toLowerCase().contains(query) &&
          !(item.description?.toLowerCase().contains(query) ?? false)) {
        continue;
      }
      result.add(item);
    }
    result.sort(_compareItems);
    return result;
  }

  void _applyLocalFilters() {
    if (!mounted) return;
    setState(() => _filteredItems = _computeFiltered());
  }

  /// A filter or the search text changed. Filtering is local once the whole
  /// collection is in memory; a handed-in subset has to be widened first.
  void _applyFilters() {
    _persistFilters();
    if (_sourceComplete) {
      _applyLocalFilters();
    } else {
      _loadItems();
    }
  }

  void _onSearchChanged() {
    final query = _searchController.text.trim();
    if (query == _lastSearchQuery) return; // cursor move, not an edit
    final emptinessChanged = query.isEmpty != _lastSearchQuery.isEmpty;
    _lastSearchQuery = query;
    if (emptinessChanged && mounted) setState(() {}); // clear button
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 300), () {
      if (!mounted) return;
      _applyFilters();
    });
  }

  void _sortItems() {
    _applyLocalFilters();
    _persistFilters();
  }

  // ── Network load ─────────────────────────────────────────────────────────

  /// Reads the whole collection and swaps it in. The current list stays on
  /// screen meanwhile.
  Future<void> _loadItems() async {
    final generation = ++_loadGeneration;
    bool isCurrent() => mounted && generation == _loadGeneration;

    setState(() {
      _isLoading = true;
      _error = null;
    });

    // Read the service before the first await (no BuildContext across gaps).
    // The ScaffoldMessenger is looked up only when a failure is shown: the
    // first load runs inside initState, where inherited lookups are not
    // allowed.
    final catalog = context.read<CatalogService>();
    try {
      // Offline, queries answer from a possibly partial local cache; never
      // let that replace the list.
      final hasConnection = await NetworkUtils.hasInternetConnection();
      if (!isCurrent()) return;
      if (!hasConnection) {
        throw Exception('No internet connection');
      }

      // Load ALL items from database (no limit)
      final allItems = await catalog.listAllItems();
      if (!isCurrent()) return;

      // The fresh copy wins, except for live changes that arrived while it
      // was being read and are newer than what the read returned.
      final merged = _sourceComplete
          ? ItemListSync.merge(
              allItems,
              _sourceItems,
              appendNew: false,
              incomingMustBeNewer: true,
            )
          : ItemListSync.merge(allItems, const <InventoryItem>[]);

      setState(() {
        _sourceItems = merged;
        _sourceComplete = true;
        _isLoading = false;
        _error = null;
        _filteredItems = _computeFiltered();
      });
      _persistFilters();
      // Listen from the newest stamp just read.
      _startLiveSync();
    } catch (e) {
      if (!isCurrent()) return;

      setState(() {
        _isLoading = false;
        _error = e;
      });

      if (!mounted) return;
      ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        SnackBar(
          content: Text(NetworkUtils.getErrorMessage(e)),
          action: SnackBarAction(
            label: 'Retry',
            onPressed: _loadItems,
          ),
        ),
      );
    }
  }

  // ── Live updates ─────────────────────────────────────────────────────────

  void _startLiveSync() {
    if (!mounted) return;
    try {
      final feed = _feed ??= ItemChangeFeed();
      feed.start(
        since: ItemListSync.listenFrom(_sourceItems, now: DateTime.now()),
        onChanges: _onLiveChanges,
        onError: (error) => debugPrint(
            'Live item updates stopped ($error); refresh still works.'),
      );
    } catch (e) {
      debugPrint('Live item updates unavailable: $e');
    }
  }

  void _onLiveChanges(ItemChangeBatch batch) {
    if (!mounted || batch.isEmpty) return;
    final merged = ItemListSync.applyBatch(
      _sourceItems,
      batch,
      // A handed-in subset only gets its own rows refreshed; new items would
      // not necessarily match the filters it was built with.
      appendNew: _sourceComplete,
    );
    setState(() {
      _sourceItems = merged;
      _filteredItems = _computeFiltered();
    });
  }

  /// A delete made on the detail page is not reported by the change listener
  /// unless the item was recently edited, so check once when the page closes.
  Future<void> _onItemDetailClosed(String itemId) async {
    final feed = _feed;
    if (feed == null) return;
    final batch = await feed.refetch(itemId, preferCache: true);
    if (batch == null || !mounted) return;
    _onLiveChanges(batch);
  }

  void _restoreFilters() {
    final cached = _cache.get<Map<String, dynamic>>(_filtersCacheKey);
    if (cached == null) return;
    _selectedDepartmentId = cached['deptId'] as String?;
    _selectedCategoryId = cached['categoryId'] as String?;
    _sortBy = (cached['sortBy'] as String?) ?? _sortBy;
    _sortAscending = (cached['sortAscending'] as bool?) ?? _sortAscending;
    final search = cached['search'] as String?;
    if (search != null && search.isNotEmpty) {
      _searchController.text = search;
    }
  }

  void _persistFilters() {
    _cache.set(_filtersCacheKey, <String, dynamic>{
      'deptId': _selectedDepartmentId,
      'categoryId': _selectedCategoryId,
      'sortBy': _sortBy,
      'sortAscending': _sortAscending,
      'search': _searchController.text.trim(),
    });
  }

  Future<void> _showSortDialog() async {
    // The dialog edits its own copies; they reach the screen on Apply only,
    // so Cancel really cancels.
    var sortBy = _sortBy;
    var sortAscending = _sortAscending;
    await showDialog(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: const Text('Sort Items'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              RadioListTile<String>(
                title: const Text('Name'),
                value: 'name',
                groupValue: sortBy,
                onChanged: (value) => setState(() => sortBy = value!),
              ),
              RadioListTile<String>(
                title: const Text('Asset ID'),
                value: 'assetId',
                groupValue: sortBy,
                onChanged: (value) => setState(() => sortBy = value!),
              ),
              RadioListTile<String>(
                title: const Text('Status'),
                value: 'status',
                groupValue: sortBy,
                onChanged: (value) => setState(() => sortBy = value!),
              ),
              RadioListTile<String>(
                title: const Text('Purchase Date'),
                value: 'purchaseDate',
                groupValue: sortBy,
                onChanged: (value) => setState(() => sortBy = value!),
              ),
              const Divider(),
              SwitchListTile(
                title: const Text('Ascending'),
                value: sortAscending,
                onChanged: (value) => setState(() => sortAscending = value),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                Navigator.pop(context);
                _sortBy = sortBy;
                _sortAscending = sortAscending;
                _sortItems();
              },
              child: const Text('Apply'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void dispose() {
    _loadGeneration++; // abandon any load still in flight
    _feed?.stop();
    _searchDebounce?.cancel();
    _searchController.removeListener(_onSearchChanged);
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final count = _filteredItems.length;
    final navigator = Navigator.of(context);

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
              child: PorcelainPageHeader(
                leading: navigator.canPop()
                    ? PorcelainIconButton(
                        icon: Icons.arrow_back_rounded,
                        tooltip: 'Back',
                        onPressed: navigator.maybePop,
                      )
                    : null,
                eyebrow: count == 0
                    ? null
                    : '${porcelainCount(count)} ${count == 1 ? 'item' : 'items'}',
                title: 'All assets',
                actions: [
                  PorcelainIconButton(
                    icon: Icons.sort_rounded,
                    tooltip: 'Sort',
                    onPressed: _showSortDialog,
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
              child: PorcelainSearchField(
                controller: _searchController,
                hintText: 'Search items',
                onSubmitted: (_) {
                  _searchDebounce?.cancel();
                  _applyFilters();
                },
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
              child: Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _selectedDepartmentId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Department',
                        filled: true,
                        fillColor: AppTheme.lightSurface,
                        contentPadding:
                            EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      ),
                      items: [
                        const DropdownMenuItem(value: null, child: Text('All')),
                        ..._departments.map((dept) => DropdownMenuItem(
                              value: dept.id,
                              child: Text(dept.name,
                                  overflow: TextOverflow.ellipsis),
                            )),
                      ],
                      onChanged: (value) {
                        setState(() => _selectedDepartmentId = value);
                        _applyFilters();
                      },
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _selectedCategoryId,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        labelText: 'Category',
                        filled: true,
                        fillColor: AppTheme.lightSurface,
                        contentPadding:
                            EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      ),
                      items: [
                        const DropdownMenuItem(value: null, child: Text('All')),
                        ..._categories
                            .where((c) => c.isActive)
                            .map((cat) => DropdownMenuItem(
                                  value: cat.id,
                                  child: Text(cat.name,
                                      overflow: TextOverflow.ellipsis),
                                )),
                      ],
                      onChanged: (value) {
                        setState(() => _selectedCategoryId = value);
                        _applyFilters();
                      },
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                onRefresh: _loadItems,
                child: _buildList(context),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildList(BuildContext context) {
    if (_isLoading && _filteredItems.isEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
        children: const [
          SkeletonList(itemCount: 10, itemHeight: 80),
        ],
      );
    }

    if (_error != null && _filteredItems.isEmpty) {
      return NetworkUtils.isNetworkError(_error!)
          ? NetworkErrorWidget(
              error: _error,
              onRetry: _loadItems,
            )
          : ErrorRetryWidget(
              message: NetworkUtils.getErrorMessage(_error!),
              onRetry: _loadItems,
            );
    }

    if (_filteredItems.isEmpty) {
      final unfiltered = _searchController.text.isEmpty &&
          _selectedDepartmentId == null &&
          _selectedCategoryId == null;
      return EmptyState(
        icon: Icons.inventory_2_outlined,
        title: 'No Items Found',
        message: unfiltered
            ? 'Get started by adding your first item'
            : 'Try adjusting your filters',
        action: unfiltered
            ? FilledButton.icon(
                onPressed: () =>
                    Navigator.of(context).pushNamed(AppRouter.addItemRoute),
                icon: const Icon(Icons.add),
                label: const Text('Add Item'),
              )
            : null,
      );
    }

    return ListView.builder(
      padding: EdgeInsets.fromLTRB(
          20, 4, 20, 32 + MediaQuery.paddingOf(context).bottom),
      itemCount: _filteredItems.length,
      itemBuilder: (context, index) {
        final item = _filteredItems[index];
        return Padding(
          key: ValueKey(item.id),
          padding: const EdgeInsets.only(bottom: 10),
          child: PorcelainItemRow(
            item: item,
            place: _placeLabelFor(item),
            assignee: _staffNames[item.assignedTo?.trim() ?? ''],
            onTap: () async {
              await Navigator.of(context).pushNamed(
                AppRouter.itemDetailsRoute,
                arguments: ItemDetailArgs(item: item),
              );
              unawaited(_onItemDetailClosed(item.id));
            },
          ),
        );
      },
    );
  }
}
