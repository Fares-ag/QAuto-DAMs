import 'package:flutter/material.dart';

import '../models/firestore_models.dart';
import '../theme/app_theme.dart';

/// Compact check-out indicator for item list rows.
///
/// Shows "With <name>" (or "Checked out" when no name was recorded) while an
/// item is out, plus a solid black "Overdue" pill once its due-back date has
/// passed and a quiet "Due today" pill on the day it is due. Monochrome: the
/// emphasis comes from black against grey, not from colour. Renders nothing
/// for items that are not checked out.
class ItemCheckoutChip extends StatelessWidget {
  const ItemCheckoutChip({
    super.key,
    required this.item,
    this.now,
    this.dense = false,
  });

  final InventoryItem item;

  /// Overrides the clock (tests).
  final DateTime? now;

  /// Smaller text and padding for grid cards.
  final bool dense;

  /// The holder label for [item], or null when it is not checked out.
  static String? holderLabel(InventoryItem item) {
    if (!item.isCheckedOut) return null;
    final name = item.checkedOutToName?.trim() ?? '';
    return name.isEmpty ? 'Checked out' : 'With $name';
  }

  /// "Overdue", "Due today" or null for [item] at [now].
  static String? dueLabel(InventoryItem item, DateTime now) {
    if (!item.isCheckedOut || item.dueBackAt == null) return null;
    if (item.isOverdueAt(now)) return 'Overdue';
    if (item.daysUntilDue(now) == 0) return 'Due today';
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final holder = holderLabel(item);
    if (holder == null) return const SizedBox.shrink();

    final clock = now ?? DateTime.now();
    final due = dueLabel(item, clock);
    final overdue = item.isOverdueAt(clock);

    return Wrap(
      spacing: 6,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        _Pill(
          icon: Icons.assignment_ind_outlined,
          label: holder,
          foreground: AppTheme.primary,
          background: AppTheme.lightSurfaceVariant,
          dense: dense,
        ),
        if (due != null)
          _Pill(
            icon: overdue ? Icons.warning_amber_rounded : Icons.schedule,
            label: due,
            foreground: overdue ? Colors.white : AppTheme.primary,
            background:
                overdue ? AppTheme.primary : AppTheme.lightSurfaceVariant,
            dense: dense,
          ),
      ],
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill({
    required this.icon,
    required this.label,
    required this.foreground,
    required this.background,
    required this.dense,
  });

  final IconData icon;
  final String label;
  final Color foreground;
  final Color background;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    final fontSize = dense ? 10.0 : 11.0;
    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: dense ? 6 : 8,
        vertical: dense ? 2 : 3,
      ),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: fontSize + 2, color: foreground),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: fontSize,
                fontWeight: FontWeight.w800,
                color: foreground,
                height: 1.2,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
