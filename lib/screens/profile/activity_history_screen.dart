import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';
import '../../widgets/skeleton_list.dart';

class ActivityHistoryScreen extends StatelessWidget {
  const ActivityHistoryScreen({super.key});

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
        child: FutureBuilder<List<HistoryEntry>>(
          future: context.read<HistoryService>().recentHistory(limit: 50),
          builder: (context, snapshot) {
            final Widget body;
            if (snapshot.connectionState == ConnectionState.waiting) {
              body = const PorcelainCard(
                child: SkeletonList(itemCount: 6, itemHeight: 56),
              );
            } else if (snapshot.hasError) {
              body = EmptyState(
                icon: Icons.error_outline_rounded,
                title: 'Failed to load history',
                message: '${snapshot.error}',
              );
            } else {
              final entries = snapshot.data ?? const <HistoryEntry>[];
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
  const _ActivityRow({required this.entry, required this.icon});

  final HistoryEntry entry;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final subtitle =
        entry.displaySubtitle ?? (entry.itemId.isNotEmpty ? entry.itemId : '');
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
                if (subtitle.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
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
