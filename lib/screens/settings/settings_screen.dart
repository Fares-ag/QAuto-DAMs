import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain_layout.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    void go(String route) => Navigator.of(context).pushNamed(route);

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: ListView(
          padding: porcelainPagePadding(context),
          children: [
            const PorcelainSubpageHeader(title: 'Settings'),
            const SizedBox(height: 22),
            // Rows are permission-guarded; a hidden row takes no space, so
            // each account sees one tidy card of what it can manage.
            PorcelainMenuCard(
              children: [
                DepartmentManagementOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.apartment_outlined,
                    title: 'Departments',
                    subtitle: 'Manage departments and sub-departments',
                    onTap: () => go('/admin/departments'),
                  ),
                ),
                StaffManagementOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.people_outline,
                    title: 'Staff',
                    subtitle: 'Invite and manage team members',
                    onTap: () => go('/admin/staff'),
                  ),
                ),
                ReportsOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.picture_as_pdf_outlined,
                    title: 'Reports',
                    subtitle: 'Configure PDF and data exports',
                    onTap: () => go('/reports'),
                  ),
                ),
                ItemManagementOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.upload_file_outlined,
                    title: 'Import from Excel',
                    subtitle: 'Import items from Excel file',
                    onTap: () => go('/admin/import'),
                  ),
                ),
                DepartmentManagementOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.place_outlined,
                    title: 'Locations',
                    subtitle: 'Manage locations',
                    onTap: () => go('/admin/locations'),
                  ),
                ),
                ItemManagementOnly(
                  child: PorcelainMenuRow(
                    icon: Icons.category_outlined,
                    title: 'Categories',
                    subtitle: 'Manage item categories',
                    onTap: () => go('/admin/categories'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            // Admin-only tools sit in their own card; the wrapper hides the
            // whole card (not just its rows) from everyone else.
            AdminOnly(
              child: PorcelainMenuCard(
                children: [
                  PorcelainMenuRow(
                    icon: Icons.tune_outlined,
                    title: 'System Settings',
                    subtitle: 'Configure global system settings',
                    onTap: () => go('/admin/system-settings'),
                  ),
                  PorcelainMenuRow(
                    icon: Icons.directions_car_outlined,
                    title: 'Vehicle Check-outs',
                    subtitle: 'View active vehicle check-outs',
                    onTap: () => go('/admin/vehicle-checkouts'),
                  ),
                  PorcelainMenuRow(
                    icon: Icons.build_outlined,
                    title: 'Vehicle Maintenance',
                    subtitle: 'View scheduled maintenance',
                    onTap: () => go('/admin/vehicle-maintenance'),
                  ),
                  PorcelainMenuRow(
                    icon: Icons.admin_panel_settings_outlined,
                    title: 'Super Admin',
                    subtitle: 'Access super admin dashboard',
                    onTap: () => go('/admin/super'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
