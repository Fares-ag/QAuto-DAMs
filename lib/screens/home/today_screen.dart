import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../navigation/app_router.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../utils/due_date.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../custody/checked_out_items_screen.dart';
import '../items/bulk_assign_screen.dart';
import '../items/item_detail_screen.dart';
import '../profile/profile_screen.dart';
import '../qr/bulk_qr_print_screen.dart';
import '../qr/qr_scanner_screen.dart';

/// What the operator's day looks like, worked out from the checked-out items.
class TodaySummary {
  TodaySummary._(this.outNow, this.dueToday, this.overdue, this.dueList);

  factory TodaySummary.from(List<InventoryItem> checkedOut, DateTime now) {
    final overdue = <InventoryItem>[];
    final dueToday = <InventoryItem>[];
    for (final item in checkedOut) {
      final due = item.dueBackAt;
      if (due == null) continue;
      switch (DueDate.urgency(due, now)) {
        case DueUrgency.overdue:
          overdue.add(item);
        case DueUrgency.dueToday:
          dueToday.add(item);
        case DueUrgency.dueSoon:
        case DueUrgency.later:
          break;
      }
    }
    int byDue(InventoryItem a, InventoryItem b) =>
        a.dueBackAt!.compareTo(b.dueBackAt!);
    overdue.sort(byDue);
    dueToday.sort(byDue);
    return TodaySummary._(
      checkedOut.length,
      dueToday.length,
      overdue.length,
      // Overdue first: they are the ones to chase.
      [...overdue, ...dueToday],
    );
  }

  final int outNow;
  final int dueToday;
  final int overdue;

  /// Overdue items (longest overdue first), then the ones due today.
  final List<InventoryItem> dueList;
}

/// "Good morning" / "Good afternoon" / "Good evening" for [now].
String greetingFor(DateTime now) {
  if (now.hour < 12) return 'Good morning';
  if (now.hour < 18) return 'Good afternoon';
  return 'Good evening';
}

const _weekdays = [
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
];
const _months = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/// The operator's home: scan first, then what is out and what is due back.
class TodayScreen extends StatefulWidget {
  const TodayScreen({super.key});

  @override
  State<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends State<TodayScreen> {
  static const _maxDueRows = 5;

  late Stream<List<InventoryItem>> _checkedOut;

  @override
  void initState() {
    super.initState();
    _checkedOut = context.read<CatalogService>().watchCheckedOutItems();
  }

  void _retry() {
    setState(() {
      _checkedOut = context.read<CatalogService>().watchCheckedOutItems();
    });
  }

  void _openScanner() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const QrScannerScreen()),
    );
  }

  void _openCheckedOut() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const CheckedOutItemsScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final now = DateTime.now();
    final user = FirebaseAuth.instance.currentUser;
    final fullName = user?.displayName?.trim() ?? '';
    final firstName = fullName.isEmpty ? null : fullName.split(RegExp(r'\s+')).first;
    final initialsSource = fullName.isNotEmpty
        ? fullName
        : (user?.email?.split('@').first ?? '');

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: StreamBuilder<List<InventoryItem>>(
          stream: _checkedOut,
          builder: (context, snapshot) {
            final summary = snapshot.hasData
                ? TodaySummary.from(snapshot.data!, now)
                : null;

            return ListView(
              padding: EdgeInsets.fromLTRB(
                  22, 16, 22, 24 + MediaQuery.paddingOf(context).bottom),
              children: [
                Row(
                  children: [
                    SvgPicture.asset('assets/QAuto Logo.svg',
                        width: 28, height: 28),
                    const SizedBox(width: 10),
                    SvgPicture.asset('assets/QAuto Word.svg',
                        height: 20, semanticsLabel: 'Q-Auto'),
                    const Spacer(),
                    Semantics(
                      button: true,
                      label: 'Your profile',
                      child: InkResponse(
                        radius: 26,
                        onTap: () => Navigator.of(context).push(
                          MaterialPageRoute(
                              builder: (_) => const ProfileScreen()),
                        ),
                        child: Container(
                          width: 44,
                          height: 44,
                          alignment: Alignment.center,
                          decoration: const BoxDecoration(
                            color: AppTheme.lightSurface,
                            shape: BoxShape.circle,
                            boxShadow: AppTheme.shadowSm,
                          ),
                          child: Text(
                            porcelainInitials(initialsSource),
                            style: const TextStyle(
                                fontSize: 13, fontWeight: FontWeight.w800),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 24),
                Text(
                  '${_weekdays[now.weekday - 1]}, ${now.day} '
                  '${_months[now.month - 1]}',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
                const SizedBox(height: 6),
                Text.rich(
                  TextSpan(
                    text: firstName == null
                        ? greetingFor(now)
                        : '${greetingFor(now)}, ',
                    style: const TextStyle(color: Color(0xFF8A8A92)),
                    children: [
                      if (firstName != null)
                        TextSpan(
                          text: firstName,
                          style: const TextStyle(color: AppTheme.primary),
                        ),
                    ],
                  ),
                  style: theme.textTheme.displaySmall?.copyWith(
                    fontSize: 36,
                    height: 1.08,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -1.3,
                  ),
                ),
                const SizedBox(height: 22),
                _ScanHero(onTap: _openScanner),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: _StatCard(
                          value: summary?.outNow, label: 'Out now'),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _StatCard(
                          value: summary?.dueToday, label: 'Due today'),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _StatCard(
                          value: summary?.overdue, label: 'Overdue'),
                    ),
                  ],
                ),
                const SizedBox(height: 26),
                PorcelainSectionHeader(
                  title: 'Due back today',
                  actionLabel: 'See all',
                  onAction: _openCheckedOut,
                ),
                const SizedBox(height: 6),
                if (snapshot.hasError)
                  PorcelainCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Could not load checked-out items.',
                            style: theme.textTheme.titleSmall),
                        const SizedBox(height: 4),
                        Text('${snapshot.error}',
                            style: theme.textTheme.bodySmall),
                        TextButton(
                            onPressed: _retry, child: const Text('Retry')),
                      ],
                    ),
                  )
                else if (summary == null)
                  const PorcelainCard(
                    child: SizedBox(
                      height: 96,
                      child: Center(
                        child: SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                      ),
                    ),
                  )
                else if (summary.dueList.isEmpty)
                  PorcelainCard(
                    padding: const EdgeInsets.all(20),
                    child: Text(
                      summary.outNow == 0
                          ? 'Nothing is checked out.'
                          : 'Nothing is due back today.',
                      style: theme.textTheme.bodyMedium?.copyWith(
                          color: AppTheme.lightTextSecondary),
                    ),
                  )
                else
                  PorcelainCard(
                    radius: 26,
                    padding:
                        const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                    child: Column(
                      children: [
                        for (final (index, item)
                            in summary.dueList.take(_maxDueRows).indexed) ...[
                          if (index > 0)
                            const Divider(
                                height: 1, color: AppTheme.lightBorder),
                          _DueRow(item: item, now: now),
                        ],
                      ],
                    ),
                  ),
                const SizedBox(height: 26),
                const PorcelainSectionHeader(title: 'Shortcuts'),
                const SizedBox(height: 10),
                PorcelainCard(
                  radius: 26,
                  padding:
                      const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                  child: Column(
                    children: [
                      ItemManagementOnly(
                        child: _Shortcut(
                          icon: Icons.add_rounded,
                          label: 'Add an item',
                          onTap: () =>
                              Navigator.of(context).pushNamed('/items/add'),
                        ),
                      ),
                      ItemManagementOnly(
                        child: _Shortcut(
                          icon: Icons.fact_check_outlined,
                          label: 'Stocktake',
                          onTap: () =>
                              Navigator.of(context).pushNamed('/stocktake'),
                        ),
                      ),
                      _Shortcut(
                        icon: Icons.pending_actions_rounded,
                        label: 'Pending approvals',
                        onTap: () =>
                            Navigator.of(context).pushNamed('/approvals'),
                      ),
                      ItemManagementOnly(
                        child: _Shortcut(
                          icon: Icons.group_add_outlined,
                          label: 'Bulk assign',
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(
                                builder: (_) => const BulkAssignScreen()),
                          ),
                        ),
                      ),
                      _Shortcut(
                        icon: Icons.print_outlined,
                        label: 'Print QR labels',
                        onTap: () => Navigator.of(context)
                            .pushNamed(BulkQrPrintScreen.routeName),
                      ),
                      ReportsOnly(
                        child: _Shortcut(
                          icon: Icons.bar_chart_rounded,
                          label: 'Reports',
                          onTap: () => Navigator.of(context)
                              .pushNamed(AppRouter.reportsRoute),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// The one solid black block on the page: the primary job, scanning.
class _ScanHero extends StatelessWidget {
  const _ScanHero({required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final radius = BorderRadius.circular(AppTheme.radiusHero);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: AppTheme.primary,
        borderRadius: radius,
        boxShadow: AppTheme.shadowInk,
      ),
      child: Material(
        type: MaterialType.transparency,
        borderRadius: radius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            height: 160,
            child: Stack(
              children: [
                Positioned(
                  right: -36,
                  bottom: -48,
                  child: Opacity(
                    opacity: 0.09,
                    child: SvgPicture.asset('assets/Q-Auto Logo White.svg',
                        width: 200, height: 200, excludeFromSemantics: true),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Scan an item',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 26,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.6,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Check out · Check in · Look up',
                        style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.82),
                          fontSize: 14,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      const Spacer(),
                      Align(
                        alignment: Alignment.bottomRight,
                        child: Container(
                          width: 60,
                          height: 60,
                          decoration: const BoxDecoration(
                              color: Colors.white, shape: BoxShape.circle),
                          child: const Icon(Icons.qr_code_scanner_rounded,
                              color: AppTheme.primary, size: 28),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StatCard extends StatelessWidget {
  const _StatCard({required this.value, required this.label});

  /// Null while loading.
  final int? value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      radius: 22,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value?.toString() ?? '–',
            style: const TextStyle(
              fontSize: 28,
              height: 1.1,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.8,
              fontFeatures: [FontFeature.tabularFigures()],
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: AppTheme.lightTextSecondary,
            ),
          ),
        ],
      ),
    );
  }
}

class _DueRow extends StatelessWidget {
  const _DueRow({required this.item, required this.now});

  final InventoryItem item;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final holder = item.checkedOutToName?.trim() ?? '';
    final due = item.dueBackAt!;
    final overdue = item.isOverdueAt(now);
    return InkWell(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => ItemDetailScreen(item: item)),
      ),
      child: SizedBox(
        height: 64,
        child: Row(
          children: [
            PorcelainAvatar(
                name: holder.isEmpty ? item.name : holder, solid: overdue),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 15, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    holder.isEmpty
                        ? item.assetId
                        : '$holder · ${item.assetId}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            if (overdue)
              PorcelainPill(DueDate.label(due, now),
                  tone: PorcelainPillTone.solid)
            else
              const Text(
                'Today',
                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
              ),
          ],
        ),
      ),
    );
  }
}

class _Shortcut extends StatelessWidget {
  const _Shortcut({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      onTap: onTap,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      contentPadding: const EdgeInsets.symmetric(horizontal: 12),
      leading: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: AppTheme.lightSurfaceVariant,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Icon(icon, size: 20, color: AppTheme.primary),
      ),
      title: Text(
        label,
        style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
      ),
      trailing: const Icon(Icons.chevron_right_rounded,
          size: 20, color: AppTheme.lightTextTertiary),
    );
  }
}
