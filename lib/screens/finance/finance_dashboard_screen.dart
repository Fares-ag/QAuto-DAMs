import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_dashboard.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';
import '../../widgets/error_retry_widget.dart';
import '../../widgets/network_error_widget.dart';
import '../../utils/network_utils.dart';
import '../../utils/operator_layout.dart';
import '../items/items_screen.dart';
import '../items/all_items_screen.dart';
import '../profile/profile_screen.dart';

/// Dedicated Finance Portal Dashboard
/// Shows financial metrics, asset values, and finance-specific insights
class FinanceDashboardScreen extends StatefulWidget {
  const FinanceDashboardScreen({super.key});

  @override
  State<FinanceDashboardScreen> createState() => _FinanceDashboardScreenState();
}

class _FinanceDashboardScreenState extends State<FinanceDashboardScreen> {
  Future<_FinanceData>? _dashboardFuture;

  @override
  void initState() {
    super.initState();
    // Defer data loading to next frame to show UI immediately
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        setState(() {
          _dashboardFuture = _loadFinanceData();
        });
      }
    });
  }

  Future<_FinanceData> _loadFinanceData() async {
    final catalog = context.read<CatalogService>();

    // Load items for financial analysis
    final items = await catalog.listAllItems(pageSize: 1000);

    // Calculate financial metrics
    double totalPurchaseValue = 0;
    double totalCurrentValue = 0;
    // Depreciation basis: only assets that have BOTH a purchase price and a
    // current value, and are not written off. Mixing totals from different
    // sets of assets makes the figure meaningless.
    double depreciablePurchaseValue = 0;
    double depreciableCurrentValue = 0;
    int depreciableItems = 0;
    int itemsWithCosts = 0;
    int itemsWithoutAssetNumber = 0;
    int itemsNeedingSAPCodes = 0;
    final departmentValues = <String, double>{};
    final categoryValues = <String, double>{};

    for (final item in items) {
      // Purchase value
      if (item.purchasePrice != null) {
        totalPurchaseValue += item.purchasePrice!;
        itemsWithCosts++;
      }

      // Current value (from customFields or direct field)
      final currentVal =
          (item.customFields?['currentValue'] as num?)?.toDouble();
      if (currentVal != null && currentVal > 0) {
        totalCurrentValue += currentVal;
      }

      final price = item.purchasePrice;
      if (price != null &&
          price > 0 &&
          currentVal != null &&
          currentVal > 0 &&
          item.isWrittenOff != true) {
        depreciablePurchaseValue += price;
        depreciableCurrentValue += currentVal;
        depreciableItems++;
      }

      // Asset number check
      if (item.assetNumber == null || item.assetNumber!.isEmpty) {
        itemsWithoutAssetNumber++;
      }

      // SAP codes check
      if (item.coCd == null ||
          item.coCd!.isEmpty ||
          item.sapClass == null ||
          item.sapClass!.isEmpty ||
          item.apcAccount == null ||
          item.apcAccount!.isEmpty) {
        itemsNeedingSAPCodes++;
      }

      // Department values
      if (item.purchasePrice != null && item.departmentId.isNotEmpty) {
        departmentValues.update(
          item.departmentId,
          (value) => value + item.purchasePrice!,
          ifAbsent: () => item.purchasePrice!,
        );
      }

      // Category values
      if (item.purchasePrice != null && item.categoryId.isNotEmpty) {
        categoryValues.update(
          item.categoryId,
          (value) => value + item.purchasePrice!,
          ifAbsent: () => item.purchasePrice!,
        );
      }
    }

    // Clamp at zero: assets revalued above cost are not negative depreciation.
    final depreciation = math.max(
        0.0, depreciablePurchaseValue - depreciableCurrentValue);
    final depreciationPercent = depreciablePurchaseValue > 0
        ? (depreciation / depreciablePurchaseValue * 100)
        : 0.0;

    return _FinanceData(
      totalItems: items.length,
      totalPurchaseValue: totalPurchaseValue,
      totalCurrentValue: totalCurrentValue,
      depreciation: depreciation,
      depreciationPercent: depreciationPercent,
      depreciableItems: depreciableItems,
      itemsWithCosts: itemsWithCosts,
      itemsWithoutAssetNumber: itemsWithoutAssetNumber,
      itemsNeedingSAPCodes: itemsNeedingSAPCodes,
      departmentValues: departmentValues,
      categoryValues: categoryValues,
      items: items,
    );
  }

  void _reload() {
    setState(() {
      _dashboardFuture = _loadFinanceData();
    });
  }

  /// Page scaffold shared by the loading, error and loaded states so the
  /// header never jumps.
  Widget _page(BuildContext context, {String? eyebrow, required List<Widget> children}) {
    final side = porcelainPagePadding(MediaQuery.sizeOf(context).width);
    return PorcelainPageFrame(
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(
          side,
          20,
          side,
          16 + rootShellTabScrollBottomInset(context, compact: true),
        ),
        children: [
          PorcelainPageHeader(
            eyebrow: eyebrow ?? 'Finance portal',
            title: 'Finance',
            actions: [
              PorcelainIconButton(
                icon: Icons.refresh_rounded,
                tooltip: 'Refresh',
                onPressed: _reload,
              ),
              PorcelainIconButton(
                icon: Icons.person_outline_rounded,
                tooltip: 'Profile',
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const ProfileScreen()),
                  );
                },
              ),
            ],
          ),
          const SizedBox(height: 28),
          ...children,
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: FutureBuilder<_FinanceData>(
          future: _dashboardFuture ?? Future.value(const _FinanceData.empty()),
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return _page(context, children: const [
                SkeletonList(itemCount: 8, itemHeight: 72),
              ]);
            }
            if (snapshot.hasError) {
              final error = snapshot.error!;
              return _page(context, children: [
                SizedBox(
                  height: 420,
                  child: NetworkUtils.isNetworkError(error)
                      ? NetworkErrorWidget(error: error, onRetry: _reload)
                      : ErrorRetryWidget(
                          message: NetworkUtils.getErrorMessage(error),
                          onRetry: _reload,
                        ),
                ),
              ]);
            }
            final data = snapshot.data ?? const _FinanceData.empty();
            return RefreshIndicator(
              onRefresh: () async {
                setState(() {
                  _dashboardFuture = _loadFinanceData();
                });
                await _dashboardFuture;
              },
              child: _page(
                context,
                eyebrow: '${porcelainCount(data.totalItems)} assets',
                children: [
                  _FinancialMetricsGrid(data: data),
                  const SizedBox(height: 36),
                  const PorcelainDashboardSection(
                    title: 'Financial Health',
                    subtitle: 'How complete the finance records are.',
                  ),
                  const SizedBox(height: 14),
                  _FinancialHealthCards(data: data),
                  const SizedBox(height: 36),
                  const PorcelainDashboardSection(title: 'Quick Actions'),
                  const SizedBox(height: 14),
                  _FinanceQuickActions(),
                  if (data.departmentValues.isNotEmpty) ...[
                    const SizedBox(height: 36),
                    const PorcelainDashboardSection(
                      title: 'Asset Value by Department',
                      subtitle: 'Purchase value, highest first.',
                    ),
                    const SizedBox(height: 14),
                    _DepartmentValueList(data: data),
                  ],
                  const SizedBox(height: 8),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _FinancialMetricsGrid extends StatelessWidget {
  const _FinancialMetricsGrid({required this.data});

  final _FinanceData data;

  @override
  Widget build(BuildContext context) {
    return PorcelainGrid(
      columns: PorcelainGrid.statColumns,
      children: [
        PorcelainStatCard(
          value: _formatQar(data.totalPurchaseValue),
          label: 'Total Purchase Value',
        ),
        PorcelainStatCard(
          value: _formatQar(data.totalCurrentValue),
          label: 'Total Current Value',
        ),
        PorcelainStatCard(
          value: _formatQar(data.depreciation),
          label: 'Depreciation',
          caption: '${data.depreciableItems} valued assets',
        ),
        PorcelainStatCard(
          value: '${data.depreciationPercent.toStringAsFixed(1)}%',
          label: 'Depreciation %',
        ),
      ],
    );
  }
}

class _FinancialHealthCards extends StatelessWidget {
  const _FinancialHealthCards({required this.data});

  final _FinanceData data;

  @override
  Widget build(BuildContext context) {
    return PorcelainGrid(
      columns: PorcelainGrid.tileColumns,
      children: [
        _HealthCard(
          title: 'Items Missing Asset Numbers',
          count: data.itemsWithoutAssetNumber,
          total: data.totalItems,
          onTap: () {
            // Navigate to items filtered by missing asset numbers
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ItemsScreen(),
              ),
            );
          },
        ),
        _HealthCard(
          title: 'Items Needing SAP Codes',
          count: data.itemsNeedingSAPCodes,
          total: data.totalItems,
          onTap: () {
            // Navigate to items filtered by missing SAP codes
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ItemsScreen(),
              ),
            );
          },
        ),
        _HealthCard(
          title: 'Items with Cost Data',
          count: data.itemsWithCosts,
          total: data.totalItems,
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const AllItemsScreen(),
              ),
            );
          },
        ),
      ],
    );
  }
}

class _HealthCard extends StatelessWidget {
  const _HealthCard({
    required this.title,
    required this.count,
    required this.total,
    required this.onTap,
  });

  final String title;
  final int count;
  final int total;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final percentage = total > 0 ? (count / total * 100) : 0.0;
    final fraction = total > 0 ? (count / total).clamp(0.0, 1.0) : 0.0;
    return PorcelainCard(
      radius: 22,
      padding: const EdgeInsets.fromLTRB(18, 16, 14, 18),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    height: 1.25,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.2,
                    color: AppTheme.primary,
                  ),
                ),
              ),
              const Icon(Icons.chevron_right_rounded,
                  size: 20, color: AppTheme.lightTextTertiary),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            porcelainCount(count),
            style: const TextStyle(
              fontSize: 28,
              height: 1.1,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.8,
              color: AppTheme.primary,
              fontFeatures: [FontFeature.tabularFigures()],
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '$count of $total items (${percentage.toStringAsFixed(1)}%)',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          const SizedBox(height: 14),
          ClipRRect(
            borderRadius: BorderRadius.circular(3),
            child: LinearProgressIndicator(
              value: fraction.toDouble(),
              minHeight: 6,
              backgroundColor: AppTheme.lightSurfaceVariant,
              valueColor: const AlwaysStoppedAnimation<Color>(AppTheme.primary),
              semanticsLabel: title,
            ),
          ),
        ],
      ),
    );
  }
}

class _FinanceQuickActions extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return PorcelainGrid(
      columns: PorcelainGrid.tileColumns,
      children: [
        PorcelainMenuTile(
          label: 'View All Items',
          description: 'Every asset in one list',
          icon: Icons.inventory_2_outlined,
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const AllItemsScreen(),
              ),
            );
          },
        ),
        PorcelainMenuTile(
          label: 'Items Missing Asset #',
          description: 'Assign the missing asset numbers',
          icon: Icons.tag_outlined,
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ItemsScreen(),
              ),
            );
          },
        ),
        PorcelainMenuTile(
          label: 'Items Missing SAP Codes',
          description: 'Complete company code, class and account',
          icon: Icons.code_outlined,
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => const ItemsScreen(),
              ),
            );
          },
        ),
        PorcelainMenuTile(
          label: 'Financial Reports',
          description: 'Reports and exports',
          icon: Icons.description_outlined,
          onTap: () {
            // Navigate to reports hub
            Navigator.of(context).pushNamed('/reports');
          },
        ),
      ],
    );
  }
}

const _kDepartmentListHeight = 320.0;

/// White card holding the department list in a fixed-height, independently
/// scrollable window instead of dumping every department straight onto the
/// page. Each row carries a thin bar showing its share of the largest value.
class _DepartmentValueList extends StatefulWidget {
  const _DepartmentValueList({required this.data});

  final _FinanceData data;

  @override
  State<_DepartmentValueList> createState() => _DepartmentValueListState();
}

class _DepartmentValueListState extends State<_DepartmentValueList> {
  final _scrollController = ScrollController();

  @override
  void dispose() {
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final sortedDepts = widget.data.departmentValues.entries.toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    final largest = sortedDepts.isEmpty ? 0.0 : sortedDepts.first.value;

    return PorcelainCard(
      padding: const EdgeInsets.fromLTRB(6, 8, 6, 8),
      child: SizedBox(
        height: _kDepartmentListHeight,
        child: Scrollbar(
          controller: _scrollController,
          thumbVisibility: true,
          child: ListView.separated(
            controller: _scrollController,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            itemCount: sortedDepts.length,
            separatorBuilder: (_, __) =>
                const Divider(height: 1, color: AppTheme.lightBorder),
            itemBuilder: (context, index) {
              final entry = sortedDepts[index];
              final share =
                  largest > 0 ? (entry.value / largest).clamp(0.0, 1.0) : 0.0;
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            entry.key,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: AppTheme.primary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Text(
                          _formatQar(entry.value),
                          style: const TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: AppTheme.primary,
                            fontFeatures: [FontFeature.tabularFigures()],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(2),
                      child: LinearProgressIndicator(
                        value: share.toDouble(),
                        minHeight: 4,
                        backgroundColor: AppTheme.lightSurfaceVariant,
                        valueColor: const AlwaysStoppedAnimation<Color>(
                            AppTheme.primary),
                      ),
                    ),
                  ],
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

/// Formats a QAR amount with K/M abbreviations; handles negative values.
String _formatQar(double value) {
  final sign = value < 0 ? '-' : '';
  final abs = value.abs();
  if (abs >= 1000000) {
    return '${sign}QAR ${(abs / 1000000).toStringAsFixed(2)}M';
  } else if (abs >= 1000) {
    return '${sign}QAR ${(abs / 1000).toStringAsFixed(1)}K';
  }
  return '${sign}QAR ${abs.toStringAsFixed(0)}';
}

class _FinanceData {
  const _FinanceData({
    required this.totalItems,
    required this.totalPurchaseValue,
    required this.totalCurrentValue,
    required this.depreciation,
    required this.depreciationPercent,
    required this.depreciableItems,
    required this.itemsWithCosts,
    required this.itemsWithoutAssetNumber,
    required this.itemsNeedingSAPCodes,
    required this.departmentValues,
    required this.categoryValues,
    required this.items,
  });

  const _FinanceData.empty()
      : totalItems = 0,
        totalPurchaseValue = 0,
        totalCurrentValue = 0,
        depreciation = 0,
        depreciationPercent = 0,
        depreciableItems = 0,
        itemsWithCosts = 0,
        itemsWithoutAssetNumber = 0,
        itemsNeedingSAPCodes = 0,
        departmentValues = const {},
        categoryValues = const {},
        items = const [];

  final int totalItems;
  final double totalPurchaseValue;
  final double totalCurrentValue;
  final double depreciation;
  final double depreciationPercent;

  /// Number of assets the depreciation figures are based on.
  final int depreciableItems;
  final int itemsWithCosts;
  final int itemsWithoutAssetNumber;
  final int itemsNeedingSAPCodes;
  final Map<String, double> departmentValues;
  final Map<String, double> categoryValues;
  final List<InventoryItem> items;
}
