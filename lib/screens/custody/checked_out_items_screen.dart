import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../utils/due_date.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/handover_widgets.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/skeleton_list.dart';
import '../items/item_detail_screen.dart';

/// Checked-out items split by how urgent their return is.
class CheckedOutGroups {
  CheckedOutGroups._(this.overdue, this.dueSoon, this.later);

  /// Groups [items] as of [now]. Overdue items come longest-overdue first,
  /// due-soon ones soonest first; the rest keep their incoming order.
  factory CheckedOutGroups.from(List<InventoryItem> items, DateTime now) {
    final overdue = <InventoryItem>[];
    final dueSoon = <InventoryItem>[];
    final later = <InventoryItem>[];
    for (final item in items) {
      final due = item.dueBackAt;
      if (due == null) {
        later.add(item);
        continue;
      }
      switch (DueDate.urgency(due, now)) {
        case DueUrgency.overdue:
          overdue.add(item);
        case DueUrgency.dueToday:
        case DueUrgency.dueSoon:
          dueSoon.add(item);
        case DueUrgency.later:
          later.add(item);
      }
    }
    int byDue(InventoryItem a, InventoryItem b) =>
        a.dueBackAt!.compareTo(b.dueBackAt!);
    overdue.sort(byDue);
    dueSoon.sort(byDue);
    return CheckedOutGroups._(overdue, dueSoon, later);
  }

  final List<InventoryItem> overdue;

  /// Due today or within the next two days.
  final List<InventoryItem> dueSoon;

  /// Due later, or with no due date.
  final List<InventoryItem> later;

  int get total => overdue.length + dueSoon.length + later.length;
}

/// Live list of everything that is checked out and who has it.
class CheckedOutItemsScreen extends StatefulWidget {
  const CheckedOutItemsScreen({super.key});

  @override
  State<CheckedOutItemsScreen> createState() => _CheckedOutItemsScreenState();
}

class _CheckedOutItemsScreenState extends State<CheckedOutItemsScreen> {
  late Stream<List<InventoryItem>> _stream;
  final _searchController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _stream = context.read<CatalogService>().watchCheckedOutItems();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _retry() {
    setState(() {
      _stream = context.read<CatalogService>().watchCheckedOutItems();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const HandoverHeader(showCancel: false),
            Expanded(
              child: StreamBuilder<List<InventoryItem>>(
                stream: _stream,
                builder: (context, snapshot) => _buildBody(context, snapshot),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _title(BuildContext context, String subtitle) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          subtitle,
          style: theme.textTheme.bodyMedium?.copyWith(
            fontWeight: FontWeight.w600,
            color: AppTheme.lightTextSecondary,
          ),
        ),
        const SizedBox(height: 4),
        const HandoverHeadline(strong: 'Checked out'),
      ],
    );
  }

  Widget _buildBody(
    BuildContext context,
    AsyncSnapshot<List<InventoryItem>> snapshot,
  ) {
    const padding = EdgeInsets.fromLTRB(22, 18, 22, 32);

    if (snapshot.hasError) {
      return ListView(
        padding: padding,
        children: [
          _title(context, 'Who has what'),
          const SizedBox(height: 24),
          EmptyState(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load checked-out items',
            message: '${snapshot.error}',
            action: FilledButton.icon(
              onPressed: _retry,
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('Retry'),
            ),
          ),
        ],
      );
    }
    if (!snapshot.hasData) {
      return ListView(
        padding: padding,
        physics: const NeverScrollableScrollPhysics(),
        children: [
          _title(context, 'Who has what'),
          const SizedBox(height: 24),
          const SkeletonList(itemCount: 6, itemHeight: 72),
        ],
      );
    }

    final all = snapshot.data!;
    if (all.isEmpty) {
      return ListView(
        padding: padding,
        children: [
          _title(context, 'Who has what'),
          const SizedBox(height: 24),
          const EmptyState(
            icon: Icons.inventory_2_outlined,
            title: 'Nothing is checked out',
            message: 'Items you hand over to staff will appear here.',
          ),
        ],
      );
    }

    final theme = Theme.of(context);
    final now = DateTime.now();
    final query = _searchController.text.trim().toLowerCase();
    final matches = query.isEmpty
        ? all
        : all
            .where((item) =>
                item.name.toLowerCase().contains(query) ||
                item.assetId.toLowerCase().contains(query) ||
                (item.checkedOutToName ?? '').toLowerCase().contains(query))
            .toList();
    final groups = CheckedOutGroups.from(matches, now);
    final overdueTotal = CheckedOutGroups.from(all, now).overdue.length;
    final count = '${all.length} ${all.length == 1 ? 'item' : 'items'}';

    return ListView(
      padding: padding,
      children: [
        _title(
          context,
          overdueTotal == 0 ? count : '$count · $overdueTotal overdue',
        ),
        const SizedBox(height: 18),
        PorcelainPillField(
          controller: _searchController,
          hintText: 'Search by person, item or asset ID',
          icon: Icons.search_rounded,
          onChanged: (_) => setState(() {}),
        ),
        if (matches.isEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 28),
            child: Text(
              'Nothing checked out matches '
              '"${_searchController.text.trim()}".',
              style: theme.textTheme.bodyMedium,
              textAlign: TextAlign.center,
            ),
          ),
        ..._section(theme, 'Overdue', groups.overdue, now),
        ..._section(theme, 'Due soon', groups.dueSoon, now),
        ..._section(theme, 'Out', groups.later, now),
      ],
    );
  }

  List<Widget> _section(
    ThemeData theme,
    String title,
    List<InventoryItem> items,
    DateTime now,
  ) {
    if (items.isEmpty) return const [];
    return [
      Padding(
        padding: const EdgeInsets.only(top: 22, bottom: 10, left: 2),
        child: Row(
          children: [
            Text(title, style: theme.textTheme.titleLarge),
            const SizedBox(width: 8),
            Text(
              '${items.length}',
              style: theme.textTheme.titleLarge
                  ?.copyWith(color: handoverMutedInk),
            ),
          ],
        ),
      ),
      PorcelainCard(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Column(
          children: [
            for (var i = 0; i < items.length; i++) ...[
              if (i > 0) const Divider(height: 1, indent: 70, endIndent: 16),
              CheckedOutItemTile(item: items[i], now: now),
            ],
          ],
        ),
      ),
    ];
  }
}

/// One checked-out item: the holder's initials, what it is, who has it and
/// when it is due (a solid black pill once it is late). Opens the item page,
/// where it can be checked in.
class CheckedOutItemTile extends StatelessWidget {
  const CheckedOutItemTile({
    super.key,
    required this.item,
    required this.now,
    this.dense = false,
  });

  final InventoryItem item;
  final DateTime now;

  /// Tighter variant with no side padding, for use inside another card.
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final holder = item.checkedOutToName?.trim() ?? '';
    final due = item.dueBackAt;
    final overdue = item.isOverdueAt(now);

    return InkWell(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => ItemDetailScreen(item: item)),
      ),
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: dense ? 56 : 64),
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: dense ? 0 : 14,
            vertical: dense ? 6 : 10,
          ),
          child: Row(
            children: [
              PorcelainAvatar(
                name: holder,
                size: dense ? 38 : 42,
                solid: overdue,
              ),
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
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -0.2,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [
                        if (holder.isNotEmpty) holder else 'Holder not recorded',
                        item.assetId,
                      ].join(' · '),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall
                          ?.copyWith(color: AppTheme.lightTextSecondary),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (due == null)
                const Icon(Icons.chevron_right_rounded,
                    size: 20, color: AppTheme.lightTextTertiary)
              else
                PorcelainPill(
                  DueDate.label(due, now),
                  tone: overdue
                      ? PorcelainPillTone.solid
                      : PorcelainPillTone.soft,
                ),
            ],
          ),
        ),
      ),
    );
  }
}
