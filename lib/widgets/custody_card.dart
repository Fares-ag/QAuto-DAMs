import 'package:flutter/material.dart';

import '../models/firestore_models.dart';
import '../theme/app_theme.dart';
import '../utils/due_date.dart';
import 'porcelain.dart';

/// Summary of who has an item right now. Shows the holder, when it is due
/// back and how much of the loan has elapsed; turns solid black when the
/// return is overdue. The check-out / check-in action itself lives in the
/// bar pinned to the bottom of the item page.
class CustodyCard extends StatelessWidget {
  const CustodyCard({super.key, required this.item, this.now});

  final InventoryItem item;

  /// Clock override for tests; defaults to the current time.
  final DateTime? now;

  /// Share of the loan period that has passed (0-1), or null when the item
  /// has no check-out time or no due date to measure against.
  static double? elapsedFraction(InventoryItem item, DateTime now) {
    final start = item.checkedOutAt;
    final due = item.dueBackAt;
    if (start == null || due == null) return null;
    final total = due.difference(start).inSeconds;
    if (total <= 0) return 1;
    final elapsed = now.difference(start).inSeconds;
    return (elapsed / total).clamp(0.0, 1.0).toDouble();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final at = now ?? DateTime.now();

    if (!item.isCheckedOut) {
      return PorcelainCard(
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: const BoxDecoration(
                color: AppTheme.lightSurfaceVariant,
                shape: BoxShape.circle,
              ),
              child: const Icon(Icons.check_rounded,
                  size: 22, color: AppTheme.primary),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Available', style: theme.textTheme.titleMedium),
                  const SizedBox(height: 2),
                  Text(
                    'Not checked out',
                    style: theme.textTheme.bodySmall
                        ?.copyWith(color: AppTheme.lightTextSecondary),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }

    final holder = item.checkedOutToName?.trim() ?? '';
    final due = item.dueBackAt;
    final overdue = item.isOverdueAt(at);
    final fraction = elapsedFraction(item, at);
    final ink = overdue;
    final primaryText = ink ? Colors.white : AppTheme.primary;
    final secondaryText =
        ink ? const Color(0xFFC4C4CC) : AppTheme.lightTextSecondary;

    final String detail;
    if (due != null) {
      detail = 'Back by ${formatShortDate(due)}';
    } else if (item.checkedOutAt != null) {
      detail = 'Since ${formatShortDate(item.checkedOutAt!)} · no due date';
    } else {
      detail = 'No due date';
    }

    return PorcelainCard(
      ink: ink,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              if (holder.isEmpty)
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(
                    color: ink ? const Color(0xFF26262B) : AppTheme.primary,
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(Icons.person_outline_rounded,
                      size: 22, color: Colors.white),
                )
              else if (ink)
                // On the black card the avatar inverts so it stays visible.
                Container(
                  width: 46,
                  height: 46,
                  alignment: Alignment.center,
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    shape: BoxShape.circle,
                  ),
                  child: Text(
                    porcelainInitials(holder),
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: AppTheme.primary,
                    ),
                  ),
                )
              else
                PorcelainAvatar(name: holder, size: 46, solid: true),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      holder.isEmpty ? 'Checked out' : 'With $holder',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium
                          ?.copyWith(color: primaryText),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      detail,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall
                          ?.copyWith(color: secondaryText),
                    ),
                  ],
                ),
              ),
              if (due != null) ...[
                const SizedBox(width: 8),
                PorcelainPill(
                  DueDate.label(due, at),
                  tone: ink
                      ? PorcelainPillTone.inverse
                      : PorcelainPillTone.soft,
                ),
              ],
            ],
          ),
          if (fraction != null) ...[
            const SizedBox(height: 14),
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: LinearProgressIndicator(
                value: fraction,
                minHeight: 6,
                backgroundColor: ink
                    ? const Color(0xFF3F3F46)
                    : AppTheme.lightSurfaceVariant,
                valueColor: AlwaysStoppedAnimation<Color>(
                    ink ? Colors.white : AppTheme.primary),
                semanticsLabel: 'Share of the loan period that has passed',
              ),
            ),
          ],
        ],
      ),
    );
  }
}
