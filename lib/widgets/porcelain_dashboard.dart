import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'porcelain.dart';

/// Porcelain pieces for the desktop-first dashboards (admin, finance,
/// analytics): a centred page frame, responsive grids, plain stat cards, menu
/// tiles and the monochrome chart palette.

/// Widest the dashboard content grows on a large screen.
const double porcelainMaxContentWidth = 1180;

/// Side padding for a dashboard page at the given screen width.
double porcelainPagePadding(double width) {
  if (width >= 900) return 32;
  if (width >= 600) return 24;
  return 20;
}

/// Centres [child] and caps it at [porcelainMaxContentWidth].
class PorcelainPageFrame extends StatelessWidget {
  const PorcelainPageFrame({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: porcelainMaxContentWidth),
        child: child,
      ),
    );
  }
}

/// Lays [children] out in equal-width columns; the column count comes from
/// the available width. Cards in the same row share a height.
class PorcelainGrid extends StatelessWidget {
  const PorcelainGrid({
    super.key,
    required this.children,
    required this.columns,
    this.spacing = 12,
  });

  final List<Widget> children;

  /// Number of columns for an available width.
  final int Function(double width) columns;
  final double spacing;

  /// Stat cards: four across on wide screens, two otherwise, one when the
  /// space is too narrow for two readable cards.
  static int statColumns(double width) {
    if (width >= 860) return 4;
    if (width >= 300) return 2;
    return 1;
  }

  /// Menu tiles: three across on wide screens, two on tablets, one on phones.
  static int tileColumns(double width) {
    if (width >= 860) return 3;
    if (width >= 540) return 2;
    return 1;
  }

  /// Chart cards: two across on wide screens, one otherwise.
  static int chartColumns(double width) => width >= 860 ? 2 : 1;

  @override
  Widget build(BuildContext context) {
    if (children.isEmpty) return const SizedBox.shrink();
    return LayoutBuilder(
      builder: (context, constraints) {
        final count = columns(constraints.maxWidth).clamp(1, children.length);
        final rows = <Widget>[];
        for (var start = 0; start < children.length; start += count) {
          final cells = <Widget>[];
          for (var i = 0; i < count; i++) {
            if (i > 0) cells.add(SizedBox(width: spacing));
            final index = start + i;
            cells.add(Expanded(
              child: index < children.length
                  ? children[index]
                  : const SizedBox.shrink(),
            ));
          }
          if (rows.isNotEmpty) rows.add(SizedBox(height: spacing));
          rows.add(IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: cells,
            ),
          ));
        }
        return Column(mainAxisSize: MainAxisSize.min, children: rows);
      },
    );
  }
}

/// A plain white card with one big number and a label. No icon, no colour.
class PorcelainStatCard extends StatelessWidget {
  const PorcelainStatCard({
    super.key,
    required this.value,
    required this.label,
    this.caption,
    this.onTap,
  });

  final String value;
  final String label;

  /// Optional grey line under the label.
  final String? caption;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      radius: 22,
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 16),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              maxLines: 1,
              style: const TextStyle(
                fontSize: 30,
                height: 1.1,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.9,
                color: AppTheme.primary,
                fontFeatures: [FontFeature.tabularFigures()],
              ),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            label,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 13,
              height: 1.3,
              fontWeight: FontWeight.w600,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          if (caption != null) ...[
            const SizedBox(height: 2),
            Text(
              caption!,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 12,
                height: 1.3,
                fontWeight: FontWeight.w500,
                color: AppTheme.lightTextTertiary,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// A white card that opens a section: grey icon tile, bold label and a
/// one-line description.
class PorcelainMenuTile extends StatelessWidget {
  const PorcelainMenuTile({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.description,
    this.trailing,
  });

  final IconData icon;
  final String label;
  final String? description;
  final VoidCallback onTap;

  /// Replaces the chevron (for example a count).
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      radius: 22,
      padding: const EdgeInsets.all(16),
      onTap: onTap,
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: AppTheme.lightSurfaceVariant,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(icon, size: 20, color: AppTheme.primary),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    height: 1.25,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                    color: AppTheme.primary,
                  ),
                ),
                if (description != null && description!.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    description!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      height: 1.3,
                      fontWeight: FontWeight.w500,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          trailing ??
              const Icon(Icons.chevron_right_rounded,
                  size: 20, color: AppTheme.lightTextTertiary),
        ],
      ),
    );
  }
}

/// Bold section title with an optional quiet action, sized for dashboards.
class PorcelainDashboardSection extends StatelessWidget {
  const PorcelainDashboardSection({
    super.key,
    required this.title,
    this.subtitle,
    this.action,
  });

  final String title;
  final String? subtitle;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 18,
                  height: 1.3,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.3,
                  color: AppTheme.primary,
                ),
              ),
              if (subtitle != null)
                Text(
                  subtitle!,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    height: 1.35,
                    fontWeight: FontWeight.w500,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
            ],
          ),
        ),
        if (action != null) ...[const SizedBox(width: 8), action!],
      ],
    );
  }
}

/// Monochrome chart tokens. Series are told apart by lightness, so charts
/// with several series also need labels or a legend.
class PorcelainChart {
  const PorcelainChart._();

  static const Color ink = Color(0xFF0A0A0A);
  static const Color grid = Color(0xFFEEEEF0);
  static const Color tooltip = Color(0xFF0A0A0A);
  static const Color axisLabel = Color(0xFF62626A);

  /// Ordered so that neighbours differ clearly in lightness.
  static const List<Color> series = [
    Color(0xFF0A0A0A),
    Color(0xFFA1A1AA),
    Color(0xFF62626A),
    Color(0xFFD4D4D8),
    Color(0xFF3F3F46),
    Color(0xFFBDBDC4),
    Color(0xFF8A8A92),
    Color(0xFFE4E4E7),
  ];

  static Color seriesAt(int index) => series[index % series.length];

  /// White on the dark greys, ink on the light ones.
  static Color onSeries(Color color) =>
      color.computeLuminance() > 0.45 ? ink : Colors.white;

  static const TextStyle axisStyle = TextStyle(
    fontSize: 11,
    fontWeight: FontWeight.w600,
    color: axisLabel,
  );

  static const TextStyle tooltipStyle = TextStyle(
    color: Colors.white,
    fontSize: 12,
    fontWeight: FontWeight.w700,
  );
}
