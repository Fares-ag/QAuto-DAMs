import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../models/stocktake.dart';
import '../../services/firebase_services.dart';
import '../../services/stocktake_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/item_code_lookup.dart';
import '../../utils/qr_payload.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/handover_widgets.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/porcelain_sections.dart';
// The shared camera view (it also backs the web scanner).
import '../qr/qr_scanner_impl_mobile.dart' show QrCameraView;
import 'stocktake_report_screen.dart';

enum _ListTab { toFind, found, unexpected }

/// A count in progress: the camera stays open at the top and every scan is
/// classified on the spot against the list below.
class StocktakeSessionScreen extends StatefulWidget {
  const StocktakeSessionScreen({
    super.key,
    required this.stocktake,
    required this.catalog,
    required this.places,
    this.pendingSave,
    this.cameraInitiallyOn = true,
  });

  final Stocktake stocktake;

  /// Every item in the inventory, used to recognise scanned codes without a
  /// round trip (and to say where an unexpected item belongs).
  final List<InventoryItem> catalog;
  final StocktakePlaceNames places;

  /// The write that created [stocktake], when it was started just now.
  final Future<void>? pendingSave;

  /// Whether the camera starts switched on. The operator can toggle it from
  /// the app bar either way; the list and typed codes work without it.
  final bool cameraInitiallyOn;

  @override
  State<StocktakeSessionScreen> createState() => _StocktakeSessionScreenState();
}

class _StocktakeSessionScreenState extends State<StocktakeSessionScreen> {
  static const Duration _resultVisibleFor = Duration(seconds: 5);
  static const Duration _serverWait = Duration(seconds: 6);

  late final StocktakeTally _tally;
  late final StocktakeService _service;
  late final CatalogService _catalogService;

  final TextEditingController _searchController = TextEditingController();
  String _query = '';
  _ListTab _tab = _ListTab.toFind;
  late bool _cameraOn;

  ScanResult? _lastResult;

  /// Whether [_lastResult] is "unknown" only because the online lookup could
  /// not be completed (offline, timed out), not because the code is foreign.
  bool _lastLookupFailed = false;
  Timer? _resultTimer;

  /// Codes the server was asked about and answered "no such item", so a
  /// label that is not ours is only looked up once. A code whose lookup
  /// failed is not remembered here: it is looked up again on the next scan,
  /// once the connection is back.
  final Set<String> _unknownCodes = <String>{};

  int _pendingWrites = 0;
  Object? _saveError;
  bool _finishing = false;

  @override
  void initState() {
    super.initState();
    _cameraOn = widget.cameraInitiallyOn;
    _service = context.read<StocktakeService>();
    _catalogService = context.read<CatalogService>();
    _tally = StocktakeTally(
      scope: widget.stocktake.scope,
      expectedItemIds: widget.stocktake.expectedItemIds,
      catalog: widget.catalog,
      foundItemIds: widget.stocktake.foundItemIds,
      unexpectedItemIds: widget.stocktake.unexpectedItemIds,
    );
    final pendingSave = widget.pendingSave;
    if (pendingSave != null) {
      _pendingWrites++;
      _watch(pendingSave);
    }
    _searchController.addListener(() {
      if (_searchController.text != _query) {
        setState(() => _query = _searchController.text);
      }
    });
  }

  @override
  void dispose() {
    _resultTimer?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  // ── Saving ────────────────────────────────────────────────────────────────

  /// Sends a write without waiting for it: the tally on screen is already
  /// up to date, and offline writes only complete once the device reconnects.
  void _save(Future<void> write) {
    setState(() => _pendingWrites++);
    _watch(write);
  }

  void _watch(Future<void> write) {
    write.then(
      (_) {
        if (mounted) setState(() => _pendingWrites--);
      },
      onError: (Object error) {
        debugPrint('Stocktake write failed: $error');
        if (mounted) {
          setState(() {
            _pendingWrites--;
            _saveError = error;
          });
        }
      },
    );
  }

  void _retrySave() {
    setState(() => _saveError = null);
    _save(_service.saveSnapshot(
      widget.stocktake,
      foundItemIds: _tally.foundItemIds,
      unexpectedItemIds: _tally.unexpectedItemIds,
    ));
  }

  // ── Scanning ──────────────────────────────────────────────────────────────

  Future<void> _onCode(String code) async {
    if (code.trim().isEmpty || _finishing) return;
    var result = _tally.scan(code);
    var lookupFailed = false;
    if (result.outcome == ScanOutcome.unknown &&
        !_unknownCodes.contains(result.payload.raw)) {
      // Possibly an item added after this count was loaded.
      InventoryItem? item;
      try {
        item = await findItemForPayload(
          _catalogService,
          result.payload,
          timeout: _serverWait,
        );
      } catch (e) {
        // Offline or timed out: nothing is known about this code yet, so it
        // must not be remembered as unknown. Nothing is recorded for it, so
        // no data is lost; scanning it again retries the lookup.
        debugPrint('Stocktake: lookup for scanned code failed: $e');
        lookupFailed = true;
      }
      if (!mounted) return;
      if (item != null) {
        _tally.register(item);
        result = _tally.scan(code);
      } else if (!lookupFailed) {
        _unknownCodes.add(result.payload.raw);
      }
    }
    _apply(result, lookupFailed: lookupFailed);
  }

  /// Saves what a scan changed and shows its result.
  void _apply(ScanResult result, {bool lookupFailed = false}) {
    final item = result.item;
    switch (result.outcome) {
      case ScanOutcome.found:
        _save(_service.recordFound(widget.stocktake.id, item!.id));
        unawaited(HapticFeedback.mediumImpact());
      case ScanOutcome.unexpected:
        _save(_service.recordUnexpected(widget.stocktake.id, item!.id));
        unawaited(HapticFeedback.heavyImpact());
      case ScanOutcome.alreadyCounted:
      case ScanOutcome.alreadyUnexpected:
        unawaited(HapticFeedback.selectionClick());
      case ScanOutcome.unknown:
        unawaited(HapticFeedback.vibrate());
    }
    _resultTimer?.cancel();
    _resultTimer = Timer(_resultVisibleFor, () {
      if (mounted) setState(() => _lastResult = null);
    });
    setState(() {
      _lastResult = result;
      _lastLookupFailed = lookupFailed;
    });
  }

  Future<void> _submitTypedCode() async {
    final text = _searchController.text.trim();
    if (text.isEmpty) return;
    await _onCode(text);
    if (!mounted) return;
    if (_lastResult?.outcome != ScanOutcome.unknown) {
      _searchController.clear();
      setState(() => _query = '');
    }
  }

  // ── Manual changes ────────────────────────────────────────────────────────

  void _markFound(InventoryItem item) {
    if (!_tally.markFound(item.id)) return;
    _apply(ScanResult(
      outcome: ScanOutcome.found,
      payload: QrPayload(raw: item.assetId, assetId: item.assetId),
      item: item,
    ));
  }

  void _unmarkFound(InventoryItem item) {
    if (!_tally.unmarkFound(item.id)) return;
    _save(_service.removeFound(widget.stocktake.id, item.id));
    setState(() => _lastResult = null);
  }

  void _removeUnexpected(InventoryItem item) {
    if (!_tally.removeUnexpected(item.id)) return;
    _save(_service.removeUnexpected(widget.stocktake.id, item.id));
    setState(() => _lastResult = null);
  }

  // ── Finishing ─────────────────────────────────────────────────────────────

  Future<void> _finish() async {
    if (_finishing) return;
    final missing = _tally.missingCount;
    final unexpected = _tally.unexpectedCount;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Finish this count?'),
        content: Text(
          [
            '${_tally.foundCount} of ${_tally.expectedCount} items found.',
            if (missing > 0)
              '$missing ${missing == 1 ? 'item' : 'items'} will be reported '
                  'as missing.',
            if (unexpected > 0)
              '$unexpected unexpected '
                  '${unexpected == 1 ? 'item' : 'items'} will be listed.',
            'A finished count cannot be changed.',
          ].join('\n\n'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep counting'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Finish'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _finishing = true);
    final report = _tally.toReport(
      places: widget.places,
      startedAt: widget.stocktake.startedAt,
      completedAt: DateTime.now(),
    );
    final completedBy =
        FirebaseAuth.instance.currentUser?.uid ?? widget.stocktake.startedBy;

    String? notice;
    try {
      await _service
          .complete(widget.stocktake.id,
              completedBy: completedBy, report: report)
          .timeout(_serverWait);
    } on TimeoutException {
      // No answer from the server: the write stays queued on this device.
      notice = 'No connection. This result is saved on this device and will '
          'sync when you are back online.';
    } catch (e) {
      if (!mounted) return;
      setState(() => _finishing = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not finish the count: $e')),
      );
      return;
    }
    if (!mounted) return;
    await Navigator.of(context).pushReplacement(
      MaterialPageRoute<void>(
        builder: (_) => StocktakeReportScreen(
          report: report,
          countedBy: widget.stocktake.startedByName,
          notice: notice,
        ),
      ),
    );
  }

  Future<void> _cancelCount() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Cancel this count?'),
        content: const Text(
          'Use this for a count started by mistake. It will be marked as '
          'cancelled and no report is produced.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep counting'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Cancel count'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _finishing = true);
    try {
      await _service.cancel(widget.stocktake.id).timeout(_serverWait);
    } on TimeoutException {
      // Queued on this device; it will sync later.
    } catch (e) {
      if (!mounted) return;
      setState(() => _finishing = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not cancel the count: $e')),
      );
      return;
    }
    if (mounted) Navigator.of(context).pop();
  }

  // ── UI ────────────────────────────────────────────────────────────────────

  static const double _sideMargin = 22;

  List<InventoryItem> _visibleItems() {
    final source = switch (_tab) {
      _ListTab.toFind => _tally.missing,
      _ListTab.found => _tally.found,
      _ListTab.unexpected => _tally.unexpected,
    };
    final query = _query.trim().toLowerCase();
    if (query.isEmpty) return source;
    return source
        .where((item) =>
            item.name.toLowerCase().contains(query) ||
            item.assetId.toLowerCase().contains(query))
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    final keyboardOpen = media.viewInsets.bottom > 0;
    final cameraHeight = (media.size.height * 0.3).clamp(180.0, 300.0);
    final showCamera = _cameraOn && !keyboardOpen && !_finishing;
    final result = _lastResult;
    final items = _visibleItems();

    Widget banner(ScanResult result) => _ResultBanner(
          key: ValueKey(result),
          result: result,
          lookupFailed: _lastLookupFailed,
          places: widget.places,
          scope: widget.stocktake.scope,
        );

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: Column(
              children: [
                _header(),
                if (_saveError != null)
                  _SaveErrorBanner(error: _saveError!, onRetry: _retrySave),
                if (showCamera)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                        _sideMargin, 14, _sideMargin, 0),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(28),
                      child: SizedBox(
                        height: cameraHeight,
                        width: double.infinity,
                        child: Stack(
                          children: [
                            Positioned.fill(
                              child: QrCameraView(onCodeScanned: _onCode),
                            ),
                            if (result != null)
                              Positioned(
                                left: 10,
                                right: 10,
                                bottom: 10,
                                child: banner(result),
                              ),
                          ],
                        ),
                      ),
                    ),
                  )
                else if (result != null)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                        _sideMargin, 14, _sideMargin, 0),
                    child: banner(result),
                  ),
                _ProgressBlock(
                  tally: _tally,
                  pendingWrites: _pendingWrites,
                  hasError: _saveError != null,
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: _sideMargin),
                  child: PorcelainSearchField(
                    controller: _searchController,
                    hintText: 'Search the list or type a code',
                    onSubmitted: (_) => _submitTypedCode(),
                    trailing: _query.trim().isEmpty
                        ? null
                        : PorcelainFieldButton(
                            icon: Icons.keyboard_return_rounded,
                            tooltip: 'Count this code',
                            onPressed: _submitTypedCode,
                            active: true,
                          ),
                  ),
                ),
                const SizedBox(height: 12),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: _sideMargin),
                  child: PorcelainSegmented<_ListTab>(
                    selected: _tab,
                    onChanged: (tab) => setState(() => _tab = tab),
                    segments: [
                      _segment(_ListTab.toFind, 'To find', _tally.missingCount),
                      _segment(_ListTab.found, 'Found', _tally.foundCount),
                      _segment(_ListTab.unexpected, 'Unexpected',
                          _tally.unexpectedCount),
                    ],
                  ),
                ),
                Expanded(
                  child: items.isEmpty
                      ? SingleChildScrollView(child: _emptyState())
                      : ListView.builder(
                          padding: const EdgeInsets.fromLTRB(
                              _sideMargin, 12, _sideMargin, 16),
                          itemCount: items.length,
                          itemBuilder: (context, index) =>
                              _itemRow(items[index]),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
      // The one black button on the screen, pinned so it is always in reach.
      bottomNavigationBar: keyboardOpen
          ? null
          : Align(
              alignment: Alignment.bottomCenter,
              heightFactor: 1,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 720),
                child: HandoverSubmitBar(
                  active: !_finishing,
                  child: FilledButton.icon(
                    onPressed: _finishing ? null : _finish,
                    style: handoverSubmitStyle(),
                    icon: _finishing
                        ? const HandoverButtonSpinner()
                        : const Icon(Icons.flag_outlined, size: 20),
                    label: const Text('Finish count'),
                  ),
                ),
              ),
            ),
    );
  }

  /// Back, what is being counted, the camera switch and the overflow menu.
  Widget _header() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 12, 18, 0),
      child: Row(
        children: [
          PorcelainIconButton(
            icon: Icons.arrow_back_ios_new_rounded,
            tooltip: 'Back',
            onPressed:
                _finishing ? null : () => Navigator.of(context).maybePop(),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Stocktake · ${widget.stocktake.scope.type.label}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
                Text(
                  widget.stocktake.scope.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 19,
                    height: 1.2,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.5,
                    color: AppTheme.primary,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          PorcelainIconButton(
            icon: _cameraOn
                ? Icons.videocam_outlined
                : Icons.videocam_off_outlined,
            tooltip: _cameraOn ? 'Turn camera off' : 'Turn camera on',
            onPressed: () => setState(() => _cameraOn = !_cameraOn),
          ),
          const SizedBox(width: 8),
          PorcelainMenuButton<String>(
            onSelected: (value) {
              if (value == 'cancel') _cancelCount();
            },
            itemBuilder: (context) => const [
              PopupMenuItem(value: 'cancel', child: Text('Cancel this count')),
            ],
          ),
        ],
      ),
    );
  }

  PorcelainSegment<_ListTab> _segment(_ListTab tab, String label, int count) {
    return PorcelainSegment<_ListTab>(
      value: tab,
      label: label,
      count: count,
      key: ValueKey('stocktake-tab-${tab.name}'),
    );
  }

  Widget _emptyState() {
    if (_query.trim().isNotEmpty) {
      return const EmptyState(
        compact: true,
        icon: Icons.search_off,
        title: 'No match in this list',
        message: 'Press enter to count what you typed as a code.',
      );
    }
    return switch (_tab) {
      _ListTab.toFind => _tally.expectedCount == 0
          ? const EmptyState(
              compact: true,
              icon: Icons.inventory_2_outlined,
              title: 'Nothing is expected here',
              message: 'Anything you scan will be listed as unexpected.',
            )
          : const EmptyState(
              compact: true,
              icon: Icons.task_alt,
              title: 'Everything is found',
              message: 'Finish the count to save the report.',
            ),
      _ListTab.found => const EmptyState(
          compact: true,
          icon: Icons.qr_code_scanner,
          title: 'Nothing counted yet',
          message: 'Point the camera at an item label to start.',
        ),
      _ListTab.unexpected => const EmptyState(
          compact: true,
          icon: Icons.verified_outlined,
          title: 'Nothing unexpected',
          message: 'Items that belong somewhere else will be listed here.',
        ),
    };
  }

  /// One item as a white card. The three lists differ by the tone of the
  /// badge and by the action on the right, never by colour.
  Widget _itemRow(InventoryItem item) {
    final removed = _tally.isRemoved(item.id);
    final PorcelainToneIcon badge;
    final String detail;
    final Widget action;
    switch (_tab) {
      case _ListTab.toFind:
        badge = const PorcelainToneIcon(
            icon: Icons.search_rounded, size: 38);
        detail = removed ? 'No longer in the inventory' : item.assetId;
        action = TextButton(
          onPressed: () => _markFound(item),
          style: TextButton.styleFrom(
            backgroundColor: AppTheme.lightSurfaceVariant,
            foregroundColor: AppTheme.primary,
            minimumSize: const Size(0, 44),
            padding: const EdgeInsets.symmetric(horizontal: 14),
            textStyle:
                const TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
          ),
          child: const Text('Mark found'),
        );
      case _ListTab.found:
        badge = const PorcelainToneIcon(
            icon: Icons.check_rounded, tone: PorcelainTone.solid, size: 38);
        detail = item.assetId;
        action = IconButton(
          tooltip: 'Not found after all',
          onPressed: () => _unmarkFound(item),
          color: AppTheme.lightTextSecondary,
          icon: const Icon(Icons.undo_rounded, size: 20),
        );
      case _ListTab.unexpected:
        badge = const PorcelainToneIcon(
            icon: Icons.swap_horiz_rounded,
            tone: PorcelainTone.outline,
            size: 38);
        detail = '${item.assetId} · belongs to '
            '${widget.places.placeOf(widget.stocktake.scope.type, item)}';
        action = IconButton(
          tooltip: 'Remove from this count',
          onPressed: () => _removeUnexpected(item),
          color: AppTheme.lightTextSecondary,
          icon: const Icon(Icons.close_rounded, size: 20),
        );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: PorcelainCard(
        radius: 20,
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        child: Row(
          children: [
            badge,
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    item.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.2,
                      color: AppTheme.primary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    detail,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      height: 1.3,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            action,
          ],
        ),
      ),
    );
  }
}

/// Big "42 of 120 found" numerals, a thin progress bar, what is left to find
/// and whether the count is saved.
class _ProgressBlock extends StatelessWidget {
  const _ProgressBlock({
    required this.tally,
    required this.pendingWrites,
    required this.hasError,
  });

  final StocktakeTally tally;
  final int pendingWrites;
  final bool hasError;

  @override
  Widget build(BuildContext context) {
    final (IconData icon, String label, String tooltip) = hasError
        ? (
            Icons.cloud_off_outlined,
            'Not saved',
            'Some changes could not be saved'
          )
        : pendingWrites > 0
            ? (
                Icons.cloud_upload_outlined,
                'Syncing',
                'Saved on this device. Syncing when online.'
              )
            : (Icons.cloud_done_outlined, 'Saved', 'All changes saved');
    final syncColor = hasError ? AppTheme.error : AppTheme.lightTextSecondary;
    final missing = tally.missingCount;
    final unexpected = tally.unexpectedCount;
    final remaining = [
      if (tally.expectedCount == 0)
        'Nothing expected here'
      else if (missing == 0)
        'Everything found'
      else
        '$missing to find',
      if (unexpected > 0) '$unexpected unexpected',
    ].join(' · ');

    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 16, 22, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: '${tally.foundCount} of ${tally.expectedCount}',
                      ),
                      const TextSpan(
                        text: ' found',
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 0,
                          color: AppTheme.lightTextSecondary,
                        ),
                      ),
                    ],
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 30,
                    height: 1.1,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.9,
                    color: AppTheme.primary,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Tooltip(
                message: tooltip,
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(icon, size: 16, color: syncColor),
                      const SizedBox(width: 5),
                      Text(
                        label,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: syncColor,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(3),
            child: LinearProgressIndicator(
              value: tally.progress,
              minHeight: 6,
              backgroundColor: AppTheme.lightSurfaceVariant,
              valueColor:
                  const AlwaysStoppedAnimation<Color>(AppTheme.primary),
            ),
          ),
          const SizedBox(height: 8),
          Text(
            remaining,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: AppTheme.lightTextSecondary,
            ),
          ),
        ],
      ),
    );
  }
}

/// What the last scan did, as a pill-shaped card: solid black when the item
/// was found, plain white when it was already counted, and outlined when it
/// needs a second look (unexpected or unknown).
class _ResultBanner extends StatelessWidget {
  const _ResultBanner({
    super.key,
    required this.result,
    required this.places,
    required this.scope,
    this.lookupFailed = false,
  });

  final ScanResult result;
  final StocktakePlaceNames places;
  final StocktakeScope scope;

  /// The code is not on this count's list and asking the server about it
  /// failed, so it cannot be called unknown.
  final bool lookupFailed;

  @override
  Widget build(BuildContext context) {
    final item = result.item;
    final itemLabel = item == null ? '' : '${item.name} · ${item.assetId}';
    final (PorcelainTone tone, IconData icon, String title, String detail) =
        switch (result.outcome) {
      ScanOutcome.found => (
          PorcelainTone.solid,
          Icons.check_rounded,
          'Found',
          itemLabel,
        ),
      ScanOutcome.alreadyCounted => (
          PorcelainTone.soft,
          Icons.done_all_rounded,
          'Already counted',
          itemLabel,
        ),
      ScanOutcome.unexpected => (
          PorcelainTone.outline,
          Icons.swap_horiz_rounded,
          'Not expected here',
          '$itemLabel\nBelongs to ${places.placeOf(scope.type, item!)}. '
              'Added to unexpected.',
        ),
      ScanOutcome.alreadyUnexpected => (
          PorcelainTone.outline,
          Icons.swap_horiz_rounded,
          'Already listed as unexpected',
          itemLabel,
        ),
      ScanOutcome.unknown when lookupFailed => (
          PorcelainTone.outline,
          Icons.wifi_off_rounded,
          'Could not check this code',
          '${_shorten(result.payload.displayCode)} is not on this list and '
              'could not be looked up. Check your connection and scan it '
              'again. Nothing was recorded.',
        ),
      ScanOutcome.unknown => (
          PorcelainTone.outline,
          Icons.question_mark_rounded,
          'Unknown code',
          '${_shorten(result.payload.displayCode)} is not in the inventory. '
              'Nothing was recorded.',
        ),
    };
    final solid = tone == PorcelainTone.solid;

    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 10, 18, 10),
        decoration: BoxDecoration(
          color: solid ? AppTheme.primary : AppTheme.lightSurface,
          borderRadius: BorderRadius.circular(28),
          border: tone == PorcelainTone.outline
              ? Border.all(color: AppTheme.primary, width: 1.5)
              : null,
          boxShadow: AppTheme.shadowMd,
        ),
        child: Row(
          children: [
            if (solid)
              // Inverted badge so it stays visible on the black banner.
              Container(
                width: 38,
                height: 38,
                decoration: const BoxDecoration(
                    color: Colors.white, shape: BoxShape.circle),
                child: Icon(icon, size: 19, color: AppTheme.primary),
              )
            else
              PorcelainToneIcon(icon: icon, tone: tone, size: 38),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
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
                      color: solid ? Colors.white : AppTheme.primary,
                    ),
                  ),
                  if (detail.isNotEmpty)
                    Text(
                      detail,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.3,
                        fontWeight: FontWeight.w600,
                        color: solid
                            ? const Color(0xFFD4D4D8)
                            : AppTheme.lightTextSecondary,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  static String _shorten(String code) =>
      code.length <= 40 ? code : '${code.substring(0, 40)}…';
}

/// Shown when a write was refused. This is the one place the error colour
/// stays: a count that is not saved must not be missed.
class _SaveErrorBanner extends StatelessWidget {
  const _SaveErrorBanner({required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 12, 22, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 8, 6, 8),
        decoration: BoxDecoration(
          color: AppTheme.errorContainer,
          borderRadius: BorderRadius.circular(22),
        ),
        child: Row(
          children: [
            const Icon(Icons.error_outline, size: 20, color: AppTheme.error),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                'Some of this count could not be saved: $error',
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.error,
                ),
              ),
            ),
            TextButton(
              onPressed: onRetry,
              style: TextButton.styleFrom(foregroundColor: AppTheme.error),
              child: const Text('Save again'),
            ),
          ],
        ),
      ),
    );
  }
}
