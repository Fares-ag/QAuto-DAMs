import 'package:cloud_firestore/cloud_firestore.dart' show Timestamp;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/firestore_models.dart';
import '../../providers/service_providers.dart';
import '../../providers/permission_providers.dart';
import '../../theme/app_theme.dart';
import '../../utils/app_spacing.dart';
import '../../utils/due_date.dart';
import '../../utils/friendly_errors.dart';
import '../../utils/item_code_lookup.dart';
import '../../utils/operator_layout.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/skeleton_list.dart';
import '../custody/checked_out_items_screen.dart';
import '../items/item_detail_screen.dart';

/// How many open issues are loaded. When the query comes back full there may
/// be more, so the badge then reads "20+".
const int _issueLimit = 20;

/// How many reminders are listed before "and N more".
const int _maxRemindersShown = 8;

// Each section has its own provider, so one failing does not blank the
// others.

final _openIssuesProvider = FutureProvider.autoDispose<List<Issue>>((ref) {
  return ref.watch(issueServiceProvider).listOpenIssues(limit: _issueLimit);
});

/// Live list of checked-out items, for the overdue and due-soon alerts.
final _checkedOutProvider =
    StreamProvider.autoDispose<List<InventoryItem>>((ref) {
  return ref.watch(catalogServiceProvider).watchCheckedOutItems();
});

/// Reminders are stored on the items themselves (`customFields.reminders`,
/// written by the Add Reminder sheet), so they are read from the live item
/// list: one added on an item page shows up here without a refresh.
final _remindersProvider =
    StreamProvider.autoDispose<List<ReminderInfo>>((ref) {
  return ref
      .watch(catalogServiceProvider)
      .watchItems()
      .map((items) => upcomingReminders(items, DateTime.now()));
});

/// A reminder saved on an item.
class ReminderInfo {
  const ReminderInfo({
    required this.title,
    required this.item,
    this.dueDate,
    this.notes,
  });

  final String title;

  /// The item the reminder belongs to (tapping the reminder opens it).
  final InventoryItem item;

  /// Null when the reminder was saved without a date.
  final DateTime? dueDate;
  final String? notes;
}

DateTime? _reminderDate(Object? value) {
  if (value is DateTime) return value;
  if (value is Timestamp) return value.toDate();
  if (value is String && value.trim().isNotEmpty) {
    return DateTime.tryParse(value.trim())?.toLocal();
  }
  return null;
}

/// The reminders on [items] that are still ahead as of [now]: those dated
/// today or later, soonest first, then the ones saved without a date.
/// Reminders whose date has passed are left out. Malformed entries are
/// skipped rather than failing the whole list.
@visibleForTesting
List<ReminderInfo> upcomingReminders(List<InventoryItem> items, DateTime now) {
  final today = DateTime(now.year, now.month, now.day);
  final dated = <ReminderInfo>[];
  final undated = <ReminderInfo>[];
  for (final item in items) {
    final raw = item.customFields?['reminders'];
    if (raw is! List) continue;
    for (final entry in raw) {
      if (entry is! Map) continue;
      final title = entry['title']?.toString().trim() ?? '';
      final notes = entry['notes']?.toString().trim() ?? '';
      final date = _reminderDate(entry['date']);
      final reminder = ReminderInfo(
        title: title.isEmpty ? 'Reminder' : title,
        item: item,
        dueDate: date,
        notes: notes.isEmpty ? null : notes,
      );
      if (date == null) {
        undated.add(reminder);
      } else if (!DateTime(date.year, date.month, date.day).isBefore(today)) {
        dated.add(reminder);
      }
    }
  }
  int byName(ReminderInfo a, ReminderInfo b) {
    final byItem =
        a.item.name.toLowerCase().compareTo(b.item.name.toLowerCase());
    return byItem != 0 ? byItem : a.title.compareTo(b.title);
  }

  dated.sort((a, b) {
    final byDate = a.dueDate!.compareTo(b.dueDate!);
    return byDate != 0 ? byDate : byName(a, b);
  });
  undated.sort(byName);
  return [...dated, ...undated];
}

/// "Today", "Tomorrow" or "5 Dec 2026"; "No date" for an undated reminder.
@visibleForTesting
String reminderDateLabel(DateTime? date, DateTime now) {
  if (date == null) return 'No date';
  final days = DueDate.daysBetween(now, date);
  if (days == 0) return 'Today';
  if (days == 1) return 'Tomorrow';
  return formatShortDate(date);
}

/// Title and badge count for the returns card. The card lists overdue and
/// due-soon items together, so its heading has to describe both: "Overdue
/// returns 1" above four rows would be wrong.
@visibleForTesting
({String title, int count}) returnsHeading({
  required int overdue,
  required int dueSoon,
}) {
  if (overdue > 0 && dueSoon > 0) {
    return (title: 'Overdue and due soon', count: overdue + dueSoon);
  }
  if (overdue > 0) return (title: 'Overdue returns', count: overdue);
  return (title: 'Returns due soon', count: dueSoon);
}

/// Badge text for a list of [count] entries loaded with a query [limit]:
/// a full page means "at least this many".
@visibleForTesting
String countBadge(int count, {int? limit}) =>
    limit != null && count >= limit ? '$limit+' : '$count';

class AlertsScreen extends ConsumerWidget {
  const AlertsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final compact = isOperatorLayoutRole(
        ref.watch(currentUserDataProvider).valueOrNull?.role);
    final sectionGap = compact ? AppSpacing.gapMd : AppSpacing.gapLg;

    Future<void> refresh() async {
      // Returns and reminders are live streams; re-subscribing also retries
      // them after an error.
      ref.invalidate(_checkedOutProvider);
      ref.invalidate(_remindersProvider);
      ref.invalidate(_openIssuesProvider);
      try {
        await ref.read(_openIssuesProvider.future);
      } catch (_) {
        // The issues section shows its own error state.
      }
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Alerts'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh_rounded),
            tooltip: 'Refresh',
            onPressed: refresh,
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.lg,
            AppSpacing.lg,
            (compact ? AppSpacing.lg + AppSpacing.sm : AppSpacing.xl2) +
                MediaQuery.paddingOf(context).bottom,
          ),
          children: [
            Text(
              'Overdue returns, open issues and reminders.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: Theme.of(context).colorScheme.onSurfaceVariant,
                    height: 1.35,
                  ),
            ),
            AppSpacing.gapMd,
            const _ReturnsSection(),
            sectionGap,
            const _IssuesSection(),
            sectionGap,
            const _RemindersSection(),
          ],
        ),
      ),
    );
  }
}

/// Plain words for a section that failed to load, with a Retry.
class _SectionError extends StatelessWidget {
  const _SectionError({
    required this.what,
    required this.error,
    required this.onRetry,
  });

  /// What could not be loaded, e.g. "open issues".
  final String what;
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Could not load $what. ${friendlyLoadError(error)}',
          style: Theme.of(context).textTheme.bodySmall,
        ),
        TextButton.icon(
          onPressed: onRetry,
          icon: const Icon(Icons.refresh_rounded, size: 18),
          label: const Text('Retry'),
        ),
      ],
    );
  }
}

/// Items that are overdue or due back within two days, updated live.
class _ReturnsSection extends ConsumerWidget {
  const _ReturnsSection();

  static const _maxShown = 5;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final checkedOut = ref.watch(_checkedOutProvider);
    final theme = Theme.of(context);

    return checkedOut.when(
      loading: () => const _SectionCard(
        title: 'Returns',
        icon: Icons.assignment_return_outlined,
        iconColor: AppTheme.info,
        child: SkeletonList(itemCount: 2, itemHeight: 48),
      ),
      error: (err, _) => _SectionCard(
        title: 'Returns',
        icon: Icons.assignment_return_outlined,
        iconColor: AppTheme.primary,
        child: _SectionError(
          what: 'checked-out items',
          error: err,
          onRetry: () => ref.invalidate(_checkedOutProvider),
        ),
      ),
      data: (items) {
        final now = DateTime.now();
        final groups = CheckedOutGroups.from(items, now);
        // Overdue first, then due soon: the list and the heading cover the
        // same items.
        final urgent = [...groups.overdue, ...groups.dueSoon];
        final shown = urgent.take(_maxShown).toList();
        final heading = returnsHeading(
          overdue: groups.overdue.length,
          dueSoon: groups.dueSoon.length,
        );
        final hidden = urgent.length - shown.length;

        return _SectionCard(
          title: heading.title,
          badge: heading.count > 0 ? '${heading.count}' : null,
          icon: Icons.assignment_return_outlined,
          iconColor: AppTheme.primary,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (urgent.isEmpty)
                EmptyState(
                  icon: Icons.check_circle_outline_rounded,
                  title: items.isEmpty
                      ? 'Nothing is checked out'
                      : 'No returns are overdue or due soon',
                  compact: true,
                  iconColor: AppTheme.success,
                )
              else
                for (final item in shown)
                  CheckedOutItemTile(item: item, now: now, dense: true),
              if (hidden > 0)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xs),
                  child: Text('and $hidden more',
                      style: theme.textTheme.bodySmall),
                ),
              if (items.isNotEmpty)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const CheckedOutItemsScreen(),
                      ),
                    ),
                    child: Text('View all ${items.length} checked-out items'),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

class _IssuesSection extends ConsumerWidget {
  const _IssuesSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final issues = ref.watch(_openIssuesProvider);

    return issues.when(
      loading: () => const _SectionCard(
        title: 'Open Issues',
        icon: Icons.warning_amber_rounded,
        iconColor: AppTheme.warning,
        child: SkeletonList(itemCount: 2, itemHeight: 48),
      ),
      error: (err, _) => _SectionCard(
        title: 'Open Issues',
        icon: Icons.warning_amber_rounded,
        iconColor: AppTheme.warning,
        child: _SectionError(
          what: 'open issues',
          error: err,
          onRetry: () => ref.invalidate(_openIssuesProvider),
        ),
      ),
      data: (openIssues) => _SectionCard(
        title: 'Open Issues',
        badge: openIssues.isEmpty
            ? null
            : countBadge(openIssues.length, limit: _issueLimit),
        icon: Icons.warning_amber_rounded,
        iconColor: AppTheme.warning,
        child: openIssues.isEmpty
            ? const EmptyState(
                icon: Icons.check_circle_outline_rounded,
                title: 'No open issues',
                compact: true,
                iconColor: AppTheme.success,
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final issue in openIssues) _IssueTile(issue: issue),
                  if (openIssues.length >= _issueLimit)
                    Padding(
                      padding: const EdgeInsets.only(top: AppSpacing.xs),
                      child: Text(
                        'Showing the first $_issueLimit. There may be more.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                ],
              ),
      ),
    );
  }
}

class _RemindersSection extends ConsumerWidget {
  const _RemindersSection();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reminders = ref.watch(_remindersProvider);

    return reminders.when(
      loading: () => const _SectionCard(
        title: 'Upcoming Reminders',
        icon: Icons.notifications_active_rounded,
        iconColor: AppTheme.info,
        child: SkeletonList(itemCount: 2, itemHeight: 48),
      ),
      error: (err, _) => _SectionCard(
        title: 'Upcoming Reminders',
        icon: Icons.notifications_active_rounded,
        iconColor: AppTheme.info,
        child: _SectionError(
          what: 'reminders',
          error: err,
          onRetry: () => ref.invalidate(_remindersProvider),
        ),
      ),
      data: (upcoming) {
        final now = DateTime.now();
        final shown = upcoming.take(_maxRemindersShown).toList();
        final hidden = upcoming.length - shown.length;
        return _SectionCard(
          title: 'Upcoming Reminders',
          badge: upcoming.isEmpty ? null : '${upcoming.length}',
          icon: Icons.notifications_active_rounded,
          iconColor: AppTheme.info,
          child: upcoming.isEmpty
              ? const EmptyState(
                  icon: Icons.notifications_none_rounded,
                  title: 'No upcoming reminders',
                  compact: true,
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final reminder in shown)
                      _ReminderTile(reminder: reminder, now: now),
                    if (hidden > 0)
                      Padding(
                        padding: const EdgeInsets.only(top: AppSpacing.xs),
                        child: Text('and $hidden more',
                            style: Theme.of(context).textTheme.bodySmall),
                      ),
                  ],
                ),
        );
      },
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({
    required this.title,
    required this.child,
    required this.icon,
    required this.iconColor,
    this.badge,
  });

  final String title;
  final Widget child;
  final IconData icon;
  final Color iconColor;

  /// Count shown beside the title ("3", "20+"); null for none.
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final badge = this.badge;
    return Container(
      decoration: BoxDecoration(
        color: cs.surface,
        borderRadius: BorderRadius.circular(AppTheme.radiusCard),
        boxShadow: AppTheme.shadowSm,
      ),
      child: Padding(
        padding: AppSpacing.cardPadding,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: iconColor.withValues(alpha: 0.12),
                    borderRadius: AppSpacing.roundedMd,
                  ),
                  child: Icon(icon, size: 18, color: iconColor),
                ),
                AppSpacing.hGapMd,
                Flexible(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                ),
                if (badge != null) ...[
                  AppSpacing.hGapSm,
                  Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: AppSpacing.sm, vertical: 2),
                    decoration: BoxDecoration(
                      color: iconColor.withValues(alpha: 0.12),
                      borderRadius: AppSpacing.roundedSm,
                    ),
                    child: Text(
                      badge,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                            color: iconColor,
                            fontWeight: FontWeight.w600,
                          ),
                    ),
                  ),
                ],
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            child,
          ],
        ),
      ),
    );
  }
}

/// One open issue. Tapping it loads the item the issue is about and opens
/// that item's page.
class _IssueTile extends ConsumerStatefulWidget {
  const _IssueTile({required this.issue});

  final Issue issue;

  @override
  ConsumerState<_IssueTile> createState() => _IssueTileState();
}

class _IssueTileState extends ConsumerState<_IssueTile> {
  bool _opening = false;

  Future<void> _open() async {
    if (_opening) return;
    final messenger = ScaffoldMessenger.of(context);
    final navigator = Navigator.of(context);
    void say(String message) => messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));

    final itemId = widget.issue.itemId.trim();
    if (!isUsableDocumentId(itemId)) {
      say('This issue is not linked to an item.');
      return;
    }
    setState(() => _opening = true);
    try {
      final item = await ref.read(catalogServiceProvider).getItem(itemId);
      if (!mounted) return;
      if (item == null) {
        say('The item for this issue no longer exists. It may have been '
            'deleted.');
        return;
      }
      await navigator.push(
        MaterialPageRoute<void>(builder: (_) => ItemDetailScreen(item: item)),
      );
      // The issue may have been resolved on the item page.
      if (mounted) ref.invalidate(_openIssuesProvider);
    } catch (e) {
      debugPrint('Could not open the item for an issue: $e');
      say('Could not open the item. ${friendlyLoadError(e)}');
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final issue = widget.issue;
    final priority = (issue.priority ?? 'medium').toLowerCase();
    final Color priorityColor;
    if (priority == 'high' || priority == 'critical') {
      priorityColor = AppTheme.primary;
    } else if (priority == 'medium') {
      priorityColor = AppTheme.warning;
    } else {
      priorityColor = AppTheme.secondary;
    }

    return InkWell(
      onTap: _opening ? null : _open,
      borderRadius: AppSpacing.roundedSm,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
        child: Row(
          children: [
            Container(
              width: 4,
              height: 40,
              decoration: BoxDecoration(
                color: priorityColor,
                borderRadius: AppSpacing.roundedSm,
              ),
            ),
            AppSpacing.hGapMd,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(issue.title,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            fontWeight: FontWeight.w500,
                          )),
                  Text(
                    'Priority: ${issue.priority ?? 'Unknown'}',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: priorityColor,
                        ),
                  ),
                ],
              ),
            ),
            if (_opening)
              const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            else
              const Icon(Icons.chevron_right_rounded, size: 18),
          ],
        ),
      ),
    );
  }
}

/// One reminder: its title, when it is due and which item it is on. Opens
/// that item.
class _ReminderTile extends StatelessWidget {
  const _ReminderTile({required this.reminder, required this.now});

  final ReminderInfo reminder;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final item = reminder.item;
    final itemLabel = item.name.trim().isEmpty ? item.assetId : item.name;
    return InkWell(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(builder: (_) => ItemDetailScreen(item: item)),
      ),
      borderRadius: AppSpacing.roundedSm,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: AppSpacing.xs),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: AppTheme.infoContainer,
                borderRadius: AppSpacing.roundedMd,
              ),
              child: const Icon(Icons.notifications_rounded,
                  size: 16, color: AppTheme.info),
            ),
            AppSpacing.hGapMd,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(reminder.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            fontWeight: FontWeight.w500,
                          )),
                  Text(
                    '${reminderDateLabel(reminder.dueDate, now)} · $itemLabel',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, size: 18),
          ],
        ),
      ),
    );
  }
}
