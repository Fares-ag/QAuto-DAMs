import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/skeleton_list.dart';

class PermissionManagerScreen extends StatefulWidget {
  const PermissionManagerScreen({super.key});

  @override
  State<PermissionManagerScreen> createState() => _PermissionManagerScreenState();
}

class _PermissionManagerScreenState extends State<PermissionManagerScreen> {
  late Future<_PermissionData> _permissionFuture;

  @override
  void initState() {
    super.initState();
    _permissionFuture = _loadData();
  }

  Future<_PermissionData> _loadData() async {
    final staffService = context.read<StaffService>();
    final permissions = await staffService.listPermissionSets();
    final staff = await staffService.listStaff(activeOnly: false);
    return _PermissionData(permissionSets: permissions, staff: staff);
  }

  Future<void> _refresh() async {
    setState(() {
      _permissionFuture = _loadData();
    });
    await _permissionFuture;
  }

  Future<void> _showCreateRoleDialog(
      BuildContext context, StaffService staffService) async {
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final result = await showAdminDialog<bool>(
      context: context,
      title: 'Create role',
      message: 'A role is a named set of permissions you give to people.',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Role name',
            child: TextField(
              controller: nameCtrl,
              textCapitalization: TextCapitalization.words,
              decoration: adminFieldDecoration(hintText: 'For example, Auditor'),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Description (optional)',
            child: TextField(
              controller: descCtrl,
              maxLines: 2,
              decoration: adminFieldDecoration(),
            ),
          ),
        ],
      ),
      actions: (dialogContext) => [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext, false),
          child: const Text('Cancel'),
        ),
        AdminPrimaryButton(
          label: 'Create',
          onPressed: () => Navigator.pop(dialogContext, true),
        ),
      ],
    );
    if (result == true && nameCtrl.text.trim().isNotEmpty) {
      try {
        await staffService.createPermissionSet(
          name: nameCtrl.text.trim(),
          description:
              descCtrl.text.trim().isEmpty ? null : descCtrl.text.trim(),
        );
        await _refresh();
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Permission set created')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Failed to create permission set: $e')),
          );
        }
      }
    }
    nameCtrl.dispose();
    descCtrl.dispose();
  }

  Future<void> _ensureDefaults(StaffService staffService) async {
    try {
      await staffService.ensureDefaultPermissionSets();
      await _refresh();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
              content: Text(
                  'Default permission sets ensured (Finance, Operator, Admin)')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to create default sets: $e')),
        );
      }
    }
  }

  Future<void> _addPermission(
      PermissionSet set, StaffService staffService) async {
    final controller = TextEditingController();
    final result = await showAdminDialog<String>(
      context: context,
      title: 'Add permission',
      message: 'Adds one permission to the ${set.name} role.',
      builder: (dialogContext) => AdminField(
        label: 'Permission identifier',
        child: TextField(
          controller: controller,
          autofocus: true,
          decoration: adminFieldDecoration(hintText: 'For example, view_reports'),
          onSubmitted: (value) => Navigator.pop(dialogContext, value.trim()),
        ),
      ),
      actions: (dialogContext) => [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext),
          child: const Text('Cancel'),
        ),
        AdminPrimaryButton(
          label: 'Add',
          onPressed: () => Navigator.pop(dialogContext, controller.text.trim()),
        ),
      ],
    );
    if (result != null && result.isNotEmpty) {
      final updated = [...set.permissions, result];
      await staffService.updatePermissionSet(set.id, updated);
      await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    final staffService = context.read<StaffService>();
    return FutureBuilder<_PermissionData>(
      future: _permissionFuture,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final data = snapshot.data;

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 8, itemHeight: 64),
          );
        } else if (snapshot.hasError || data == null) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load roles',
            message: 'Failed to load permissions: ${snapshot.error}',
            action: AdminPrimaryButton(
              label: 'Try again',
              icon: Icons.refresh_rounded,
              onPressed: _refresh,
            ),
          );
        } else {
          final setIds = data.permissionSets.map((s) => s.id).toSet();
          body = RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              padding: adminListPadding(context),
              children: [
                const AdminSectionTitle(
                  'Roles',
                  hint: 'Open a role to see or add its permissions.',
                ),
                if (data.permissionSets.isEmpty)
                  const PorcelainCard(
                    padding: EdgeInsets.all(20),
                    child: Text(
                      'No roles yet. Create the default roles to get started.',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                  )
                else
                  AdminListCard(
                    children: [
                      for (final set in data.permissionSets)
                        _RoleTile(
                          set: set,
                          onAddPermission: () =>
                              _addPermission(set, staffService),
                        ),
                    ],
                  ),
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    onPressed: () => _ensureDefaults(staffService),
                    icon: const Icon(Icons.auto_fix_high_rounded, size: 18),
                    label: const Text(
                        'Create default roles (Finance, Operator, Admin)'),
                  ),
                ),
                const SizedBox(height: 28),
                const AdminSectionTitle(
                  'Staff access',
                  hint: 'Turn a staff member on or off and set their role.',
                ),
                if (data.staff.isEmpty)
                  const PorcelainCard(
                    padding: EdgeInsets.all(20),
                    child: Text(
                      'No staff have been added yet.',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                  )
                else
                  AdminListCard(
                    children: [
                      for (final member in data.staff)
                        AdminRow(
                          leading: PorcelainAvatar(name: member.displayName),
                          title: member.displayName,
                          lines: [
                            member.email,
                            'Role: ${member.role ?? 'Unassigned'}',
                          ],
                          status: _RoleDropdown(
                            // A role that no longer exists shows as unset
                            // instead of breaking the dropdown.
                            value: setIds.contains(member.permissionSetId)
                                ? member.permissionSetId
                                : null,
                            sets: data.permissionSets,
                            onChanged: (value) async {
                              await staffService.updateStaffRole(
                                  member.id, value);
                              await _refresh();
                            },
                          ),
                          trailing: [
                            Tooltip(
                              message:
                                  member.isActive ? 'Deactivate' : 'Activate',
                              child: Switch(
                                value: member.isActive,
                                onChanged: (value) async {
                                  await staffService.setStaffActive(
                                      member.id, value);
                                  await _refresh();
                                },
                              ),
                            ),
                          ],
                        ),
                    ],
                  ),
              ],
            ),
          );
        }

        return AdminPage(
          title: 'Roles',
          eyebrow: data == null
              ? 'Permission manager'
              : adminCountLabel(data.permissionSets.length, 'role'),
          actions: [
            AdminOnly(
              child: AdminAddButton(
                label: 'New role',
                onPressed: () => _showCreateRoleDialog(context, staffService),
              ),
            ),
          ],
          body: AdminOnly(showError: true, child: body),
        );
      },
    );
  }
}

/// One role: tap to open its permissions.
class _RoleTile extends StatelessWidget {
  const _RoleTile({required this.set, required this.onAddPermission});

  final PermissionSet set;
  final VoidCallback onAddPermission;

  @override
  Widget build(BuildContext context) {
    return ExpansionTile(
      shape: const Border(),
      collapsedShape: const Border(),
      tilePadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
      expandedCrossAxisAlignment: CrossAxisAlignment.start,
      iconColor: AppTheme.primary,
      collapsedIconColor: AppTheme.lightTextSecondary,
      leading: const AdminIconTile(Icons.shield_outlined),
      title: Text(
        set.name,
        style: const TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w800,
          letterSpacing: -0.2,
          color: AppTheme.primary,
        ),
      ),
      subtitle: Text(
        adminCountLabel(set.permissions.length, 'permission'),
        style: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: AppTheme.lightTextSecondary,
        ),
      ),
      children: [
        if (set.permissions.isEmpty)
          const Padding(
            padding: EdgeInsets.only(bottom: 8),
            child: Text(
              'No permissions defined yet.',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppTheme.lightTextSecondary,
              ),
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final permission in set.permissions)
                PorcelainPill(permission),
            ],
          ),
        const SizedBox(height: 6),
        TextButton.icon(
          onPressed: onAddPermission,
          icon: const Icon(Icons.add_rounded, size: 18),
          label: const Text('Add permission'),
        ),
      ],
    );
  }
}

/// Pill-shaped soft grey role picker.
class _RoleDropdown extends StatelessWidget {
  const _RoleDropdown({
    required this.value,
    required this.sets,
    required this.onChanged,
  });

  final String? value;
  final List<PermissionSet> sets;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 40,
      padding: const EdgeInsets.only(left: 16, right: 8),
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(999),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<String?>(
          value: value,
          isDense: true,
          borderRadius: BorderRadius.circular(18),
          icon: const Icon(Icons.expand_more_rounded, size: 20),
          // DropdownButton replaces the text style rather than merging it,
          // so start from the theme to keep the app typeface.
          style: Theme.of(context).textTheme.labelLarge?.copyWith(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: AppTheme.primary,
              ),
          hint: const Text(
            'Role',
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          items: sets
              .map((set) => DropdownMenuItem<String?>(
                  value: set.id, child: Text(set.name)))
              .toList(),
          onChanged: onChanged,
        ),
      ),
    );
  }
}

class _PermissionData {
  const _PermissionData({required this.permissionSets, required this.staff});

  final List<PermissionSet> permissionSets;
  final List<StaffMember> staff;
}
