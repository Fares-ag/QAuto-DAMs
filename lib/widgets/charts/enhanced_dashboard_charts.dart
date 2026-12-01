import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:fl_chart/fl_chart.dart';

import '../../models/firestore_models.dart';
import '../../theme/app_theme.dart';
import '../porcelain_dashboard.dart';

/// Enhanced dashboard charts with more analytics
/// Optimized with RepaintBoundary to reduce GC pressure
class EnhancedDashboardCharts extends StatelessWidget {
  const EnhancedDashboardCharts({
    super.key,
    required this.items,
    required this.departments,
    this.categories = const [],
    this.history,
  });

  final List<InventoryItem> items;
  final List<Department> departments;
  final List<Category> categories;
  final List<HistoryEntry>? history;

  @override
  Widget build(BuildContext context) {
    final activity = history;
    final clippedHistory = activity != null && activity.length > 120
        ? activity.sublist(0, 120)
        : activity;

    final charts = <Widget>[
      _StatusChart(items: items),
      _DepartmentChart(items: items, departments: departments),
      _CategoryChart(items: items, categories: categories),
      if (clippedHistory != null && clippedHistory.isNotEmpty)
        _ActivityTrendChart(history: clippedHistory),
    ];

    return RepaintBoundary(
      child: LayoutBuilder(
        builder: (context, constraints) {
          // Two charts side by side on a wide screen, stacked otherwise.
          if (constraints.maxWidth < 860) {
            return Column(
              children: [
                for (var i = 0; i < charts.length; i++) ...[
                  if (i > 0) const SizedBox(height: 16),
                  charts[i],
                ],
              ],
            );
          }
          return Column(
            children: [
              for (var i = 0; i < charts.length; i += 2) ...[
                if (i > 0) const SizedBox(height: 16),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: charts[i]),
                    const SizedBox(width: 16),
                    Expanded(
                      child: i + 1 < charts.length
                          ? charts[i + 1]
                          : const SizedBox.shrink(),
                    ),
                  ],
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}

class _StatusChart extends StatefulWidget {
  const _StatusChart({required this.items});

  final List<InventoryItem> items;

  @override
  State<_StatusChart> createState() => _StatusChartState();
}

class _StatusChartState extends State<_StatusChart> {
  int? _touchedIndex;

  Map<String, int> _getStatusCounts() {
    final counts = <String, int>{};
    for (final item in widget.items) {
      final status = item.status ?? 'unknown';
      counts[status] = (counts[status] ?? 0) + 1;
    }
    return counts;
  }

  static String _formatStatusLabel(String raw) {
    if (raw.isEmpty) return 'Unknown';
    return raw.split(RegExp(r'[_\s]+')).map((w) {
      if (w.isEmpty) return w;
      return w[0].toUpperCase() + w.substring(1).toLowerCase();
    }).join(' ');
  }

  @override
  Widget build(BuildContext context) {
    final statusCounts = _getStatusCounts();
    if (statusCounts.isEmpty) {
      return const SizedBox.shrink();
    }

    const colors = PorcelainChart.series;
    final totalItems = widget.items.length;
    final cs = Theme.of(context).colorScheme;
    final theme = Theme.of(context);

    final entries = statusCounts.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));

    final touchedIndex =
        (_touchedIndex != null && _touchedIndex! < entries.length)
            ? _touchedIndex
            : null;

    final sections = <PieChartSectionData>[];
    for (int i = 0; i < entries.length; i++) {
      final statusEntry = entries[i];
      sections.add(
        PieChartSectionData(
          value: statusEntry.value.toDouble(),
          showTitle: false,
          title: '',
          color: colors[i % colors.length],
          radius: touchedIndex == i ? 60 : 56,
        ),
      );
    }

    return RepaintBoundary(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Items by Status',
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 12),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 8),
                child: SizedBox(
                  height: 196,
                  width: double.infinity,
                  child: Stack(
                    alignment: Alignment.center,
                    children: [
                      PieChart(
                        PieChartData(
                          sections: sections,
                          sectionsSpace: 2,
                          centerSpaceRadius: 46,
                          pieTouchData: PieTouchData(
                            touchCallback: (event, response) {
                              if (event is! FlTapUpEvent) return;
                              final idx =
                                  response?.touchedSection?.touchedSectionIndex;
                              setState(() {
                                _touchedIndex =
                                    (idx != null && idx >= 0) ? idx : null;
                              });
                            },
                          ),
                        ),
                      ),
                      Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '$totalItems',
                            style: theme.textTheme.headlineSmall?.copyWith(
                              fontWeight: FontWeight.w800,
                              height: 1.05,
                            ),
                          ),
                          Text(
                            'items',
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: cs.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                      if (touchedIndex != null)
                        _PieTooltip(
                          label: _formatStatusLabel(entries[touchedIndex].key),
                          count: entries[touchedIndex].value,
                        ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Breakdown',
                style: theme.textTheme.labelSmall?.copyWith(
                  color: cs.onSurfaceVariant,
                  fontWeight: FontWeight.w600,
                  letterSpacing: 0.3,
                ),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 12,
                runSpacing: 10,
                children: [
                  for (int i = 0; i < entries.length; i++)
                    _StatusLegendRow(
                      color: colors[i % colors.length],
                      label: _formatStatusLabel(entries[i].key),
                      count: entries[i].value,
                      percentage: entries[i].value / totalItems * 100,
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Floating value bubble for the pie chart, shown when a slice is tapped.
/// fl_chart has no built-in tooltip for [PieChart] the way it does for bar/line
/// charts, so this recreates the same dark-bubble/white-text look manually.
/// Anchored to the top of the chart's [Stack] (rather than tracking the exact
/// tap angle) so it always stays within the chart's bounds.
class _PieTooltip extends StatelessWidget {
  const _PieTooltip({required this.label, required this.count});

  final String label;
  final int count;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: PorcelainChart.tooltip,
          borderRadius: BorderRadius.circular(10),
        ),
        child: Text(
          '$label\n$count',
          textAlign: TextAlign.center,
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w600,
            fontSize: 12,
          ),
        ),
      ),
    );
  }
}

class _StatusLegendRow extends StatelessWidget {
  const _StatusLegendRow({
    required this.color,
    required this.label,
    required this.count,
    required this.percentage,
  });

  final Color color;
  final String label;
  final int count;
  final double percentage;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 360),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 11,
            height: 11,
            decoration: BoxDecoration(
              color: color,
              shape: BoxShape.circle,
              // The palest greys need an edge to show on a white card.
              border: Border.all(color: AppTheme.lightBorderStrong),
            ),
          ),
          const SizedBox(width: 8),
          Flexible(
            child: Text(
              '$label  ·  $count (${percentage.toStringAsFixed(1)}%)',
              style: t.textTheme.bodySmall?.copyWith(height: 1.25),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}

class _DepartmentChart extends StatelessWidget {
  const _DepartmentChart({
    required this.items,
    required this.departments,
  });

  final List<InventoryItem> items;
  final List<Department> departments;

  // Memoize department map creation for better performance
  Map<String, int> _getDepartmentCounts() {
    final counts = <String, int>{};
    // Create lookup map once for O(1) access instead of O(n) firstWhere
    final deptMap = {for (var d in departments) d.id: d.name};
    // Single pass through items
    for (final item in items) {
      final deptId = item.departmentId;
      if (deptId.isNotEmpty) {
        final deptName = deptMap[deptId] ?? deptId;
        counts[deptName] = (counts[deptName] ?? 0) + 1;
      }
    }
    return counts;
  }

  @override
  Widget build(BuildContext context) {
    final deptCounts = _getDepartmentCounts();
    if (deptCounts.isEmpty) {
      return const SizedBox.shrink();
    }

    // Pre-compute sorted entries to reduce allocations
    final sortedEntries = deptCounts.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));

    final maxCount = sortedEntries.first.value;
    final chartMaxY = math.max(4.0, (maxCount * 1.08).ceilToDouble());
    final tickInterval =
        chartMaxY <= 5 ? 1.0 : math.max(1.0, (chartMaxY / 4).roundToDouble());

    // Pre-compute bar groups to reduce allocations
    final barGroups = <BarChartGroupData>[];
    for (int i = 0; i < sortedEntries.length; i++) {
      final deptEntry = sortedEntries[i];
      barGroups.add(
        BarChartGroupData(
          x: i,
          barRods: [
            BarChartRodData(
              toY: deptEntry.value.toDouble(),
              color: Theme.of(context).colorScheme.primary,
              width: 18,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(6),
              ),
            ),
          ],
        ),
      );
    }

    return RepaintBoundary(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Items by Department',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              if (sortedEntries.length > 6)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'Swipe sideways to see all departments',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: Theme.of(context).colorScheme.onSurfaceVariant,
                        ),
                  ),
                ),
              const SizedBox(height: 12),
              SizedBox(
                height: 248,
                child: LayoutBuilder(
                  builder: (context, constraints) {
                    final minChartWidth = math.max(
                      constraints.maxWidth,
                      sortedEntries.length * 52.0,
                    );
                    // Swallow this scroll view's own notifications so they
                    // don't bubble up into the ancestor vertical ListView —
                    // without this, dragging over the chart while the outer
                    // list is scrolling can hand control to this horizontal
                    // scrollable mid-gesture and snap the vertical scroll
                    // position back to the top once it releases control.
                    return NotificationListener<ScrollNotification>(
                      onNotification: (notification) => true,
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        primary: false,
                        child: SizedBox(
                          width: minChartWidth,
                          height: 248,
                          child: BarChart(
                            BarChartData(
                              minY: 0,
                              maxY: chartMaxY,
                              alignment: BarChartAlignment.spaceAround,
                              groupsSpace: 8,
                              barTouchData: BarTouchData(
                                enabled: true,
                                touchTooltipData: BarTouchTooltipData(
                                  tooltipBgColor: PorcelainChart.tooltip,
                                  fitInsideVertically: true,
                                  fitInsideHorizontally: true,
                                  getTooltipItem:
                                      (group, groupIndex, rod, rodIndex) {
                                    if (groupIndex < 0 ||
                                        groupIndex >= sortedEntries.length) {
                                      return null;
                                    }
                                    final e = sortedEntries[groupIndex];
                                    return BarTooltipItem(
                                      '${e.key}\n${e.value}',
                                      const TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    );
                                  },
                                ),
                              ),
                              titlesData: FlTitlesData(
                                show: true,
                                bottomTitles: AxisTitles(
                                  sideTitles: SideTitles(
                                    showTitles: true,
                                    reservedSize: 52,
                                    getTitlesWidget: (value, meta) {
                                      final index = value.toInt();
                                      if (index < 0 ||
                                          index >= sortedEntries.length) {
                                        return const SizedBox.shrink();
                                      }
                                      final label = sortedEntries[index].key;
                                      final cs = Theme.of(context).colorScheme;
                                      return Padding(
                                        padding: const EdgeInsets.only(top: 6),
                                        child: SizedBox(
                                          width: 48,
                                          child: Text(
                                            label,
                                            style: TextStyle(
                                              fontSize: 10,
                                              height: 1.15,
                                              color: cs.onSurfaceVariant,
                                            ),
                                            textAlign: TextAlign.center,
                                            maxLines: 2,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ),
                                      );
                                    },
                                  ),
                                ),
                                leftTitles: AxisTitles(
                                  sideTitles: SideTitles(
                                    showTitles: true,
                                    reservedSize: 34,
                                    interval: tickInterval,
                                    getTitlesWidget: (value, meta) {
                                      final v = value.round();
                                      if ((value - v).abs() > 0.001) {
                                        return const SizedBox.shrink();
                                      }
                                      if (v < 0 || v > chartMaxY + 0.01) {
                                        return const SizedBox.shrink();
                                      }
                                      final cs = Theme.of(context).colorScheme;
                                      return Padding(
                                        padding:
                                            const EdgeInsets.only(right: 6),
                                        child: Text(
                                          '$v',
                                          style: TextStyle(
                                            fontSize: 10,
                                            color: cs.onSurfaceVariant,
                                          ),
                                          textAlign: TextAlign.right,
                                        ),
                                      );
                                    },
                                  ),
                                ),
                                topTitles: const AxisTitles(
                                  sideTitles: SideTitles(showTitles: false),
                                ),
                                rightTitles: const AxisTitles(
                                  sideTitles: SideTitles(showTitles: false),
                                ),
                              ),
                              gridData: FlGridData(
                                show: true,
                                drawVerticalLine: false,
                                horizontalInterval: tickInterval,
                                getDrawingHorizontalLine: (value) {
                                  return const FlLine(
                                    color: PorcelainChart.grid,
                                    strokeWidth: 1,
                                  );
                                },
                              ),
                              borderData: FlBorderData(
                                show: true,
                                border: const Border(
                                  bottom: BorderSide(
                                    color: AppTheme.lightBorderStrong,
                                  ),
                                  left: BorderSide(
                                    color: AppTheme.lightBorderStrong,
                                  ),
                                ),
                              ),
                              barGroups: barGroups,
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _CategoryChart extends StatelessWidget {
  const _CategoryChart({
    required this.items,
    required this.categories,
  });

  final List<InventoryItem> items;
  final List<Category> categories;

  Map<String, int> _getCategoryCounts() {
    final catMap = {for (var c in categories) c.id: c.name};
    final counts = <String, int>{};
    for (final item in items) {
      final id = item.categoryId;
      final label = id.isEmpty ? 'Uncategorized' : (catMap[id] ?? id);
      counts[label] = (counts[label] ?? 0) + 1;
    }
    return counts;
  }

  @override
  Widget build(BuildContext context) {
    final categoryCounts = _getCategoryCounts();
    if (categoryCounts.isEmpty) {
      return const SizedBox.shrink();
    }

    final allEntries = categoryCounts.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    final sortedEntries =
        allEntries.length > 5 ? allEntries.sublist(0, 5) : allEntries;

    final maxVal = sortedEntries.first.value;
    final chartMaxY = math.max(4.0, (maxVal * 1.08).ceilToDouble());
    final tickInterval =
        chartMaxY <= 5 ? 1.0 : math.max(1.0, (chartMaxY / 4).roundToDouble());

    // Pre-compute bar groups to reduce allocations
    final barGroups = <BarChartGroupData>[];
    for (int i = 0; i < sortedEntries.length; i++) {
      final catEntry = sortedEntries[i];
      barGroups.add(
        BarChartGroupData(
          x: i,
          barRods: [
            BarChartRodData(
              toY: catEntry.value.toDouble(),
              color: Theme.of(context).colorScheme.secondary,
              width: 20,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(6),
              ),
            ),
          ],
        ),
      );
    }

    return RepaintBoundary(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Top Categories',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 16),
              SizedBox(
                height: 200,
                child: BarChart(
                  BarChartData(
                    minY: 0,
                    maxY: chartMaxY,
                    alignment: BarChartAlignment.spaceAround,
                    barTouchData: BarTouchData(
                      enabled: true,
                      touchTooltipData: BarTouchTooltipData(
                        tooltipBgColor: PorcelainChart.tooltip,
                        fitInsideVertically: true,
                        fitInsideHorizontally: true,
                        getTooltipItem: (group, groupIndex, rod, rodIndex) {
                          if (groupIndex < 0 ||
                              groupIndex >= sortedEntries.length) {
                            return null;
                          }
                          final e = sortedEntries[groupIndex];
                          return BarTooltipItem(
                            '${e.key}\n${e.value}',
                            const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w600,
                            ),
                          );
                        },
                      ),
                    ),
                    titlesData: FlTitlesData(
                      show: true,
                      bottomTitles: AxisTitles(
                        sideTitles: SideTitles(
                          showTitles: true,
                          reservedSize: 44,
                          getTitlesWidget: (value, meta) {
                            final index = value.toInt();
                            if (index >= 0 && index < sortedEntries.length) {
                              final key = sortedEntries[index].key;
                              return Padding(
                                padding: const EdgeInsets.only(top: 8),
                                child: Text(
                                  key.length > 14
                                      ? '${key.substring(0, 14)}…'
                                      : key,
                                  style: const TextStyle(fontSize: 10),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.center,
                                ),
                              );
                            }
                            return const SizedBox.shrink();
                          },
                        ),
                      ),
                      leftTitles: AxisTitles(
                        sideTitles: SideTitles(
                          showTitles: true,
                          reservedSize: 34,
                          interval: tickInterval,
                          getTitlesWidget: (value, meta) {
                            final v = value.round();
                            if ((value - v).abs() > 0.001) {
                              return const SizedBox.shrink();
                            }
                            if (v < 0 || v > chartMaxY + 0.01) {
                              return const SizedBox.shrink();
                            }
                            return Padding(
                              padding: const EdgeInsets.only(right: 6),
                              child: Text(
                                '$v',
                                style: TextStyle(
                                  fontSize: 10,
                                  color: Theme.of(context)
                                      .colorScheme
                                      .onSurfaceVariant,
                                ),
                                textAlign: TextAlign.right,
                              ),
                            );
                          },
                        ),
                      ),
                      topTitles: const AxisTitles(
                        sideTitles: SideTitles(showTitles: false),
                      ),
                      rightTitles: const AxisTitles(
                        sideTitles: SideTitles(showTitles: false),
                      ),
                    ),
                    gridData: FlGridData(
                      show: true,
                      drawVerticalLine: false,
                      horizontalInterval: tickInterval,
                      getDrawingHorizontalLine: (value) => const FlLine(
                        color: PorcelainChart.grid,
                        strokeWidth: 1,
                      ),
                    ),
                    borderData: FlBorderData(show: false),
                    barGroups: barGroups,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ActivityTrendChart extends StatelessWidget {
  const _ActivityTrendChart({required this.history});

  final List<HistoryEntry> history;

  static String _dayKey(DateTime date) =>
      '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';

  Map<String, int> _getDailyActivity() {
    final counts = <String, int>{};
    for (final entry in history) {
      if (entry.timestamp != null) {
        final dateKey = _dayKey(entry.timestamp!.toLocal());
        counts[dateKey] = (counts[dateKey] ?? 0) + 1;
      }
    }
    return counts;
  }

  @override
  Widget build(BuildContext context) {
    final dailyActivity = _getDailyActivity();
    if (dailyActivity.isEmpty) {
      return const SizedBox.shrink();
    }

    // The 7 calendar days ending today (local time), oldest first. Days with
    // no activity plot as zero, instead of the chart showing every day that
    // ever had activity.
    final today = DateTime.now();
    final sortedDates = <String>[
      for (int offset = 6; offset >= 0; offset--)
        _dayKey(DateTime(today.year, today.month, today.day - offset)),
    ];
    // Pre-compute values and spots to reduce allocations
    final values = <double>[];
    final spots = <FlSpot>[];
    for (int i = 0; i < sortedDates.length; i++) {
      final value = (dailyActivity[sortedDates[i]] ?? 0).toDouble();
      values.add(value);
      spots.add(FlSpot(i.toDouble(), value));
    }

    final maxVal = values.reduce(math.max);
    final chartMaxY = math.max(4.0, (maxVal * 1.2).ceilToDouble());
    final tickInterval =
        chartMaxY <= 5 ? 1.0 : math.max(1.0, (chartMaxY / 4).roundToDouble());

    const lineColor = PorcelainChart.ink;

    return RepaintBoundary(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Activity Trend (Last 7 Days)',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 16),
              SizedBox(
                height: 200,
                child: LineChart(
                  LineChartData(
                    minY: 0,
                    maxY: chartMaxY,
                    gridData: FlGridData(
                      show: true,
                      drawVerticalLine: false,
                      horizontalInterval: tickInterval,
                      getDrawingHorizontalLine: (value) => const FlLine(
                        color: PorcelainChart.grid,
                        strokeWidth: 1,
                      ),
                    ),
                    titlesData: FlTitlesData(
                      show: true,
                      bottomTitles: AxisTitles(
                        sideTitles: SideTitles(
                          showTitles: true,
                          reservedSize: 28,
                          getTitlesWidget: (value, meta) {
                            final index = value.toInt();
                            if (index >= 0 && index < sortedDates.length) {
                              final date = sortedDates[index];
                              return Padding(
                                padding: const EdgeInsets.only(top: 8),
                                child: Text(
                                  date.substring(5), // Show MM-DD
                                  style: TextStyle(
                                    fontSize: 10,
                                    color: Theme.of(context)
                                        .colorScheme
                                        .onSurfaceVariant,
                                  ),
                                ),
                              );
                            }
                            return const SizedBox.shrink();
                          },
                        ),
                      ),
                      leftTitles: AxisTitles(
                        sideTitles: SideTitles(
                          showTitles: true,
                          reservedSize: 32,
                          interval: tickInterval,
                          getTitlesWidget: (value, meta) {
                            final v = value.round();
                            if ((value - v).abs() > 0.001) {
                              return const SizedBox.shrink();
                            }
                            if (v < 0 || v > chartMaxY + 0.01) {
                              return const SizedBox.shrink();
                            }
                            return Text(
                              '$v',
                              style: TextStyle(
                                fontSize: 10,
                                color: Theme.of(context)
                                    .colorScheme
                                    .onSurfaceVariant,
                              ),
                            );
                          },
                        ),
                      ),
                      topTitles: const AxisTitles(
                        sideTitles: SideTitles(showTitles: false),
                      ),
                      rightTitles: const AxisTitles(
                        sideTitles: SideTitles(showTitles: false),
                      ),
                    ),
                    borderData: FlBorderData(show: false),
                    lineTouchData: LineTouchData(
                      touchTooltipData: LineTouchTooltipData(
                        tooltipBgColor: PorcelainChart.tooltip,
                        getTooltipItems: (touchedSpots) => touchedSpots
                            .map(
                              (spot) => LineTooltipItem(
                                spot.y.toStringAsFixed(0),
                                const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            )
                            .toList(),
                      ),
                    ),
                    lineBarsData: [
                      LineChartBarData(
                        spots: spots,
                        isCurved: true,
                        color: lineColor,
                        barWidth: 2.5,
                        dotData: FlDotData(
                          show: true,
                          getDotPainter: (spot, percent, bar, index) =>
                              FlDotCirclePainter(
                            radius: 3,
                            color: lineColor,
                            strokeWidth: 2,
                            strokeColor: Theme.of(context).colorScheme.surface,
                          ),
                        ),
                        belowBarData: BarAreaData(
                          show: true,
                          color: lineColor.withValues(alpha: 0.05),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
