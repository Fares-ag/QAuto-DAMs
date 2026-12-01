import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'porcelain.dart';
import 'porcelain_item_row.dart';

/// Porcelain pieces shared by the stocktake and report screens: the page
/// header with a back button, a pill segmented control, a pill dropdown, a
/// stat card and a round tone icon.

/// Top of a pushed page: a round white back button with optional actions on
/// the right, then the large page title (and a small grey line above it).
class PorcelainBackHeader extends StatelessWidget {
  const PorcelainBackHeader({
    super.key,
    required this.title,
    this.eyebrow,
    this.actions = const [],
    this.backEnabled = true,
  });

  final String title;
  final String? eyebrow;
  final List<Widget> actions;
  final bool backEnabled;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            PorcelainIconButton(
              icon: Icons.arrow_back_ios_new_rounded,
              tooltip: 'Back',
              onPressed: backEnabled
                  ? () => Navigator.of(context).maybePop()
                  : null,
            ),
            const Spacer(),
            for (final action in actions) ...[
              const SizedBox(width: 8),
              action,
            ],
          ],
        ),
        const SizedBox(height: 20),
        PorcelainPageHeader(title: title, eyebrow: eyebrow),
      ],
    );
  }
}

/// One option of a [PorcelainSegmented] control.
class PorcelainSegment<T> {
  const PorcelainSegment({
    required this.value,
    required this.label,
    this.count,
    this.icon,
    this.key,
  });

  final T value;
  final String label;

  /// Shown above the label as a bold number when set.
  final int? count;
  final IconData? icon;

  /// Key for the tappable segment (used by tests to find it).
  final Key? key;
}

/// Pill segmented control: a white track with equal-width options, the
/// chosen one a solid black pill.
class PorcelainSegmented<T> extends StatelessWidget {
  const PorcelainSegmented({
    super.key,
    required this.segments,
    required this.selected,
    required this.onChanged,
  });

  final List<PorcelainSegment<T>> segments;
  final T selected;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final hasCounts = segments.any((s) => s.count != null);
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(hasCounts ? 28 : 26),
        boxShadow: AppTheme.shadowSm,
      ),
      child: Row(
        children: [
          for (final segment in segments)
            Expanded(child: _segment(segment, hasCounts)),
        ],
      ),
    );
  }

  Widget _segment(PorcelainSegment<T> segment, bool hasCounts) {
    final isSelected = segment.value == selected;
    final foreground = isSelected ? Colors.white : AppTheme.primary;
    final quiet = isSelected ? const Color(0xFFC4C4CC) : AppTheme.lightTextSecondary;
    final count = segment.count;
    return Semantics(
      button: true,
      selected: isSelected,
      label: count == null ? segment.label : '${segment.label}, $count',
      excludeSemantics: true,
      child: Material(
        key: segment.key,
        color: isSelected ? AppTheme.primary : Colors.transparent,
        borderRadius: BorderRadius.circular(24),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => onChanged(segment.value),
          child: ConstrainedBox(
            constraints: BoxConstraints(minHeight: hasCounts ? 52 : 44),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
              child: count == null
                  ? Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        if (segment.icon != null) ...[
                          Icon(segment.icon, size: 16, color: foreground),
                          const SizedBox(width: 6),
                        ],
                        Flexible(
                          child: Text(
                            segment.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: isSelected
                                  ? FontWeight.w800
                                  : FontWeight.w700,
                              color: foreground,
                            ),
                          ),
                        ),
                      ],
                    )
                  : Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '$count',
                          style: TextStyle(
                            fontSize: 17,
                            height: 1.15,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.3,
                            color: foreground,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        Text(
                          segment.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            height: 1.25,
                            fontWeight: FontWeight.w700,
                            color: quiet,
                          ),
                        ),
                      ],
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A dropdown shaped as a pale pill, for use inside a white card.
class PorcelainPillDropdown<T> extends StatelessWidget {
  const PorcelainPillDropdown({
    super.key,
    required this.value,
    required this.items,
    required this.onChanged,
    this.hint,
  });

  final T? value;
  final List<DropdownMenuItem<T>> items;

  /// Null disables the dropdown.
  final ValueChanged<T?>? onChanged;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    const textStyle = TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w700,
      color: AppTheme.primary,
    );
    return Container(
      height: 52,
      padding: const EdgeInsets.only(left: 18, right: 10),
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(26),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<T>(
          value: value,
          items: items,
          onChanged: onChanged,
          isExpanded: true,
          borderRadius: BorderRadius.circular(20),
          dropdownColor: AppTheme.lightSurface,
          icon: const Icon(Icons.keyboard_arrow_down_rounded,
              color: AppTheme.primary),
          style: textStyle,
          hint: hint == null
              ? null
              : Text(
                  hint!,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: textStyle.copyWith(
                      color: AppTheme.lightTextSecondary),
                ),
        ),
      ),
    );
  }
}

/// Small white card with one bold number over a grey label.
class PorcelainStatCard extends StatelessWidget {
  const PorcelainStatCard({
    super.key,
    required this.value,
    required this.label,
  });

  final int value;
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
            porcelainCount(value),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 28,
              height: 1.1,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.8,
              color: AppTheme.primary,
              fontFeatures: [FontFeature.tabularFigures()],
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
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

/// How strongly a [PorcelainToneIcon] stands out. Monochrome: the three
/// states of a count are told apart by tone and icon, never by colour.
enum PorcelainTone {
  /// Pale grey disc, black icon. Settled, nothing to do.
  soft,

  /// Black ring on white. Worth a look.
  outline,

  /// Solid black disc, white icon. The one to act on.
  solid,
}

/// Round icon badge in one of three monochrome tones.
class PorcelainToneIcon extends StatelessWidget {
  const PorcelainToneIcon({
    super.key,
    required this.icon,
    this.tone = PorcelainTone.soft,
    this.size = 40,
  });

  final IconData icon;
  final PorcelainTone tone;
  final double size;

  @override
  Widget build(BuildContext context) {
    final Color background;
    final Color foreground;
    BoxBorder? border;
    switch (tone) {
      case PorcelainTone.soft:
        background = AppTheme.lightSurfaceVariant;
        foreground = AppTheme.primary;
      case PorcelainTone.outline:
        background = Colors.transparent;
        foreground = AppTheme.primary;
        border = Border.all(color: AppTheme.primary, width: 1.5);
      case PorcelainTone.solid:
        background = AppTheme.primary;
        foreground = Colors.white;
    }
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: background,
        border: border,
        shape: BoxShape.circle,
      ),
      child: Icon(icon, size: size * 0.5, color: foreground),
    );
  }
}

/// Round white 44px "more" button that opens a menu, for page headers.
class PorcelainMenuButton<T> extends StatelessWidget {
  const PorcelainMenuButton({
    super.key,
    required this.itemBuilder,
    required this.onSelected,
    this.tooltip = 'More',
  });

  final PopupMenuItemBuilder<T> itemBuilder;
  final PopupMenuItemSelected<T> onSelected;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppTheme.lightSurface,
        shape: BoxShape.circle,
        boxShadow: AppTheme.shadowSm,
      ),
      child: SizedBox(
        width: 44,
        height: 44,
        child: PopupMenuButton<T>(
          tooltip: tooltip,
          padding: EdgeInsets.zero,
          icon: const Icon(Icons.more_horiz_rounded,
              size: 20, color: AppTheme.primary),
          shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(20)),
          onSelected: onSelected,
          itemBuilder: itemBuilder,
        ),
      ),
    );
  }
}
