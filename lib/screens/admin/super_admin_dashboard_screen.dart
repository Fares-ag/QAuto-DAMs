import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/auth_session_service.dart';
import '../../services/firebase_services.dart';
import '../../services/permission_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/network_utils.dart';
import '../../widgets/error_retry_widget.dart';
import '../../widgets/network_error_widget.dart';
import '../../widgets/charts/enhanced_dashboard_charts.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_dashboard.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/porcelain_menu_grid.dart';
import '../../widgets/skeleton_list.dart';
import '../items/item_detail_screen.dart';

class SuperAdminDashboardScreen extends StatefulWidget {
  const SuperAdminDashboardScreen({super.key});

  @override
  State<SuperAdminDashboardScreen> createState() =>
      _SuperAdminDashboardScreenState();
}

// Static shortcuts list - created once, reused.
// `permission` mirrors the guards the buttons used to be wrapped in
// (AdminOnly = 'admin', ItemManagementOnly = 'manage_items', ...).
const _shortcuts = <_ShortcutAction>[
  _ShortcutAction(
    label: 'Departments',
    description: 'Departments and sub-departments',
    icon: Icons.apartment_outlined,
    route: '/admin/departments',
    permission: 'manage_departments',
  ),
  _ShortcutAction(
    label: 'Categories',
    description: 'Item categories',
    icon: Icons.category_outlined,
    route: '/admin/categories',
    permission: 'manage_items',
  ),
  _ShortcutAction(
    label: 'Permissions',
    description: 'Roles and what they can do',
    icon: Icons.shield_outlined,
    route: '/admin/permissions',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Staff',
    description: 'People who receive items',
    icon: Icons.group_outlined,
    route: '/admin/staff',
    permission: 'manage_staff',
  ),
  _ShortcutAction(
    label: 'User Management',
    description: 'Accounts, roles and access',
    icon: Icons.people_outlined,
    route: '/admin/users',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Approvals',
    description: 'Review pending items',
    icon: Icons.approval_outlined,
    route: '/approvals',
    permission: 'manage_items',
  ),
  _ShortcutAction(
    label: 'Analytics',
    description: 'Trends, values and activity',
    icon: Icons.analytics_outlined,
    route: '/admin/analytics',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Reports',
    description: 'Reports and exports',
    icon: Icons.bar_chart_rounded,
    route: '/reports',
    permission: 'view_reports',
  ),
  _ShortcutAction(
    label: 'Import Excel',
    description: 'Add items from a spreadsheet',
    icon: Icons.upload_file_outlined,
    route: '/admin/import',
    permission: 'manage_items',
  ),
  _ShortcutAction(
    label: 'Data Audit',
    description: 'Document counts per collection',
    icon: Icons.query_stats_outlined,
    route: '/admin/data-audit',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Locations',
    description: 'Sites, stores and bays',
    icon: Icons.place_outlined,
    route: '/admin/locations',
    permission: 'manage_departments',
  ),
  _ShortcutAction(
    label: 'System Settings',
    description: 'Company and app settings',
    icon: Icons.tune_outlined,
    route: '/admin/system-settings',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Vehicle Check-outs',
    description: 'Vehicles currently out',
    icon: Icons.directions_car_outlined,
    route: '/admin/vehicle-checkouts',
    permission: 'admin',
  ),
  _ShortcutAction(
    label: 'Vehicle Maintenance',
    description: 'Service records and schedules',
    icon: Icons.build_outlined,
    route: '/admin/vehicle-maintenance',
    permission: 'admin',
  ),
];

class _SuperAdminDashboardScreenState extends State<SuperAdminDashboardScreen> {
  Future<_SuperAdminData>? _dashboardFuture;
  String? _selectedDepartment;
  String? _selectedStaff;

  // Memoized computed values
  List<InventoryItem>? _cachedFilteredItems;
  List<String>? _cachedUniqueDepartments;
  List<String>? _cachedUniqueStaff;
  String? _lastDepartmentFilter;
  String? _lastStaffFilter;
  _SuperAdminData? _lastData;

  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) {
        // Try disk cache first for an instant first paint, then trigger the
        // full network load in the background.
        _loadFromDiskFirst();
      }
    });
  }

  Future<void> _loadFromDiskFirst() async {
    if (!mounted || !context.mounted) return;
    final catalog = context.read<CatalogService>();
    final departmentService = context.read<DepartmentService>();
    final issueService = context.read<IssueService>();
    final historyService = context.read<HistoryService>();

    // Tier 1: Firestore disk cache - returns instantly on second-and-later
    // launches. We load only the cheap pieces from disk so the dashboard
    // can render structure + counts while the heavier server fetch runs.
    final diskFutures = await Future.wait([
      catalog.listAllItemsFromDisk(),
      departmentService.listDepartmentsFromDisk(includeInactive: true),
      issueService.listOpenIssuesFromDisk(limit: 30),
      historyService.recentHistoryFromDisk(limit: 20),
    ]);
    final diskItems = diskFutures[0] as List<InventoryItem>;
    if (diskItems.isNotEmpty && mounted) {
      final diskDepts = diskFutures[1] as List<Department>;
      final diskIssues = diskFutures[2] as List<Issue>;
      final diskHistory = diskFutures[3] as List<HistoryEntry>;
      setState(() {
        _dashboardFuture = Future.value(
          _buildDashboardData(diskItems, diskDepts, const [], const [],
              diskIssues, diskHistory),
        );
      });
    }

    if (!mounted) return;
    // Tier 2: full server load runs in background and replaces the data.
    final serverFuture = _loadDashboardData();
    if (mounted) {
      setState(() {
        _dashboardFuture = serverFuture;
      });
    }
  }

  Future<_SuperAdminData> _loadDashboardData() async {
    final catalog = context.read<CatalogService>();
    final departmentService = context.read<DepartmentService>();
    final staffService = context.read<StaffService>();
    final issueService = context.read<IssueService>();
    final historyService = context.read<HistoryService>();

    final results = await Future.wait([
      catalog.listAllItems(pageSize: 100),
      departmentService.listDepartments(includeInactive: true),
      catalog.listCategories(includeInactive: true),
      staffService.listStaff(activeOnly: false),
      issueService.listOpenIssues(limit: 30),
      historyService.recentHistory(limit: 20),
    ]).timeout(
      const Duration(seconds: 30),
      onTimeout: () => throw TimeoutException(
        'Dashboard data load timed out after 30s',
      ),
    );

    final items = results[0] as List<InventoryItem>;
    final departments = results[1] as List<Department>;
    final categories = results[2] as List<Category>;
    final staff = results[3] as List<StaffMember>;
    final issues = results[4] as List<Issue>;
    final history = results[5] as List<HistoryEntry>;
    return _buildDashboardData(
        items, departments, categories, staff, issues, history);
  }

  _SuperAdminData _buildDashboardData(
    List<InventoryItem> items,
    List<Department> departments,
    List<Category> categories,
    List<StaffMember> staff,
    List<Issue> issues,
    List<HistoryEntry> history,
  ) {

    // Optimized single-pass calculation instead of multiple where() calls
    int tagged = 0;
    int unassigned = 0;
    final categoryCounts = <String, int>{};
    final departmentCounts = <String, int>{};
    final staffCounts = <String, int>{};

    // Single pass through items for O(n) instead of O(2n + 3n)
    for (final item in items) {
      // Count tagged items
      if (item.qrCodeUrl != null && item.qrCodeUrl!.isNotEmpty) {
        tagged++;
      }
      // Count unassigned items
      if (item.assignedTo == null || item.assignedTo!.isEmpty) {
        unassigned++;
      }
      // Count by category
      categoryCounts.update(item.categoryId, (value) => value + 1,
          ifAbsent: () => 1);
      // Count by department
      final departmentKey =
          item.departmentId.isEmpty ? 'Unassigned' : item.departmentId;
      departmentCounts.update(departmentKey, (value) => value + 1,
          ifAbsent: () => 1);
      // Count by staff
      if (item.assignedTo != null && item.assignedTo!.isNotEmpty) {
        staffCounts.update(item.assignedTo!, (value) => value + 1,
            ifAbsent: () => 1);
      }
    }

    return _SuperAdminData(
      items: items,
      departments: departments,
      categories: categories,
      staff: staff,
      history: history,
      issuesCount: issues.length,
      taggedItems: tagged,
      unassignedItems: unassigned,
      categoryCounts: categoryCounts,
      departmentCounts: departmentCounts,
      staffCounts: staffCounts,
    );
  }

  void _openRoute(String routeName) {
    Navigator.of(context).pushNamed(routeName);
  }

  // Memoized computation for filtered items
  List<InventoryItem> _getFilteredItems(_SuperAdminData data) {
    // Check if we can use cached result
    if (_cachedFilteredItems != null &&
        _lastData == data &&
        _lastDepartmentFilter == _selectedDepartment &&
        _lastStaffFilter == _selectedStaff) {
      return _cachedFilteredItems!;
    }

    // Compute filtered items
    final filtered = data.items.where((item) {
      final matchesDept = _selectedDepartment == null ||
          _selectedDepartment == 'All' ||
          item.departmentId == _selectedDepartment;
      final matchesStaff = _selectedStaff == null ||
          _selectedStaff == 'All' ||
          item.assignedTo == _selectedStaff;
      return matchesDept && matchesStaff;
    }).toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));

    // Cache the result
    _cachedFilteredItems = filtered;
    _lastDepartmentFilter = _selectedDepartment;
    _lastStaffFilter = _selectedStaff;
    _lastData = data;

    return filtered;
  }

  // Memoized computation for unique departments
  List<String> _getUniqueDepartments(_SuperAdminData data) {
    if (_cachedUniqueDepartments != null && _lastData == data) {
      return _cachedUniqueDepartments!;
    }
    final unique = ['All', ...data.departmentCounts.keys.toList()..sort()];
    _cachedUniqueDepartments = unique;
    return unique;
  }

  // Memoized computation for unique staff
  List<String> _getUniqueStaff(_SuperAdminData data) {
    if (_cachedUniqueStaff != null && _lastData == data) {
      return _cachedUniqueStaff!;
    }
    final unique = ['All', ...data.staffCounts.keys.toList()..sort()];
    _cachedUniqueStaff = unique;
    return unique;
  }

  Future<void> _signOut() async {
    // No manual navigation to the login screen here: the top-level
    // AuthWrapper's StreamBuilder already reacts to auth state changes and
    // swaps back to LoginScreen on its own.
    //
    // When this dashboard was itself pushed (e.g. Settings -> Super Admin),
    // unwind to the root route so the user lands on LoginScreen instead of a
    // stale "Access Denied" stack. The navigator is captured first because
    // this widget may be unmounted by the time sign-out completes.
    final navigator = Navigator.of(context);
    await signOutAndClearSession(
      permissionService: context.read<PermissionService>(),
    );
    if (navigator.mounted) {
      navigator.popUntil((route) => route.isFirst);
    }
  }

  void _reload() {
    setState(() {
      _dashboardFuture = _loadDashboardData();
    });
  }

  Widget _header(BuildContext context) {
    final navigator = Navigator.of(context);
    return PorcelainPageHeader(
      eyebrow: 'Q-Auto administration',
      title: 'Super Admin',
      leading: navigator.canPop()
          ? PorcelainIconButton(
              icon: Icons.arrow_back_rounded,
              tooltip: 'Back',
              onPressed: navigator.maybePop,
            )
          : null,
      actions: [
        PorcelainIconButton(
          icon: Icons.query_stats_outlined,
          tooltip: 'Data Audit',
          onPressed: () => navigator.pushNamed('/admin/data-audit'),
        ),
        PorcelainIconButton(
          icon: Icons.settings_outlined,
          tooltip: 'Settings',
          onPressed: () => navigator.pushNamed('/settings'),
        ),
        PorcelainIconButton(
          icon: Icons.logout_rounded,
          tooltip: 'Logout',
          onPressed: _signOut,
        ),
      ],
    );
  }

  /// Page scaffold shared by the loading, error and loaded states so the
  /// header never jumps.
  Widget _page(BuildContext context, List<Widget> children) {
    final side = porcelainPagePadding(MediaQuery.sizeOf(context).width);
    return PorcelainPageFrame(
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.fromLTRB(side, 20, side, 48),
        children: [_header(context), const SizedBox(height: 28), ...children],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: FutureBuilder<_SuperAdminData>(
          // Never pass a completed empty future — show skeleton while null.
          future: _dashboardFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting ||
                snapshot.connectionState == ConnectionState.none) {
              return _page(context, const [
                SkeletonList(itemCount: 8, itemHeight: 72),
              ]);
            }
            // Check the error before hasData: a failed load has no data, and
            // testing !hasData first hid the retry UI behind a skeleton.
            if (snapshot.hasError) {
              final error = snapshot.error!;
              return _page(context, [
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
            final data = snapshot.data!;

            // Use memoized computations
            final filteredItems = _getFilteredItems(data);
            final uniqueDepartments = _getUniqueDepartments(data);
            final uniqueStaff = _getUniqueStaff(data);

            return RefreshIndicator(
              onRefresh: () async {
                // Clear cache on refresh
                _cachedFilteredItems = null;
                _cachedUniqueDepartments = null;
                _cachedUniqueStaff = null;
                _lastData = null;
                setState(() {
                  _dashboardFuture = _loadDashboardData();
                });
                await _dashboardFuture;
              },
              child: _page(context, [
                _StatsGrid(data: data),
                const SizedBox(height: 36),
                const PorcelainDashboardSection(
                  title: 'Manage',
                  subtitle: 'Set up the catalogue, people and access.',
                ),
                const SizedBox(height: 14),
                PorcelainMenuGrid(
                  entries: [
                    for (final action in _shortcuts)
                      PorcelainMenuEntry(
                        icon: action.icon,
                        label: action.label,
                        description: action.description,
                        permission: action.permission,
                        onTap: () => _openRoute(action.route),
                      ),
                  ],
                ),
                const SizedBox(height: 36),
                PorcelainDashboardSection(
                  title: 'Analytics',
                  subtitle: 'Status, departments, categories and activity.',
                  action: TextButton(
                    onPressed: () =>
                        Navigator.of(context).pushNamed('/admin/analytics'),
                    child: const Text('Full analytics'),
                  ),
                ),
                const SizedBox(height: 14),
                RepaintBoundary(
                  child: EnhancedDashboardCharts(
                    items: data.items,
                    departments: data.departments,
                    categories: data.categories,
                    history: data.history,
                  ),
                ),
                const SizedBox(height: 36),
                const PorcelainDashboardSection(
                  title: 'Assets',
                  subtitle: 'Filter by department or by the person assigned.',
                ),
                const SizedBox(height: 14),
                PorcelainCard(
                  padding: const EdgeInsets.fromLTRB(18, 18, 18, 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      LayoutBuilder(
                        builder: (context, constraints) {
                          final department = DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: _selectedDepartment ?? 'All',
                            items: uniqueDepartments
                                .map((dept) => DropdownMenuItem<String>(
                                    value: dept, child: Text(dept)))
                                .toList(),
                            onChanged: (value) {
                              setState(() {
                                _selectedDepartment = value;
                                _cachedFilteredItems = null;
                              });
                            },
                            decoration:
                                const InputDecoration(labelText: 'Department'),
                          );
                          final staff = DropdownButtonFormField<String>(
                            isExpanded: true,
                            initialValue: _selectedStaff ?? 'All',
                            items: uniqueStaff
                                .map((staff) => DropdownMenuItem<String>(
                                    value: staff, child: Text(staff)))
                                .toList(),
                            onChanged: (value) {
                              setState(() {
                                _selectedStaff = value;
                                _cachedFilteredItems = null;
                              });
                            },
                            decoration:
                                const InputDecoration(labelText: 'Staff'),
                          );
                          if (constraints.maxWidth < 520) {
                            return Column(
                              children: [
                                department,
                                const SizedBox(height: 12),
                                staff,
                              ],
                            );
                          }
                          return Row(
                            children: [
                              Expanded(child: department),
                              const SizedBox(width: 12),
                              Expanded(child: staff),
                            ],
                          );
                        },
                      ),
                      const SizedBox(height: 10),
                      for (final (index, item)
                          in filteredItems.take(5).indexed) ...[
                        if (index > 0)
                          const Divider(height: 1, color: AppTheme.lightBorder),
                        _AssetRow(
                          item: item,
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                  builder: (_) => ItemDetailScreen(item: item)),
                            );
                          },
                        ),
                      ],
                      if (filteredItems.isEmpty)
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 28),
                          child: Text(
                            'No assets match the current filters.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w500,
                              color: AppTheme.lightTextSecondary,
                            ),
                          ),
                        )
                      else if (filteredItems.length > 5)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(0, 6, 0, 10),
                          child: Text(
                            'Showing 5 of ${porcelainCount(filteredItems.length)}',
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                              color: AppTheme.lightTextSecondary,
                            ),
                          ),
                        )
                      else
                        const SizedBox(height: 10),
                    ],
                  ),
                ),
              ]),
            );
          },
        ),
      ),
    );
  }
}

/// One asset in the filtered list: name, where it belongs and who has it.
class _AssetRow extends StatelessWidget {
  const _AssetRow({required this.item, required this.onTap});

  final InventoryItem item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final department =
        item.departmentId.isEmpty ? 'Unassigned' : item.departmentId;
    final assignee =
        item.assignedTo?.isNotEmpty == true ? item.assignedTo! : 'None';
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            Container(
              width: 40,
              height: 40,
              decoration: BoxDecoration(
                color: AppTheme.lightSurfaceVariant,
                borderRadius: BorderRadius.circular(14),
              ),
              child: const Icon(Icons.inventory_2_outlined,
                  size: 20, color: AppTheme.primary),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: AppTheme.primary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Dept: $department \u00b7 Assigned: $assignee',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.chevron_right_rounded,
                size: 20, color: AppTheme.lightTextTertiary),
          ],
        ),
      ),
    );
  }
}

class _StatsGrid extends StatelessWidget {
  const _StatsGrid({required this.data});

  final _SuperAdminData data;

  @override
  Widget build(BuildContext context) {
    final assigned = data.items.length - data.unassignedItems;
    return PorcelainGrid(
      columns: PorcelainGrid.statColumns,
      children: [
        PorcelainStatCard(
            value: porcelainCount(data.items.length), label: 'Total Items'),
        PorcelainStatCard(
            value: porcelainCount(assigned), label: 'Assigned'),
        PorcelainStatCard(
            value: porcelainCount(data.unassignedItems), label: 'Unassigned'),
        PorcelainStatCard(
            value: porcelainCount(data.taggedItems), label: 'Tagged'),
        PorcelainStatCard(
            value: porcelainCount(data.staff.length), label: 'Total Staff'),
        PorcelainStatCard(
            value: porcelainCount(data.departments.length),
            label: 'Departments'),
        PorcelainStatCard(
            value: porcelainCount(data.issuesCount), label: 'Open Issues'),
      ],
    );
  }
}

class _ShortcutAction {
  const _ShortcutAction({
    required this.label,
    required this.description,
    required this.icon,
    required this.route,
    required this.permission,
  });

  final String label;
  final String description;
  final IconData icon;
  final String route;

  /// Permission needed to see the shortcut (admins always pass).
  final String permission;
}

class _SuperAdminData {
  const _SuperAdminData({
    required this.items,
    required this.departments,
    required this.categories,
    required this.staff,
    required this.history,
    required this.issuesCount,
    required this.taggedItems,
    required this.unassignedItems,
    required this.categoryCounts,
    required this.departmentCounts,
    required this.staffCounts,
  });

  final List<InventoryItem> items;
  final List<Department> departments;
  final List<Category> categories;
  final List<StaffMember> staff;
  final List<HistoryEntry> history;
  final int issuesCount;
  final int taggedItems;
  final int unassignedItems;
  final Map<String, int> categoryCounts;
  final Map<String, int> departmentCounts;
  final Map<String, int> staffCounts;
}
