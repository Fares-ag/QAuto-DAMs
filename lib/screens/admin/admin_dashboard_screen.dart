import 'package:flutter/material.dart';

import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_dashboard.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/porcelain_menu_grid.dart';

class AdminDashboardScreen extends StatelessWidget {
  const AdminDashboardScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final navigator = Navigator.of(context);
    void open(String route) => navigator.pushNamed(route);
    final side = porcelainPagePadding(MediaQuery.sizeOf(context).width);

    return Scaffold(
      body: SafeArea(
        child: PorcelainPageFrame(
          child: ListView(
            padding: EdgeInsets.fromLTRB(side, 20, side, 40),
            children: [
              PorcelainPageHeader(
                eyebrow: 'Administration',
                title: 'Admin',
                leading: navigator.canPop()
                    ? PorcelainIconButton(
                        icon: Icons.arrow_back_rounded,
                        tooltip: 'Back',
                        onPressed: navigator.maybePop,
                      )
                    : null,
              ),
              const SizedBox(height: 28),
              PorcelainMenuGrid(
                entries: [
                  PorcelainMenuEntry(
                    icon: Icons.apartment_outlined,
                    label: 'Departments',
                    description: 'Manage departments and sub-departments',
                    permission: 'manage_departments',
                    onTap: () => open('/admin/departments'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.category_outlined,
                    label: 'Categories',
                    description: 'Manage item categories',
                    permission: 'manage_items',
                    onTap: () => open('/admin/categories'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.people_outlined,
                    label: 'Staff Management',
                    description: 'Manage staff members and roles',
                    permission: 'manage_staff',
                    onTap: () => open('/admin/staff'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.lock_outline,
                    label: 'Permissions',
                    description: 'Manage permission sets',
                    permission: 'admin',
                    onTap: () => open('/admin/permissions'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.check_circle_outline,
                    label: 'Approval Queue',
                    description: 'Review pending items',
                    permission: 'manage_items',
                    onTap: () => open('/approvals'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.assessment_outlined,
                    label: 'Reports',
                    description: 'Generate reports and exports',
                    permission: 'view_reports',
                    onTap: () => open('/reports'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.query_stats_outlined,
                    label: 'Data Audit',
                    description: 'View per-collection document counts',
                    permission: 'admin',
                    onTap: () => open('/admin/data-audit'),
                  ),
                  PorcelainMenuEntry(
                    icon: Icons.admin_panel_settings_outlined,
                    label: 'Super Admin Dashboard',
                    description: 'Full system administration',
                    permission: 'admin',
                    onTap: () => open('/admin/super'),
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
