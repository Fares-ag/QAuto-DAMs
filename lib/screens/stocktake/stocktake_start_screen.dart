import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../models/stocktake.dart';
import '../../services/firebase_services.dart';
import '../../services/stocktake_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/date_formatter.dart';
import '../../utils/friendly_errors.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/error_retry_widget.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/porcelain_sections.dart';
import '../../widgets/skeleton_list.dart';
import 'stocktake_report_screen.dart';
import 'stocktake_session_screen.dart';

/// Everything the stocktake screens need from the inventory, loaded once.
class _StocktakeData {
  _StocktakeData({
    required this.items,
    required this.places,
    required this.locationOptions,
    required this.departmentOptions,
  });

  final List<InventoryItem> items;
  final StocktakePlaceNames places;
  final List<StocktakeScopeOption> locationOptions;
  final List<StocktakeScopeOption> departmentOptions;

  List<StocktakeScopeOption> optionsFor(StocktakeScopeType type) =>
      type == StocktakeScopeType.location ? locationOptions : departmentOptions;

  /// Location counts are the natural default, but many inventories only
  /// record a department, so fall back to that when no item has a location.
  StocktakeScopeType get defaultType =>
      locationOptions.any((o) => o.itemCount > 0)
          ? StocktakeScopeType.location
          : StocktakeScopeType.department;

  int get itemsWithoutLocation =>
      items.where((i) => (i.locationId ?? '').trim().isEmpty).length;
}

/// Cancels the count [stocktakeId] because its place is being counted again
/// from scratch. Without this, "Start again" would leave the old count "In
/// progress" for good, next to the new one.
///
/// Waits up to [wait] for the server. No answer in that time means the
/// device is offline: Firestore keeps the write and sends it later (the same
/// as cancelling from the count's own screen), so this returns normally.
/// Throws when the server refuses the change.
@visibleForTesting
Future<void> cancelSupersededStocktake(
  StocktakeService service,
  String stocktakeId, {
  Duration wait = const Duration(seconds: 6),
}) async {
  try {
    await service.cancel(stocktakeId).timeout(wait);
  } on TimeoutException {
    // Queued on this device; it will sync when the connection returns.
  }
}

/// Entry point for stocktakes: resume a count in progress, start a new one
/// for a location or department, or reopen a past report.
class StocktakeStartScreen extends StatefulWidget {
  const StocktakeStartScreen({super.key});

  static const String routeName = '/stocktake';

  @override
  State<StocktakeStartScreen> createState() => _StocktakeStartScreenState();
}

class _StocktakeStartScreenState extends State<StocktakeStartScreen> {
  late Future<_StocktakeData> _dataFuture;
  late final Stream<List<Stocktake>> _recent;
  StocktakeScopeType? _chosenType;
  final TextEditingController _searchController = TextEditingController();
  String _query = '';

  /// True from the moment a place is tapped until its count is open, so a
  /// second tap cannot start a second count.
  bool _starting = false;

  @override
  void initState() {
    super.initState();
    _recent = context.read<StocktakeService>().watchRecent();
    _dataFuture = _load();
    _searchController.addListener(() {
      if (_searchController.text != _query) {
        setState(() => _query = _searchController.text);
      }
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<_StocktakeData> _load() async {
    final catalog = context.read<CatalogService>();
    final departmentService = context.read<DepartmentService>();
    final results = await Future.wait<Object>([
      catalog.listAllItems(),
      catalog.listLocations(),
      departmentService.listDepartments(),
    ]);
    final items = results[0] as List<InventoryItem>;
    final locations = results[1] as List<Location>;
    final departments = results[2] as List<Department>;

    final locationNames = {for (final l in locations) l.id: l.name};
    final departmentNames = {for (final d in departments) d.id: d.name};
    return _StocktakeData(
      items: items,
      places: StocktakePlaceNames(
        locations: locationNames,
        departments: departmentNames,
      ),
      locationOptions: buildStocktakeScopeOptions(
        type: StocktakeScopeType.location,
        items: items,
        namesById: locationNames,
      ),
      departmentOptions: buildStocktakeScopeOptions(
        type: StocktakeScopeType.department,
        items: items,
        namesById: departmentNames,
      ),
    );
  }

  void _reload() {
    setState(() => _dataFuture = _load());
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  Future<void> _openSession(
    Stocktake stocktake,
    _StocktakeData data, {
    Future<void>? pendingSave,
  }) {
    return Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => StocktakeSessionScreen(
          stocktake: stocktake,
          catalog: data.items,
          places: data.places,
          pendingSave: pendingSave,
        ),
      ),
    );
  }

  void _openReport(Stocktake stocktake, _StocktakeData data) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => StocktakeReportScreen(
          report: StocktakeReport.forStocktake(
            stocktake,
            catalog: data.items,
            places: data.places,
          ),
          countedBy: stocktake.startedByName,
        ),
      ),
    );
  }

  Future<void> _start(
    StocktakeScopeOption option,
    _StocktakeData data,
    List<Stocktake> inProgress,
  ) async {
    if (_starting) return;
    _starting = true;
    try {
      await _startCount(option, data, inProgress);
    } finally {
      _starting = false;
    }
  }

  Future<void> _startCount(
    StocktakeScopeOption option,
    _StocktakeData data,
    List<Stocktake> inProgress,
  ) async {
    Stocktake? existing;
    for (final s in inProgress) {
      if (s.scope.type == option.scope.type && s.scope.id == option.scope.id) {
        existing = s;
        break;
      }
    }

    final choice = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Count ${option.scope.name}?'),
        content: Text(
          existing == null
              ? '${_itemCount(option.itemCount)} expected here. Scan each '
                  'one to count it.'
              : 'A count of ${option.scope.name} is already in progress '
                  '(${existing.foundCount} of ${existing.expectedCount} '
                  'found). You can carry on with it or start again.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          if (existing != null)
            TextButton(
              onPressed: () => Navigator.pop(context, 'new'),
              child: const Text('Start again'),
            ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(context, existing == null ? 'new' : 'resume'),
            child: Text(existing == null ? 'Start counting' : 'Resume'),
          ),
        ],
      ),
    );
    if (!mounted || choice == null) return;
    if (choice == 'resume' && existing != null) {
      await _openSession(existing, data);
      return;
    }

    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please sign in to start a stocktake.')),
      );
      return;
    }
    final service = context.read<StocktakeService>();
    if (existing != null) {
      // "Start again": the count being replaced is cancelled first, so the
      // place never has two counts in progress.
      final cancelled = await _cancelSuperseded(service, existing);
      if (!cancelled || !mounted) return;
    }
    final displayName = (user.displayName ?? '').trim();
    final StartedStocktake started;
    try {
      started = service.start(
            scope: option.scope,
            expectedItemIds: [for (final item in option.items) item.id],
            startedBy: user.uid,
            startedByName: displayName.isNotEmpty ? displayName : user.email,
          );
    } on StocktakeTooLargeException catch (e) {
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text('$e')));
      return;
    }
    await _openSession(
      started.stocktake,
      data,
      pendingSave: started.saved,
    );
  }

  /// Cancels [existing] behind a small "please wait" barrier. Returns false
  /// (after saying why) when the server refused, in which case no new count
  /// should be started.
  Future<bool> _cancelSuperseded(
    StocktakeService service,
    Stocktake existing,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    final rootNavigator = Navigator.of(context, rootNavigator: true);
    unawaited(showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (_) => const PopScope(
        canPop: false,
        child: Center(child: CircularProgressIndicator()),
      ),
    ));
    try {
      await cancelSupersededStocktake(service, existing.id);
      return true;
    } catch (e) {
      debugPrint('Stocktake: could not cancel ${existing.id}: $e');
      messenger.showSnackBar(SnackBar(
        content: Text(
          'Could not cancel the count in progress, so a new one was not '
          'started. ${friendlyLoadError(e)}',
        ),
      ));
      return false;
    } finally {
      // The barrier cannot be dismissed, so it is still the top route.
      rootNavigator.pop();
    }
  }

  static String _itemCount(int count) =>
      count == 1 ? '1 item' : '$count items';

  // ── UI ────────────────────────────────────────────────────────────────────

  static const double _sideMargin = 22;
  static const double _sectionGap = 26;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: FutureBuilder<_StocktakeData>(
          future: _dataFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return _page(
                children: const [
                  SizedBox(height: _sectionGap),
                  SkeletonList(itemCount: 8),
                ],
              );
            }
            final data = snapshot.data;
            if (snapshot.hasError || data == null) {
              return Column(
                children: [
                  const Padding(
                    padding: EdgeInsets.fromLTRB(_sideMargin, 12, _sideMargin, 0),
                    child: _Header(),
                  ),
                  Expanded(
                    child: ErrorRetryWidget(
                      message:
                          'Could not load the inventory: ${snapshot.error}',
                      onRetry: _reload,
                    ),
                  ),
                ],
              );
            }
            return StreamBuilder<List<Stocktake>>(
              stream: _recent,
              builder: (context, recentSnapshot) {
                return _buildContent(
                  data,
                  recentSnapshot.data ?? const [],
                  recentError: recentSnapshot.error,
                  recentLoading: recentSnapshot.connectionState ==
                          ConnectionState.waiting &&
                      !recentSnapshot.hasData,
                );
              },
            );
          },
        ),
      ),
    );
  }

  /// The scrolling page: header and title first, then [children], centred in
  /// a readable column on wide screens.
  Widget _page({
    required List<Widget> children,
    RefreshCallback? onRefresh,
  }) {
    final list = ListView(
      padding: EdgeInsets.fromLTRB(_sideMargin, 12, _sideMargin,
          32 + MediaQuery.paddingOf(context).bottom),
      children: [const _Header(), ...children],
    );
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 720),
        child: onRefresh == null
            ? list
            : RefreshIndicator(onRefresh: onRefresh, child: list),
      ),
    );
  }

  Widget _buildContent(
    _StocktakeData data,
    List<Stocktake> recent, {
    Object? recentError,
    required bool recentLoading,
  }) {
    final textTheme = Theme.of(context).textTheme;
    final type = _chosenType ?? data.defaultType;
    final inProgress = recent.where((s) => s.isInProgress).toList();
    final past = recent.where((s) => !s.isInProgress).toList();

    final allOptions = data.optionsFor(type);
    final query = _query.trim().toLowerCase();
    final options = query.isEmpty
        ? allOptions
        : allOptions
            .where((o) => o.scope.name.toLowerCase().contains(query))
            .toList();
    final unplaced = data.itemsWithoutLocation;
    final quiet = textTheme.bodyMedium
        ?.copyWith(color: AppTheme.lightTextSecondary, height: 1.45);

    return _page(
      onRefresh: () async {
        final future = _load();
        setState(() => _dataFuture = future);
        await future.catchError((Object _) => data);
      },
      children: [
        if (recentError != null) ...[
          const SizedBox(height: _sectionGap),
          PorcelainCard(
            child: Text(
              'Could not load earlier counts: $recentError',
              style: textTheme.bodyMedium?.copyWith(color: AppTheme.primary),
            ),
          ),
        ],
        if (inProgress.isNotEmpty) ...[
          const SizedBox(height: _sectionGap),
          const PorcelainSectionHeader(title: 'In progress'),
          const SizedBox(height: 12),
          PorcelainCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (var i = 0; i < inProgress.length; i++) ...[
                  if (i > 0) const _Hairline(),
                  _inProgressRow(inProgress[i], data),
                ],
              ],
            ),
          ),
        ],
        const SizedBox(height: _sectionGap),
        const PorcelainSectionHeader(title: 'Start a new count'),
        const SizedBox(height: 12),
        PorcelainSegmented<StocktakeScopeType>(
          selected: type,
          onChanged: (value) {
            _searchController.clear();
            setState(() {
              _chosenType = value;
              _query = '';
            });
          },
          segments: const [
            PorcelainSegment(
              value: StocktakeScopeType.location,
              label: 'By location',
              icon: Icons.place_outlined,
            ),
            PorcelainSegment(
              value: StocktakeScopeType.department,
              label: 'By department',
              icon: Icons.apartment_outlined,
            ),
          ],
        ),
        if (allOptions.length > 8) ...[
          const SizedBox(height: 12),
          PorcelainSearchField(
            key: ValueKey(type),
            controller: _searchController,
            hintText: type == StocktakeScopeType.location
                ? 'Search locations'
                : 'Search departments',
          ),
        ],
        const SizedBox(height: 12),
        if (options.isEmpty)
          PorcelainCard(
            child: EmptyState(
              compact: true,
              icon: type == StocktakeScopeType.location
                  ? Icons.place_outlined
                  : Icons.apartment_outlined,
              title: query.isNotEmpty
                  ? 'No match'
                  : type == StocktakeScopeType.location
                      ? 'No locations yet'
                      : 'No departments yet',
              message: query.isNotEmpty
                  ? null
                  : type == StocktakeScopeType.location
                      ? 'No item has a location set. Count by department '
                          'instead.'
                      : 'Add departments in the Admin portal first.',
            ),
          )
        else
          PorcelainCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (var i = 0; i < options.length; i++) ...[
                  if (i > 0) const _Hairline(),
                  _ScopeRow(
                    option: options[i],
                    countLabel: options[i].itemCount == 0
                        ? 'No items'
                        : _itemCount(options[i].itemCount),
                    onTap: options[i].itemCount > 0
                        ? () => _start(options[i], data, inProgress)
                        : null,
                  ),
                ],
              ],
            ),
          ),
        if (type == StocktakeScopeType.location && unplaced > 0) ...[
          const SizedBox(height: 12),
          Text(
            '${_itemCount(unplaced)} ${unplaced == 1 ? 'has' : 'have'} '
            'no location set and can only be counted by department.',
            style: textTheme.bodySmall
                ?.copyWith(color: AppTheme.lightTextSecondary),
          ),
        ],
        const SizedBox(height: _sectionGap),
        const PorcelainSectionHeader(title: 'Earlier counts'),
        const SizedBox(height: 12),
        if (recentLoading)
          const SkeletonList(itemCount: 3)
        else if (past.isEmpty)
          Text('Finished counts will appear here.', style: quiet)
        else
          PorcelainCard(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                for (var i = 0; i < past.length; i++) ...[
                  if (i > 0) const _Hairline(),
                  _pastRow(past[i], data),
                ],
              ],
            ),
          ),
      ],
    );
  }

  Widget _inProgressRow(Stocktake stocktake, _StocktakeData data) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
      child: Row(
        children: [
          Expanded(
            child: _RowText(
              title: stocktake.scope.name,
              detail: [
                '${stocktake.foundCount} of '
                    '${stocktake.expectedCount} found',
                if (stocktake.startedAt != null)
                  'started '
                      '${DateFormatter.formatRelative(stocktake.startedAt).toLowerCase()}',
                if ((stocktake.startedByName ?? '').isNotEmpty)
                  'by ${stocktake.startedByName}',
              ].join(' · '),
              detailLines: 2,
            ),
          ),
          const SizedBox(width: 10),
          TextButton(
            onPressed: () => _openSession(stocktake, data),
            style: TextButton.styleFrom(
              backgroundColor: AppTheme.lightSurfaceVariant,
              foregroundColor: AppTheme.primary,
              minimumSize: const Size(0, 44),
              padding: const EdgeInsets.symmetric(horizontal: 18),
              textStyle:
                  const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
            ),
            child: const Text('Resume'),
          ),
        ],
      ),
    );
  }

  Widget _pastRow(Stocktake stocktake, _StocktakeData data) {
    if (!stocktake.isCompleted) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
        child: Row(
          children: [
            Expanded(
              child: _RowText(
                title: stocktake.scope.name,
                detail: DateFormatter.formatDate(
                    stocktake.updatedAt ?? stocktake.startedAt),
                muted: true,
              ),
            ),
            const SizedBox(width: 10),
            const PorcelainPill('Cancelled'),
          ],
        ),
      );
    }
    final missing = stocktake.missingCount;
    return InkWell(
      onTap: () => _openReport(stocktake, data),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 10, 14),
        child: Row(
          children: [
            Expanded(
              child: _RowText(
                title: stocktake.scope.name,
                detail: [
                  DateFormatter.formatDate(
                      stocktake.completedAt ?? stocktake.startedAt),
                  '${stocktake.foundCount} found',
                  if (stocktake.unexpectedCount > 0)
                    '${stocktake.unexpectedCount} unexpected',
                ].join(' · '),
              ),
            ),
            const SizedBox(width: 10),
            // Missing items are the thing to notice, so they get the one
            // solid pill; a clean count stays quiet.
            PorcelainPill(
              missing == 0 ? 'All found' : '$missing missing',
              tone: missing == 0
                  ? PorcelainPillTone.soft
                  : PorcelainPillTone.solid,
            ),
            const SizedBox(width: 4),
            const Icon(Icons.chevron_right_rounded,
                size: 20, color: AppTheme.lightTextTertiary),
          ],
        ),
      ),
    );
  }
}

/// Back button, the large "Stocktake" title and what the screen is for.
class _Header extends StatelessWidget {
  const _Header();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const PorcelainBackHeader(title: 'Stocktake'),
        const SizedBox(height: 8),
        Text(
          'Pick a place, then scan each item there to tick it off.',
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                color: AppTheme.lightTextSecondary,
                height: 1.45,
              ),
        ),
      ],
    );
  }
}

class _Hairline extends StatelessWidget {
  const _Hairline();

  @override
  Widget build(BuildContext context) {
    return const Divider(
      height: 1,
      thickness: 1,
      indent: 16,
      endIndent: 16,
      color: AppTheme.lightBorder,
    );
  }
}

/// Bold title over a grey detail line.
class _RowText extends StatelessWidget {
  const _RowText({
    required this.title,
    required this.detail,
    this.muted = false,
    this.detailLines = 1,
  });

  final String title;
  final String detail;
  final bool muted;
  final int detailLines;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          title,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.2,
            color: muted ? AppTheme.lightTextSecondary : AppTheme.primary,
          ),
        ),
        const SizedBox(height: 3),
        Text(
          detail,
          maxLines: detailLines,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(
            fontSize: 13,
            height: 1.35,
            fontWeight: FontWeight.w600,
            color: AppTheme.lightTextSecondary,
          ),
        ),
      ],
    );
  }
}

/// One place that can be counted: its name, how many items it holds, and a
/// chevron. A place with nothing in it is greyed out and cannot be tapped.
class _ScopeRow extends StatelessWidget {
  const _ScopeRow({
    required this.option,
    required this.countLabel,
    required this.onTap,
  });

  final StocktakeScopeOption option;
  final String countLabel;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final enabled = onTap != null;
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 60),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 10, 10),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  option.scope.name,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                    color: enabled
                        ? AppTheme.primary
                        : AppTheme.lightTextSecondary,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Text(
                countLabel,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: AppTheme.lightTextSecondary,
                  fontFeatures: [FontFeature.tabularFigures()],
                ),
              ),
              const SizedBox(width: 4),
              Icon(
                Icons.chevron_right_rounded,
                size: 20,
                color: enabled
                    ? AppTheme.lightTextTertiary
                    : AppTheme.lightBorderStrong,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
