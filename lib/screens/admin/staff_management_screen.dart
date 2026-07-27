import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../services/user_provisioning_service.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/provisioned_user_result_dialog.dart';
import '../../widgets/skeleton_list.dart';
import '../../widgets/styled_action_dialog.dart';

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

    final confirmed = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Add Staff Member',
      content: StatefulBuilder(
        builder: (context, setDialogState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameCtrl,
              decoration:
                  StyledActionDialog.fieldDecoration(labelText: 'Full Name'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: emailCtrl,
              decoration:
                  StyledActionDialog.fieldDecoration(labelText: 'Email'),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: deptId,
              decoration:
                  StyledActionDialog.fieldDecoration(labelText: 'Department'),
              items: departmentsList
                  .map((d) =>
                      DropdownMenuItem(value: d.id, child: Text(d.name)))
                  .toList(),
              onChanged: (value) => deptId = value,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: roleId,
              decoration:
                  StyledActionDialog.fieldDecoration(labelText: 'Role'),
              items: permissionList
                  .map((p) =>
                      DropdownMenuItem(value: p.id, child: Text(p.name)))
                  .toList(),
              onChanged: (value) => roleId = value,
            ),
            const SizedBox(height: 12),
            CheckboxListTile(
              value: createLogin,
              onChanged: (value) =>
                  setDialogState(() => createLogin = value ?? true),
              title: const Text('Create login in Users collection'),
              contentPadding: EdgeInsets.zero,
            ),
            const SizedBox(height: 24),
            StyledActionDialog.actionsRow([
              OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Add'),
              ),
            ]),
          ],
        ),
      ),
      actions: const [],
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

  @override
  Widget build(BuildContext context) {
    final staffService = context.read<StaffService>();
    return Scaffold(
      appBar: AppBar(title: const Text('Staff Management')),
      body: StaffManagementOnly(
        showError: true,
        child: FutureBuilder<List<StaffMember>>(
          future: _staffFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const Padding(
                padding: EdgeInsets.all(16),
                child: SkeletonList(itemCount: 10, itemHeight: 72),
              );
            }
            if (snapshot.hasError) {
              return Center(
                  child: Text('Failed to load staff: ${snapshot.error}'));
            }
            final staff = snapshot.data ?? const [];
            if (staff.isEmpty) {
              return const Center(child: Text('No staff available.'));
            }
            return RefreshIndicator(
              onRefresh: _refresh,
              child: ListView.builder(
                padding: const EdgeInsets.all(16),
                itemCount: staff.length,
                itemBuilder: (context, index) {
                  final member = staff[index];
                  return Card(
                    margin: const EdgeInsets.symmetric(vertical: 8),
                    child: ListTile(
                      leading: CircleAvatar(
                          child: Text(member.displayName.isNotEmpty
                              ? member.displayName[0].toUpperCase()
                              : '?')),
                      title: Text(member.displayName),
                      subtitle: Text(
                          'Email: ${member.email}\nDepartment: ${member.departmentId ?? 'N/A'}'),
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Switch(
                            value: member.isActive,
                            onChanged: (value) async {
                              await staffService.setStaffActive(
                                  member.id, value);
                              await _refresh();
                            },
                          ),
                          IconButton(
                            icon: Icon(Icons.delete_outline,
                                color: Theme.of(context).colorScheme.error),
                            onPressed: () async {
                              final confirm = await showDialog<bool>(
                                context: context,
                                builder: (context) => AlertDialog(
                                  title: const Text('Remove Staff Member'),
                                  content:
                                      Text('Remove ${member.displayName}?'),
                                  actions: [
                                    TextButton(
                                        onPressed: () =>
                                            Navigator.pop(context, false),
                                        child: const Text('Cancel')),
                                    ElevatedButton(
                                      onPressed: () =>
                                          Navigator.pop(context, true),
                                      style: ElevatedButton.styleFrom(
                                          backgroundColor: Theme.of(context).colorScheme.error),
                                      child: const Text('Remove'),
                                    ),
                                  ],
                                ),
                              );
                              if (confirm == true) {
                                await staffService.deleteStaff(member.id);
                                await _refresh();
                              }
                            },
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            );
          },
        ),
      ),
      floatingActionButton: StaffManagementOnly(
        child: FloatingActionButton(
          onPressed: _adding ? null : _showAddStaffDialog,
          child: _adding
              ? const CircularProgressIndicator()
              : const Icon(Icons.person_add_alt_1),
        ),
      ),
    );
  }
}
