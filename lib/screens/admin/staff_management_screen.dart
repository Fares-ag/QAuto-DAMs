import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../services/user_provisioning_service.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/provisioned_user_result_dialog.dart';
import '../../widgets/skeleton_list.dart';

class StaffManagementScreen extends StatefulWidget {
  const StaffManagementScreen({super.key});

  @override
  State<StaffManagementScreen> createState() => _StaffManagementScreenState();
}

class _StaffManagementScreenState extends State<StaffManagementScreen> {
  late Future<List<StaffMember>> _staffFuture;
  bool _adding = false;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    _staffFuture = context.read<StaffService>().listStaff(activeOnly: false);
  }

  Future<void> _refresh() async {
    setState(_reload);
    await _staffFuture;
  }

  Future<void> _showAddStaffDialog() async {
    final nameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    String? deptId;
    String? roleId;
    bool createLogin = true;
    final svc = context.read<StaffService>();
    final userSvc = context.read<UserService>();
    final departmentService = context.read<DepartmentService>();
    final permissionService = context.read<StaffService>();

    final departmentsList =
        await departmentService.listDepartments(includeInactive: false);
    final permissionList = await permissionService.listPermissionSets();

    if (!mounted) return;

    final confirmed = await showAdminDialog<bool>(
      context: context,
      title: 'Add staff member',
      builder: (dialogContext) => StatefulBuilder(
        builder: (context, setDialogState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AdminField(
              label: 'Full name',
              child: TextField(
                controller: nameCtrl,
                textCapitalization: TextCapitalization.words,
                decoration: adminFieldDecoration(hintText: 'Full name'),
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Email',
              child: TextField(
                controller: emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: adminFieldDecoration(hintText: 'name@company.com'),
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Department',
              child: DropdownButtonFormField<String>(
                initialValue: deptId,
                isExpanded: true,
                borderRadius: BorderRadius.circular(18),
                decoration: adminFieldDecoration(hintText: 'None', pill: true),
                items: departmentsList
                    .map((d) =>
                        DropdownMenuItem(value: d.id, child: Text(d.name)))
                    .toList(),
                onChanged: (value) => deptId = value,
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Role',
              child: DropdownButtonFormField<String>(
                initialValue: roleId,
                isExpanded: true,
                borderRadius: BorderRadius.circular(18),
                decoration: adminFieldDecoration(hintText: 'None', pill: true),
                items: permissionList
                    .map((p) =>
                        DropdownMenuItem(value: p.id, child: Text(p.name)))
                    .toList(),
                onChanged: (value) => roleId = value,
              ),
            ),
            const SizedBox(height: 14),
            AdminSwitchRow(
              label: 'Create a login',
              hint: 'Also adds them to Users so they can sign in',
              value: createLogin,
              onChanged: (value) => setDialogState(() => createLogin = value),
            ),
          ],
        ),
      ),
      actions: (dialogContext) => [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext, false),
          child: const Text('Cancel'),
        ),
        AdminPrimaryButton(
          label: 'Add',
          onPressed: () => Navigator.pop(dialogContext, true),
        ),
      ],
    );

    if (confirmed == true) {
      setState(() => _adding = true);
      try {
        final displayName = nameCtrl.text.trim();
        final email = emailCtrl.text.trim();
        final selectedDeptId = deptId;
        final selectedRoleId = roleId;

        if (createLogin) {
          final result = await userSvc.createUser(
            email: email,
            displayName: displayName,
            departmentId: selectedDeptId,
            role: selectedRoleId,
          );
          await svc.addStaffMember(
            displayName: displayName,
            email: email,
            departmentId: selectedDeptId,
            role: selectedRoleId,
            authUid: result.uid,
          );
          await _refresh();
          if (mounted) {
            await showProvisionedUserResultDialog(
              context,
              result,
              email: email,
            );
          }
        } else {
          await svc.addStaffMember(
            displayName: displayName,
            email: email,
            departmentId: selectedDeptId,
            role: selectedRoleId,
          );
          await _refresh();
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Staff member added')),
            );
          }
        }
      } on UserProvisioningException catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.message)),
          );
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Failed to add staff: $e')),
          );
        }
      } finally {
        if (mounted) setState(() => _adding = false);
        // Dispose controllers after use
        nameCtrl.dispose();
        emailCtrl.dispose();
      }
    } else {
      // Dispose controllers if dialog was cancelled
      nameCtrl.dispose();
      emailCtrl.dispose();
    }
  }

  Future<void> _removeStaff(StaffMember member) async {
    final staffService = context.read<StaffService>();
    final confirm = await showAdminConfirm(
      context: context,
      title: 'Remove staff member',
      message: 'Remove ${member.displayName}?',
      confirmLabel: 'Remove',
      destructive: true,
    );
    if (confirm) {
      await staffService.deleteStaff(member.id);
      await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    final staffService = context.read<StaffService>();
    return FutureBuilder<List<StaffMember>>(
      future: _staffFuture,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final staff = snapshot.data ?? const <StaffMember>[];

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 10, itemHeight: 72),
          );
        } else if (snapshot.hasError) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load staff',
            message: 'Failed to load staff: ${snapshot.error}',
            action: AdminPrimaryButton(
              label: 'Try again',
              icon: Icons.refresh_rounded,
              onPressed: _refresh,
            ),
          );
        } else if (staff.isEmpty) {
          body = const AdminMessage(
            icon: Icons.badge_outlined,
            title: 'No staff yet',
            message: 'No staff available. Staff added here can be chosen '
                'when an item is checked out.',
          );
        } else {
          body = RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              padding: adminListPadding(context),
              children: [
                AdminListCard(
                  children: [
                    for (final member in staff)
                      AdminRow(
                        leading: PorcelainAvatar(name: member.displayName),
                        title: member.displayName,
                        lines: [
                          member.email,
                          if (member.departmentId != null)
                            member.departmentId!,
                        ],
                        status: AdminStatusPill(active: member.isActive),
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
                          AdminRowButton(
                            icon: Icons.delete_outline_rounded,
                            tooltip: 'Remove staff member',
                            onPressed: () => _removeStaff(member),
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
          title: 'Staff',
          eyebrow: loading || snapshot.hasError
              ? 'Staff management'
              : adminCountLabel(staff.length, 'staff member'),
          actions: [
            StaffManagementOnly(
              child: AdminAddButton(
                label: 'Add staff',
                icon: Icons.person_add_alt_1_rounded,
                busy: _adding,
                onPressed: _showAddStaffDialog,
              ),
            ),
          ],
          body: StaffManagementOnly(showError: true, child: body),
        );
      },
    );
  }
}
