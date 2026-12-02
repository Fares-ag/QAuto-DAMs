import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../navigation/available_routes.dart';
import '../../providers/permission_providers.dart';
import '../../providers/service_providers.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';

/// One link on the Settings page: where it goes and who may see it.
@visibleForTesting
class SettingsLink {
  const SettingsLink({
    required this.route,
    required this.permission,
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final String route;

  /// The permission that shows this row (admins see every row).
  final String permission;
  final IconData icon;
  final String title;
  final String subtitle;
}

/// Day-to-day management links, in display order.
@visibleForTesting
const List<SettingsLink> settingsManageLinks = [
  SettingsLink(
    route: '/admin/departments',
    permission: 'manage_departments',
    icon: Icons.apartment_outlined,
    title: 'Departments',
    subtitle: 'Manage departments and sub-departments',
  ),
  SettingsLink(
    route: '/admin/staff',
    permission: 'manage_staff',
    icon: Icons.people_outline,
    title: 'Staff',
    subtitle: 'Invite and manage team members',
  ),
  SettingsLink(
    route: '/reports',
    permission: 'view_reports',
    icon: Icons.picture_as_pdf_outlined,
    title: 'Reports',
    subtitle: 'Configure PDF and data exports',
  ),
  SettingsLink(
    route: '/admin/import',
    permission: 'manage_items',
    icon: Icons.upload_file_outlined,
    title: 'Import from Excel',
    subtitle: 'Import items from Excel file',
  ),
  SettingsLink(
    route: '/admin/locations',
    permission: 'manage_departments',
    icon: Icons.place_outlined,
    title: 'Locations',
    subtitle: 'Manage locations',
  ),
  SettingsLink(
    route: '/admin/categories',
    permission: 'manage_items',
    icon: Icons.category_outlined,
    title: 'Categories',
    subtitle: 'Manage item categories',
  ),
];

/// Admin-only tools, shown on their own card.
@visibleForTesting
const List<SettingsLink> settingsAdminLinks = [
  SettingsLink(
    route: '/admin/system-settings',
    permission: 'admin',
    icon: Icons.tune_outlined,
    title: 'System Settings',
    subtitle: 'Configure global system settings',
  ),
  SettingsLink(
    route: '/admin/vehicle-checkouts',
    permission: 'admin',
    icon: Icons.directions_car_outlined,
    title: 'Vehicle Check-outs',
    subtitle: 'View active vehicle check-outs',
  ),
  SettingsLink(
    route: '/admin/vehicle-maintenance',
    permission: 'admin',
    icon: Icons.build_outlined,
    title: 'Vehicle Maintenance',
    subtitle: 'View scheduled maintenance',
  ),
  SettingsLink(
    route: '/admin/super',
    permission: 'admin',
    icon: Icons.admin_panel_settings_outlined,
    title: 'Super Admin',
    subtitle: 'Access super admin dashboard',
  ),
];

/// The rows of [links] that this account may see and this app can open.
///
/// [hasPermission] answers for one permission name; admins (the `admin`
/// permission) see every row, as with the permission guards.
@visibleForTesting
List<SettingsLink> visibleSettingsLinks(
  List<SettingsLink> links, {
  required AvailableRoutes routes,
  required bool Function(String permission) hasPermission,
}) {
  final isAdmin = hasPermission('admin');
  return [
    for (final link in links)
      if (routes.has(link.route) &&
          (isAdmin || hasPermission(link.permission)))
        link,
  ];
}

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final userData = ref.watch(currentUserDataProvider);
    // Which of these pages exist depends on the app: the Operator app, for
    // one, has no staff or department screens.
    final routes = AvailableRoutes.of(context);

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: ListView(
          padding: porcelainPagePadding(context),
          children: [
            const PorcelainSubpageHeader(title: 'Settings'),
            const SizedBox(height: 22),
            ...userData.when(
              loading: () => const [
                Padding(
                  padding: EdgeInsets.symmetric(vertical: 32),
                  child: Center(
                    child: SizedBox(
                      width: 22,
                      height: 22,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                  ),
                ),
              ],
              error: (_, __) => [
                _Notice(
                  text: 'Could not check what your account can manage. '
                      'Check your connection and try again.',
                  actionLabel: 'Retry',
                  onAction: () => ref.invalidate(currentUserDataProvider),
                ),
              ],
              data: (user) {
                final permissions = user?.permissions ?? const <String>[];
                final service = ref.read(permissionServiceProvider);
                bool has(String p) => service.hasPermission(permissions, p);

                final manage = visibleSettingsLinks(settingsManageLinks,
                    routes: routes, hasPermission: has);
                final admin = visibleSettingsLinks(settingsAdminLinks,
                    routes: routes, hasPermission: has);

                if (manage.isEmpty && admin.isEmpty) {
                  return const [
                    _Notice(
                      text: 'Nothing to manage here with your account.',
                    ),
                  ];
                }
                return [
                  // Each account sees one tidy card of what it can manage.
                  if (manage.isNotEmpty) _LinkCard(links: manage),
                  if (manage.isNotEmpty && admin.isNotEmpty)
                    const SizedBox(height: 14),
                  // Admin-only tools sit in their own card.
                  if (admin.isNotEmpty) _LinkCard(links: admin),
                ];
              },
            ),
          ],
        ),
      ),
    );
  }
}

class _LinkCard extends StatelessWidget {
  const _LinkCard({required this.links});

  final List<SettingsLink> links;

  @override
  Widget build(BuildContext context) {
    return PorcelainMenuCard(
      children: [
        for (final link in links)
          PorcelainMenuRow(
            icon: link.icon,
            title: link.title,
            subtitle: link.subtitle,
            onTap: () => Navigator.of(context).pushNamed(link.route),
          ),
      ],
    );
  }
}

/// A quiet line on a white card, with an optional text action under it.
class _Notice extends StatelessWidget {
  const _Notice({required this.text, this.actionLabel, this.onAction});

  final String text;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final actionLabel = this.actionLabel;
    return PorcelainCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            text,
            style: const TextStyle(
              fontSize: 14,
              height: 1.45,
              fontWeight: FontWeight.w500,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          if (actionLabel != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: onAction,
                child: Text(actionLabel),
              ),
            ),
        ],
      ),
    );
  }
}
