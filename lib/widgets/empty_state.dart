import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import '../utils/app_spacing.dart';

/// Canonical empty state widget. Use this everywhere instead of
/// ad-hoc Column(icon + Text) patterns so the UX is consistent.
///
/// Porcelain look: a plain ink icon on a pale grey disc, a bold title and a
/// grey line. It is deliberately monochrome, so [iconColor] no longer tints
/// the icon; the parameter is kept so existing callers keep compiling.
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.action,
    this.iconColor,
    this.compact = false,
  });

  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  /// Kept for API compatibility. Ignored: empty states are monochrome.
  final Color? iconColor;

  /// Use compact=true for smaller contexts (e.g., inside a card).
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final discSize = compact ? 52.0 : 76.0;
    final iconSize = compact ? 24.0 : 32.0;
    final padding = compact ? AppSpacing.xl : AppSpacing.xl4;

    return Center(
      // Scrolls instead of overflowing when it is given a short box (a small
      // card, half a screen, a phone in landscape).
      child: SingleChildScrollView(
        // Never claim the page's primary scroll controller: empty states
        // often sit inside a scrolling list.
        primary: false,
        padding: EdgeInsets.all(padding),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: discSize,
                height: discSize,
                decoration: const BoxDecoration(
                  color: AppTheme.lightSurfaceVariant,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: iconSize, color: AppTheme.primary),
              ),
              SizedBox(height: compact ? AppSpacing.md : AppSpacing.xl),
              Text(
                title,
                style: (compact
                        ? theme.textTheme.titleMedium
                        : theme.textTheme.titleLarge)
                    ?.copyWith(fontWeight: FontWeight.w800),
                textAlign: TextAlign.center,
              ),
              if (message != null) ...[
                SizedBox(height: compact ? AppSpacing.xs : AppSpacing.sm),
                Text(
                  message!,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: AppTheme.lightTextSecondary,
                    height: 1.45,
                  ),
                  textAlign: TextAlign.center,
                ),
              ],
              if (action != null) ...[
                SizedBox(height: compact ? AppSpacing.lg : AppSpacing.xl2),
                action!,
              ],
            ],
          ),
        ),
      ),
    );
  }
}
