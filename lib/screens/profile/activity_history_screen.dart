import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../utils/friendly_errors.dart';
import '../../utils/item_code_lookup.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';
import '../../widgets/skeleton_list.dart';

/// Shown for a row whose item has been deleted and whose name was not
/// recorded anywhere in the loaded history.
const String activityDeletedItemLabel = 'Deleted item';

/// Shown when the item could not be looked up (for example, offline).
const String activityUnknownItemLabel = 'Item details unavailable';

String _nameAndAssetId(Object? name, Object? assetId) {
  return [
    for (final part in [name, assetId])
      if (part != null && part.toString().trim().isNotEmpty)
        part.toString().trim(),
  ].join(' · ');
}

/// The item name and asset id an entry recorded about itself ("create"
/// entries carry them), or null.
String? _recordedLabel(HistoryEntry entry) {
  final metadata = entry.metadata;
  if (metadata == null) return null;
  final label = _nameAndAssetId(metadata['name'], metadata['assetId']);
  return label.isEmpty ? null : label;
}

/// Works out which item each history entry refers to, as "name · asset id",
/// keyed by item id.
///
/// [items] holds the result of looking each id up: the item, or null when it
/// no longer exists. An id that is absent could not be looked up. A deleted
/// item falls back to the name an earlier entry recorded, then to
/// [activityDeletedItemLabel], so a raw document id is never shown.
@visibleForTesting
Map<String, String> activityItemLabels(
  List<HistoryEntry> entries,
  Map<String, InventoryItem?> items,
) {
  final recorded = <String, String>{};
  for (final entry in entries) {
    final label = _recordedLabel(entry);
    if (label != null) recorded.putIfAbsent(entry.itemId, () => label);
  }

  final labels = <String, String>{};
  for (final entry in entries) {
    final id = entry.itemId;
    if (id.isEmpty || labels.containsKey(id)) continue;
    final item = items[id];
    final current =
        item == null ? '' : _nameAndAssetId(item.name, item.assetId);
    if (current.isNotEmpty) {
      labels[id] = current;
    } else if (recorded.containsKey(id)) {
      labels[id] = recorded[id]!;
    } else if (items.containsKey(id)) {
      labels[id] = activityDeletedItemLabel;
    } else {
      labels[id] = activityUnknownItemLabel;
    }
  }
  return labels;
}

class _Activity {
  const _Activity(this.entries, this.itemLabels);

  final List<HistoryEntry> entries;

  /// "name · asset id" by item id.
  final Map<String, String> itemLabels;
}

class ActivityHistoryScreen extends StatefulWidget {
  const ActivityHistoryScreen({super.key});

  @override
  State<ActivityHistoryScreen> createState() => _ActivityHistoryScreenState();
}

class _ActivityHistoryScreenState extends State<ActivityHistoryScreen> {
  late Future<_Activity> _activity;

  @override
  void initState() {
    super.initState();
    _activity = _load();
  }

  void _retry() {
    setState(() => _activity = _load());
  }

  Future<_Activity> _load() async {
    final history = context.read<HistoryService>();
    final catalog = context.read<CatalogService>();
    final entries = await history.recentHistory(limit: 50);

    // History rows only store the item's id, so load the items they refer
    // to. A failed lookup leaves that one row without a name; it does not
    // fail the page.
    final ids = {
      for (final entry in entries)
        if (isUsableDocumentId(entry.itemId)) entry.itemId,
    };
    final items = <String, InventoryItem?>{};
    await Future.wait([
      for (final id in ids)
        () async {
          try {
            items[id] = await catalog.getItem(id);
          } catch (e) {
            debugPrint('Activity: could not load item $id: $e');
          }
        }(),
    ]);
    return _Activity(entries, activityItemLabels(entries, items));
  }

  static IconData _iconFor(String action) {
    switch (action.toLowerCase().trim()) {
      case 'check_out':
        return Icons.logout_rounded;
      case 'check_in':
        return Icons.login_rounded;
      case 'create':
        return Icons.add_rounded;
      case 'delete':
        return Icons.delete_outline_rounded;
      case 'finance_edit':
        return Icons.account_balance_outlined;
      default:
        return Icons.edit_outlined;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: FutureBuilder<_Activity>(
          future: _activity,
          builder: (context, snapshot) {
            final Widget body;
            if (snapshot.connectionState != ConnectionState.done) {
              body = const PorcelainCard(
                child: SkeletonList(itemCount: 6, itemHeight: 56),
              );
            } else if (snapshot.hasError) {
              body = EmptyState(
                icon: Icons.error_outline_rounded,
                title: 'Could not load activity',
                message: friendlyLoadError(snapshot.error!),
                action: FilledButton.icon(
                  onPressed: _retry,
                  icon: const Icon(Icons.refresh_rounded, size: 18),
                  label: const Text('Retry'),
                ),
              );
            } else {
              final activity = snapshot.data;
              final entries = activity?.entries ?? const <HistoryEntry>[];
              if (entries.isEmpty) {
                body = const EmptyState(
                  icon: Icons.history_rounded,
                  title: 'No recent activity.',
                );
              } else {
                body = PorcelainCard(
                  radius: 26,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                  child: Column(
                    children: [
                      for (final (index, entry) in entries.indexed) ...[
                        if (index > 0)
                          const Divider(height: 1, color: AppTheme.lightBorder),
                        _ActivityRow(
                          entry: entry,
                          icon: _iconFor(entry.action),
                          itemLabel: activity!.itemLabels[entry.itemId] ?? '',
                        ),
                      ],
                    ],
                  ),
                );
              }
            }

            return ListView(
              padding: porcelainPagePadding(context),
              children: [
                const PorcelainSubpageHeader(
                  title: 'Activity',
                  subtitle: 'The latest changes across all items.',
                ),
                const SizedBox(height: 22),
                body,
              ],
            );
          },
        ),
      ),
    );
  }
}

class _ActivityRow extends StatelessWidget {
  const _ActivityRow({
    required this.entry,
    required this.icon,
    required this.itemLabel,
  });

  final HistoryEntry entry;
  final IconData icon;

  /// "name · asset id" of the item this entry is about; empty when the
  /// entry is not about an item.
  final String itemLabel;

  @override
  Widget build(BuildContext context) {
    // The extra line (notes, due date, changed fields). A "create" entry's
    // own detail is the item name again, which the item line already says.
    var detail = entry.displaySubtitle ?? '';
    if (detail == itemLabel || detail == _recordedLabel(entry)) detail = '';
    final timestamp = entry.timestamp;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(
        children: [
          PorcelainIconTile(icon: icon),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  entry.displayTitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppTheme.primary,
                  ),
                ),
                if (itemLabel.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    itemLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.primary,
                    ),
                  ),
                ],
                if (detail.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    detail,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (timestamp != null) ...[
            const SizedBox(width: 10),
            Text(
              formatShortDate(timestamp.toLocal()),
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: AppTheme.lightTextSecondary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
