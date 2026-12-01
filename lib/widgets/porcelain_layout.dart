import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'porcelain.dart';

/// Layout helpers shared by the Porcelain form, menu and state screens.

/// Padding for a full-width scroll view whose content should stay in a
/// centred column no wider than [maxWidth] (480 for forms and menus, 1100
/// for dashboards and tables). Padding the scroll view, rather than
/// constraining it, keeps the whole window scrollable on wide screens.
/// The bottom inset includes the system/navigation-bar padding.
EdgeInsets porcelainPagePadding(
  BuildContext context, {
  double maxWidth = 480,
  double side = 22,
  double top = 16,
  double bottom = 24,
}) {
  final width = MediaQuery.sizeOf(context).width;
  final horizontal =
      width > maxWidth + side * 2 ? (width - maxWidth) / 2 : side;
  return EdgeInsets.fromLTRB(
    horizontal,
    top,
    horizontal,
    bottom + MediaQuery.paddingOf(context).bottom,
  );
}

/// Centres [child] and caps its width so pages do not stretch edge to edge on
/// wide (web) screens: 480 for forms, 1100 for dashboards and tables.
class PorcelainCentered extends StatelessWidget {
  const PorcelainCentered({
    super.key,
    required this.child,
    this.maxWidth = 480,
  });

  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: child,
      ),
    );
  }
}

/// The one solid black pill on a screen: 58px tall, with the ink shadow while
/// it is enabled. Shows a small spinner instead of [label] while [loading].
class PorcelainPrimaryButton extends StatelessWidget {
  const PorcelainPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.loading = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !loading;
    final icon = this.icon;
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(29),
        boxShadow: enabled ? AppTheme.shadowInk : null,
      ),
      child: FilledButton(
        onPressed: loading ? null : onPressed,
        style: FilledButton.styleFrom(
          backgroundColor: AppTheme.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: AppTheme.lightSurfaceDim,
          disabledForegroundColor: AppTheme.lightTextSecondary,
          minimumSize: const Size.fromHeight(58),
          shape: const StadiumBorder(),
          textStyle: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.1,
          ),
        ),
        child: loading
            ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: AppTheme.primary,
                ),
              )
            : Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (icon != null) ...[
                    Icon(icon, size: 20),
                    const SizedBox(width: 10),
                  ],
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

/// Small bold label that sits above a form field.
class PorcelainFieldLabel extends StatelessWidget {
  const PorcelainFieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 8),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w800,
          color: AppTheme.primary,
        ),
      ),
    );
  }
}

/// 40px rounded grey tile holding a plain ink icon.
class PorcelainIconTile extends StatelessWidget {
  const PorcelainIconTile({super.key, required this.icon, this.size = 40});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(size * 0.35),
      ),
      child: Icon(icon, size: size * 0.5, color: AppTheme.primary),
    );
  }
}

/// One row of a menu card: grey icon tile, bold label, optional grey second
/// line, and a chevron. Meant to sit inside a [PorcelainMenuCard].
class PorcelainMenuRow extends StatelessWidget {
  const PorcelainMenuRow({
    super.key,
    required this.icon,
    required this.title,
    required this.onTap,
    this.subtitle,
    this.showChevron = true,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback? onTap;
  final bool showChevron;

  @override
  Widget build(BuildContext context) {
    final subtitle = this.subtitle;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(20),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 60),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              PorcelainIconTile(icon: icon),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: AppTheme.primary,
                      ),
                    ),
                    if (subtitle != null && subtitle.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        subtitle,
                        maxLines: 2,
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
              if (showChevron) ...[
                const SizedBox(width: 8),
                const Icon(Icons.chevron_right_rounded,
                    size: 20, color: AppTheme.lightTextTertiary),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// A white card holding a column of [PorcelainMenuRow]s. Rows may be wrapped
/// in permission guards; hidden rows simply take no space.
class PorcelainMenuCard extends StatelessWidget {
  const PorcelainMenuCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      radius: 26,
      padding: const EdgeInsets.all(6),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      ),
    );
  }
}

/// Header for a pushed page: a round white back button (when there is
/// somewhere to go back to) above a large bold title, with an optional grey
/// line under it.
class PorcelainSubpageHeader extends StatelessWidget {
  const PorcelainSubpageHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.actions = const [],
  });

  final String title;
  final String? subtitle;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    final subtitle = this.subtitle;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (canPop || actions.isNotEmpty) ...[
          Row(
            children: [
              if (canPop)
                PorcelainIconButton(
                  icon: Icons.arrow_back_rounded,
                  tooltip: 'Back',
                  onPressed: () => Navigator.of(context).maybePop(),
                ),
              const Spacer(),
              for (final action in actions) ...[
                const SizedBox(width: 8),
                action,
              ],
            ],
          ),
          const SizedBox(height: 20),
        ],
        Text(
          title,
          style: const TextStyle(
            fontSize: 32,
            height: 1.1,
            fontWeight: FontWeight.w800,
            letterSpacing: -1.2,
            color: AppTheme.primary,
          ),
        ),
        if (subtitle != null && subtitle.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            subtitle,
            style: const TextStyle(
              fontSize: 14,
              height: 1.45,
              fontWeight: FontWeight.w500,
              color: AppTheme.lightTextSecondary,
            ),
          ),
        ],
      ],
    );
  }
}
