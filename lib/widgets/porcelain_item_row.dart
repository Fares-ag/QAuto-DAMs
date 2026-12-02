import 'package:flutter/material.dart';

import '../models/firestore_models.dart';
import '../models/item_status.dart';
import '../theme/app_theme.dart';
import '../utils/due_date.dart';
import 'porcelain.dart';

/// What an item row says about an item: the pill on the right, the grey
/// second line, and whether the row is the emphasised (overdue) one.
///
/// Pure, so it can be tested without pumping a widget.
class ItemRowSummary {
  const ItemRowSummary({
    required this.pillLabel,
    required this.pillTone,
    required this.secondLine,
    required this.overdue,
  });

  /// Builds the summary for [item] at [now]. [place] is the resolved
  /// department or location name shown for items that are not checked out.
  /// [assignee] is the name to show for `assignedTo`, which usually holds a
  /// staff id; without it the stored value is shown.
  factory ItemRowSummary.of(
    InventoryItem item, {
    required DateTime now,
    String place = '',
    String? assignee,
  }) {
    if (item.isCheckedOut) {
      final overdue = item.isOverdueAt(now);
      final holder = item.checkedOutToName?.trim() ?? '';
      final due = item.dueBackAt;
      final parts = <String>[
        holder.isEmpty ? 'Checked out' : holder,
        if (due != null) _lowerFirst(DueDate.label(due, now)),
      ];
      return ItemRowSummary(
        pillLabel: overdue ? 'Overdue' : 'Out',
        pillTone: overdue ? PorcelainPillTone.inverse : PorcelainPillTone.soft,
        secondLine: parts.join(' · '),
        overdue: overdue,
      );
    }

    final storedAssignee = item.assignedTo?.trim() ?? '';
    final assigneeName = assignee?.trim() ?? '';
    final shownAssignee = storedAssignee.isEmpty
        ? ''
        : (assigneeName.isNotEmpty ? assigneeName : storedAssignee);
    final trimmedPlace = place.trim();
    final parts = <String>[
      if (item.assetId.trim().isNotEmpty) item.assetId.trim(),
      if (shownAssignee.isNotEmpty)
        'Assigned to $shownAssignee'
      else if (trimmedPlace.isNotEmpty)
        trimmedPlace,
    ];

    final status = ItemStatus.normalize(item.status);
    final String label;
    final PorcelainPillTone tone;
    if (status == ItemStatus.active && storedAssignee.isEmpty) {
      // In service, nobody has it: this is the one outlined state.
      label = 'Available';
      tone = PorcelainPillTone.outline;
    } else if (status == ItemStatus.active) {
      label = 'Assigned';
      tone = PorcelainPillTone.soft;
    } else {
      label = ItemStatus.label(item.status);
      tone = PorcelainPillTone.soft;
    }
    return ItemRowSummary(
      pillLabel: label,
      pillTone: tone,
      secondLine: parts.join(' · '),
      overdue: false,
    );
  }

  final String pillLabel;
  final PorcelainPillTone pillTone;
  final String secondLine;
  final bool overdue;

  static String _lowerFirst(String text) =>
      text.isEmpty ? text : text[0].toLowerCase() + text.substring(1);
}

/// The 48px rounded-square tile at the start of a row: the item's photo when
/// [image] is given, otherwise a neutral icon.
class PorcelainItemTile extends StatelessWidget {
  const PorcelainItemTile({
    super.key,
    this.image,
    this.ink = false,
    this.size = 48,
  });

  /// Photo to show, already sized to cover the tile.
  final Widget? image;

  /// True on the black (overdue) card, where the tile turns dark grey.
  final bool ink;
  final double size;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(size / 3),
      child: Container(
        width: size,
        height: size,
        color: ink ? const Color(0xFF26262B) : const Color(0xFFF0F0F2),
        alignment: Alignment.center,
        child: image ??
            Icon(
              Icons.inventory_2_outlined,
              size: size * 0.46,
              color: ink ? Colors.white : AppTheme.primary,
            ),
      ),
    );
  }
}

/// One item as its own card: tile, bold name, a grey second line and a status
/// pill. An overdue item is the single emphasised row: the whole card turns
/// black with white text.
class PorcelainItemRow extends StatelessWidget {
  const PorcelainItemRow({
    super.key,
    required this.item,
    required this.onTap,
    this.place = '',
    this.assignee,
    this.image,
    this.now,
  });

  final InventoryItem item;
  final VoidCallback onTap;

  /// Department or location name for the second line.
  final String place;

  /// Name of the person the item is assigned to (see [ItemRowSummary.of]).
  final String? assignee;

  /// Item photo for the tile; null shows the neutral icon.
  final Widget? image;

  /// Overrides the clock (tests).
  final DateTime? now;

  @override
  Widget build(BuildContext context) {
    final summary = ItemRowSummary.of(
      item,
      now: now ?? DateTime.now(),
      place: place,
      assignee: assignee,
    );
    final ink = summary.overdue;
    final name = item.name.trim().isEmpty ? 'Unnamed item' : item.name;

    return PorcelainCard(
      ink: ink,
      onTap: onTap,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      child: Row(
        children: [
          PorcelainItemTile(image: image, ink: ink),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 15,
                    height: 1.25,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                    color: ink ? Colors.white : AppTheme.primary,
                  ),
                ),
                if (summary.secondLine.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text(
                    summary.secondLine,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.25,
                      fontWeight: FontWeight.w600,
                      color: ink
                          ? const Color(0xFFC4C4CC)
                          : AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 10),
          // A long custom status must not squeeze the name out of the row.
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 116),
            child: PorcelainPill(summary.pillLabel, tone: summary.pillTone),
          ),
        ],
      ),
    );
  }
}

/// Grid version of [PorcelainItemRow]: photo on top, then the same name,
/// second line and pill.
class PorcelainItemGridCard extends StatelessWidget {
  const PorcelainItemGridCard({
    super.key,
    required this.item,
    required this.onTap,
    this.place = '',
    this.assignee,
    this.image,
    this.now,
  });

  final InventoryItem item;
  final VoidCallback onTap;
  final String place;
  final String? assignee;

  /// Item photo, sized to cover the top of the card; null shows an icon.
  final Widget? image;
  final DateTime? now;

  @override
  Widget build(BuildContext context) {
    final summary = ItemRowSummary.of(
      item,
      now: now ?? DateTime.now(),
      place: place,
      assignee: assignee,
    );
    final ink = summary.overdue;
    final name = item.name.trim().isEmpty ? 'Unnamed item' : item.name;

    return PorcelainCard(
      ink: ink,
      onTap: onTap,
      padding: const EdgeInsets.all(10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: Container(
                width: double.infinity,
                color: ink ? const Color(0xFF26262B) : const Color(0xFFF0F0F2),
                alignment: Alignment.center,
                child: image ??
                    Icon(
                      Icons.inventory_2_outlined,
                      size: 36,
                      color: ink ? Colors.white : AppTheme.primary,
                    ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(6, 10, 6, 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 14,
                    height: 1.25,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                    color: ink ? Colors.white : AppTheme.primary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  summary.secondLine.isEmpty ? ' ' : summary.secondLine,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.25,
                    fontWeight: FontWeight.w600,
                    color: ink
                        ? const Color(0xFFC4C4CC)
                        : AppTheme.lightTextSecondary,
                  ),
                ),
                const SizedBox(height: 8),
                PorcelainPill(summary.pillLabel, tone: summary.pillTone),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// White, fully rounded search field with a soft shadow. [trailing] sits
/// inside the right end (for example a round filter button).
class PorcelainSearchField extends StatelessWidget {
  const PorcelainSearchField({
    super.key,
    required this.controller,
    this.hintText = 'Search',
    this.onSubmitted,
    this.trailing,
  });

  final TextEditingController controller;
  final String hintText;
  final ValueChanged<String>? onSubmitted;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 54,
      padding: const EdgeInsets.only(left: 18, right: 6),
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(27),
        boxShadow: AppTheme.shadowSm,
      ),
      child: Row(
        children: [
          const Icon(Icons.search_rounded,
              size: 21, color: AppTheme.lightTextSecondary),
          const SizedBox(width: 10),
          Expanded(
            child: TextField(
              controller: controller,
              onSubmitted: onSubmitted,
              textInputAction: TextInputAction.search,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                color: AppTheme.primary,
              ),
              decoration: InputDecoration(
                hintText: hintText,
                hintStyle: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.lightTextSecondary,
                ),
                filled: false,
                isDense: true,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                contentPadding: EdgeInsets.zero,
              ),
            ),
          ),
          // Rebuilds only this button as the text changes.
          ValueListenableBuilder<TextEditingValue>(
            valueListenable: controller,
            builder: (context, value, _) {
              if (value.text.isEmpty) return const SizedBox.shrink();
              return IconButton(
                icon: const Icon(Icons.close_rounded, size: 20),
                color: AppTheme.lightTextSecondary,
                tooltip: 'Clear search',
                onPressed: controller.clear,
              );
            },
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// Round 42px grey button for the right end of [PorcelainSearchField].
/// [active] turns it black, to show that filters are open or applied.
class PorcelainFieldButton extends StatelessWidget {
  const PorcelainFieldButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.active = false,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final bool active;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: Material(
        color: active ? AppTheme.primary : AppTheme.lightSurfaceVariant,
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onPressed,
          child: SizedBox(
            width: 42,
            height: 42,
            child: Icon(
              icon,
              size: 19,
              color: active ? Colors.white : AppTheme.primary,
            ),
          ),
        ),
      ),
    );
  }
}

/// Pill filter chip: solid black when selected, white otherwise. [count] is
/// shown after the label in a quieter weight.
class PorcelainFilterChip extends StatelessWidget {
  const PorcelainFilterChip({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.count,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final int? count;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final foreground = selected ? Colors.white : AppTheme.primary;
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? AppTheme.primary : AppTheme.lightSurface,
        shape: const StadiumBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Container(
            height: 42,
            padding: const EdgeInsets.symmetric(horizontal: 16),
            alignment: Alignment.center,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (icon != null) ...[
                  Icon(icon, size: 16, color: foreground),
                  const SizedBox(width: 6),
                ],
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: selected ? FontWeight.w800 : FontWeight.w700,
                    color: foreground,
                  ),
                ),
                if (count != null) ...[
                  const SizedBox(width: 6),
                  Text(
                    '$count',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: selected
                          ? const Color(0xFFC4C4CC)
                          : AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Large page title with a small grey line above it and actions on the right.
class PorcelainPageHeader extends StatelessWidget {
  const PorcelainPageHeader({
    super.key,
    required this.title,
    this.eyebrow,
    this.leading,
    this.actions = const [],
  });

  final String title;

  /// Small grey line above the title ("1,934 assets").
  final String? eyebrow;

  /// Shown before the title block (for example a back button).
  final Widget? leading;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        if (leading != null) ...[
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: leading!,
          ),
          const SizedBox(width: 12),
        ],
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (eyebrow != null && eyebrow!.isNotEmpty)
                Text(
                  eyebrow!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 34,
                  height: 1.1,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -1.3,
                  color: AppTheme.primary,
                ),
              ),
            ],
          ),
        ),
        for (final action in actions) ...[
          const SizedBox(width: 8),
          action,
        ],
      ],
    );
  }
}

/// Round solid black button with a soft shadow, for the page's main action.
class PorcelainInkButton extends StatelessWidget {
  const PorcelainInkButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: DecoratedBox(
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          boxShadow: [
            BoxShadow(
              color: Color(0x380A0A0A),
              blurRadius: 22,
              offset: Offset(0, 10),
            ),
          ],
        ),
        child: Material(
          color: AppTheme.primary,
          shape: const CircleBorder(),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onPressed,
            child: SizedBox(
              width: 48,
              height: 48,
              child: Icon(icon, size: 22, color: Colors.white),
            ),
          ),
        ),
      ),
    );
  }
}

/// Formats a count with thousands separators ("1,934").
String porcelainCount(int value) {
  final digits = value.abs().toString();
  final buffer = StringBuffer(value < 0 ? '-' : '');
  for (var i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 == 0) buffer.write(',');
    buffer.write(digits[i]);
  }
  return buffer.toString();
}
