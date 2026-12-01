import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Shared building blocks for the Porcelain look: soft white cards on a pale
/// ground, black ink, pill shapes, and no colour.

/// Up to two initials for an avatar ("Ahmed Ali" -> "AA").
String porcelainInitials(String name) {
  final parts =
      name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  if (parts.length == 1) return parts.first[0].toUpperCase();
  return (parts.first[0] + parts.last[0]).toUpperCase();
}

/// A white card with a large radius and one soft shadow. Set [ink] for the
/// solid black variant used to emphasise a single element (for example an
/// overdue row); text inside should then be white.
class PorcelainCard extends StatelessWidget {
  const PorcelainCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = AppTheme.radiusCard,
    this.ink = false,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final bool ink;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final borderRadius = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: ink ? AppTheme.primary : AppTheme.lightSurface,
        borderRadius: borderRadius,
        boxShadow: ink ? AppTheme.shadowLg : AppTheme.shadowSm,
      ),
      child: Material(
        type: MaterialType.transparency,
        borderRadius: borderRadius,
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

/// Round initials avatar. [solid] is black with white letters.
class PorcelainAvatar extends StatelessWidget {
  const PorcelainAvatar({
    super.key,
    required this.name,
    this.size = 42,
    this.solid = false,
  });

  final String name;
  final double size;
  final bool solid;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: solid ? AppTheme.primary : AppTheme.lightSurfaceVariant,
        shape: BoxShape.circle,
      ),
      child: Text(
        porcelainInitials(name),
        style: TextStyle(
          fontSize: size * 0.31,
          fontWeight: FontWeight.w800,
          color: solid ? Colors.white : AppTheme.primary,
        ),
      ),
    );
  }
}

enum PorcelainPillTone {
  /// Pale grey fill, black text. The default, neutral state.
  soft,

  /// Black outline on transparent. Used for "Available".
  outline,

  /// Solid black, white text. Used sparingly, for the one thing to notice.
  solid,

  /// White fill, black text. For use on a black ([PorcelainCard.ink]) card.
  inverse,
}

/// Small status pill. Monochrome: meaning comes from the word and the tone.
class PorcelainPill extends StatelessWidget {
  const PorcelainPill(this.label,
      {super.key, this.tone = PorcelainPillTone.soft});

  final String label;
  final PorcelainPillTone tone;

  @override
  Widget build(BuildContext context) {
    final Color background;
    final Color foreground;
    BoxBorder? border;
    switch (tone) {
      case PorcelainPillTone.soft:
        background = AppTheme.lightSurfaceVariant;
        foreground = AppTheme.primary;
      case PorcelainPillTone.outline:
        background = Colors.transparent;
        foreground = AppTheme.primary;
        border = Border.all(color: AppTheme.primary, width: 1.5);
      case PorcelainPillTone.solid:
        background = AppTheme.primary;
        foreground = Colors.white;
      case PorcelainPillTone.inverse:
        background = Colors.white;
        foreground = AppTheme.primary;
    }
    return Container(
      padding: EdgeInsets.symmetric(
          horizontal: 11, vertical: border == null ? 6 : 4.5),
      decoration: BoxDecoration(
        color: background,
        border: border,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 12,
          height: 1.1,
          fontWeight: FontWeight.w800,
          color: foreground,
        ),
      ),
    );
  }
}

/// Section title with an optional text action on the right ("See all").
class PorcelainSectionHeader extends StatelessWidget {
  const PorcelainSectionHeader({
    super.key,
    required this.title,
    this.actionLabel,
    this.onAction,
  });

  final String title;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Text(
            title,
            style: Theme.of(context).textTheme.titleLarge,
          ),
        ),
        if (actionLabel != null)
          TextButton(
            onPressed: onAction,
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 8),
            ),
            child: Text(actionLabel!),
          ),
      ],
    );
  }
}

/// A round 44px icon button on a white disc, used in page headers.
class PorcelainIconButton extends StatelessWidget {
  const PorcelainIconButton({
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
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: AppTheme.lightSurface,
        shape: BoxShape.circle,
        boxShadow: AppTheme.shadowSm,
      ),
      child: IconButton(
        icon: Icon(icon, size: 20, color: AppTheme.primary),
        tooltip: tooltip,
        onPressed: onPressed,
        constraints: const BoxConstraints.tightFor(width: 44, height: 44),
        padding: EdgeInsets.zero,
      ),
    );
  }
}
