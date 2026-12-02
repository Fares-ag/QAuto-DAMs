import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../services/user_provisioning_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/provisioned_user_result_dialog.dart';
import '../../widgets/skeleton_list.dart';

class UserManagementScreen extends StatefulWidget {
  const UserManagementScreen({super.key});

  @override
  State<UserManagementScreen> createState() => _UserManagementScreenState();
}

class _UserManagementScreenState extends State<UserManagementScreen> {
  late Future<List<AppUser>> _usersFuture;
  bool _adding = false;

  @override
  void initState() {
    super.initState();
    _reload();
    // Ensure default permission sets exist (Finance, Operator, Admin)
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<StaffService>().ensureDefaultPermissionSets();
    });
  }

  void _reload() {
    _usersFuture = context.read<UserService>().listUsers();
  }

  Future<void> _refresh() async {
    setState(_reload);
    await _usersFuture;
  }

  Future<void> _showAddUserDialog() async {
    final nameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final passwordCtrl = TextEditingController();
    final formKey = GlobalKey<FormState>();
    String? deptId;
    String? roleId;
    final userSvc = context.read<UserService>();
    final departmentService = context.read<DepartmentService>();
    final staffService = context.read<StaffService>();

    final departmentsList =
        await departmentService.listDepartments(includeInactive: false);
    final permissionList = await staffService.listPermissionSets();

    if (!mounted) return;

    final confirmed = await showAdminDialog<bool>(
      context: context,
      title: 'Add user',
      message: 'They can sign in as soon as the account is created.',
      builder: (dialogContext) => Form(
        key: formKey,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            AdminField(
              label: 'Name',
              child: TextFormField(
                controller: nameCtrl,
                decoration: adminFieldDecoration(hintText: 'Full name'),
                textCapitalization: TextCapitalization.words,
                textInputAction: TextInputAction.next,
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Name is required';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Email',
              child: TextFormField(
                controller: emailCtrl,
                decoration: adminFieldDecoration(hintText: 'name@company.com'),
                keyboardType: TextInputType.emailAddress,
                textInputAction: TextInputAction.next,
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Email is required';
                  }
                  if (!value.contains('@')) {
                    return 'Enter a valid email';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Password (optional)',
              child: TextFormField(
                controller: passwordCtrl,
                decoration: adminFieldDecoration(
                  helperText:
                      'Leave blank to auto-generate a temporary password',
                ),
                obscureText: true,
                textInputAction: TextInputAction.done,
                validator: (value) {
                  if (value != null && value.isNotEmpty && value.length < 8) {
                    return 'Password must be at least 8 characters';
                  }
                  return null;
                },
              ),
            ),
            const SizedBox(height: 14),
            AdminField(
              label: 'Department',
              child: DropdownButtonFormField<String>(
                isExpanded: true,
                borderRadius: BorderRadius.circular(18),
                decoration:
                    adminFieldDecoration(hintText: 'None', pill: true),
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
                isExpanded: true,
                borderRadius: BorderRadius.circular(18),
                decoration:
                    adminFieldDecoration(hintText: 'Select a role', pill: true),
                items: permissionList
                    .map((p) =>
                        DropdownMenuItem(value: p.id, child: Text(p.name)))
                    .toList(),
                validator: (value) =>
                    value == null || value.isEmpty ? 'Select a role' : null,
                onChanged: (value) => roleId = value,
              ),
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
          label: 'Create account',
          onPressed: () {
            if (formKey.currentState?.validate() ?? false) {
              Navigator.pop(dialogContext, true);
            }
          },
        ),
      ],
    );

    if (confirmed == true) {
      setState(() => _adding = true);
      try {
        final displayName = nameCtrl.text.trim();
        final email = emailCtrl.text.trim();
        final password = passwordCtrl.text.trim();

        final result = await userSvc.createUser(
          email: email,
          displayName: displayName,
          departmentId: deptId,
          role: roleId,
          password: password.isEmpty ? null : password,
        );
        await _refresh();
        if (mounted) {
          await showProvisionedUserResultDialog(
            context,
            result,
            email: email,
          );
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
            SnackBar(content: Text('Failed to add user: $e')),
          );
        }
      } finally {
        if (mounted) setState(() => _adding = false);
        nameCtrl.dispose();
        emailCtrl.dispose();
        passwordCtrl.dispose();
      }
    } else {
      nameCtrl.dispose();
      emailCtrl.dispose();
      passwordCtrl.dispose();
    }
  }

  Future<void> _showEditUserDialog(AppUser user) async {
    final nameCtrl = TextEditingController(text: user.displayName);
    final emailCtrl = TextEditingController(text: user.email);
    String? deptId = user.departmentId;
    String? roleId = user.permissionSetId;
    final isSelf = user.id == FirebaseAuth.instance.currentUser?.uid;
    final userSvc = context.read<UserService>();
    final departmentService = context.read<DepartmentService>();
    final staffService = context.read<StaffService>();

    final departmentsList =
        await departmentService.listDepartments(includeInactive: false);
    final permissionList = await staffService.listPermissionSets();

    if (!mounted) return;

    // Validate roleId - it might be a name instead of an ID
    // Try to find matching permission set by ID first, then by name
    String? validRoleId;
    if (roleId != null && roleId.isNotEmpty) {
      // First, check if it's a valid permission set ID
      final matchingById = permissionList.where((p) => p.id == roleId).toList();
      if (matchingById.length == 1) {
        validRoleId = matchingById.first.id;
      } else {
        // Not found by ID or multiple matches, try to find by name (case-insensitive)
        final roleIdLower = roleId.toLowerCase();
        final matchingByName = permissionList
            .where((p) => p.name.toLowerCase() == roleIdLower)
            .toList();
        if (matchingByName.length == 1) {
          validRoleId = matchingByName.first.id;
        } else if (matchingByName.length > 1) {
          // Multiple permission sets with same name - use the first one
          validRoleId = matchingByName.first.id;
        }
        // If no matches found, validRoleId remains null
      }
    }
    
    // Final validation: ensure validRoleId exists in permission list
    // Also check for duplicate IDs (shouldn't happen, but safety check)
    if (validRoleId != null) {
      final matchingIds = permissionList.where((p) => p.id == validRoleId).toList();
      if (matchingIds.length != 1) {
        // Either doesn't exist or has duplicates - set to null
        validRoleId = null;
      }
    }

    // Ensure deptId is valid
    String? validDeptId = deptId;
    if (deptId != null && deptId.isNotEmpty) {
      final deptExists = departmentsList.any((d) => d.id == deptId);
      if (!deptExists) {
        validDeptId = null;
      }
    }

    final confirmed = await showAdminDialog<bool>(
      context: context,
      title: 'Edit user',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Name',
            child: TextField(
              controller: nameCtrl,
              decoration: adminFieldDecoration(hintText: 'Full name'),
              textCapitalization: TextCapitalization.words,
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Email',
            child: TextField(
              controller: emailCtrl,
              decoration: adminFieldDecoration(hintText: 'name@company.com'),
              keyboardType: TextInputType.emailAddress,
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Department',
            child: DropdownButtonFormField<String>(
              initialValue: validDeptId,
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
            child: DropdownButtonFormField<String?>(
              initialValue: validRoleId != null &&
                      permissionList.any((p) => p.id == validRoleId)
                  ? validRoleId
                  : null,
              isExpanded: true,
              borderRadius: BorderRadius.circular(18),
              decoration: adminFieldDecoration(
                pill: true,
                helperText: isSelf ? 'You cannot change your own role.' : null,
              ),
              items: [
                const DropdownMenuItem<String?>(
                  value: null,
                  child: Text('Select Role'),
                ),
                ...permissionList.map((p) => DropdownMenuItem<String?>(
                      value: p.id,
                      child: Text(p.name),
                    )),
                // If the current roleId isn't in permissionList, show it so user can see/edit
                if (validRoleId == null && roleId != null) ...[
                  if (roleId!.isNotEmpty &&
                      !permissionList.any((p) {
                        return p.id == roleId ||
                            p.name.toLowerCase() == roleId!.toLowerCase();
                      }))
                    DropdownMenuItem<String?>(
                      value: roleId,
                      child: Text(roleId!),
                    ),
                ],
              ],
              onChanged: isSelf ? null : (value) => roleId = value,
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
          label: 'Save',
          onPressed: () => Navigator.pop(dialogContext, true),
        ),
      ],
    );

    if (confirmed == true) {
      try {
        // Only send the role when it actually changed (and never for your
        // own account), so a plain name edit does not trigger a role change.
        final roleChanged = !isSelf &&
            roleId != null &&
            roleId!.isNotEmpty &&
            roleId != user.permissionSetId &&
            roleId != validRoleId;
        await userSvc.updateUser(
          user.id,
          email: emailCtrl.text.trim(),
          displayName: nameCtrl.text.trim(),
          departmentId: deptId,
          role: roleChanged ? roleId : null,
        );
        await _refresh();
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('User updated')),
          );
        }
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Failed to update user: $e')),
          );
        }
      } finally {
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

  Future<void> _showSetPasswordDialog(AppUser user) async {
    final passwordCtrl = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final name = user.displayName.isNotEmpty ? user.displayName : user.email;

    final confirmed = await showAdminDialog<bool>(
      context: context,
      title: 'Set password',
      message:
          'Sets a new sign-in password for $name. They are signed out '
          'everywhere. Leave blank to generate a temporary password.',
      builder: (dialogContext) => Form(
        key: formKey,
        child: AdminField(
          label: 'New password (optional)',
          child: TextFormField(
            controller: passwordCtrl,
            decoration: adminFieldDecoration(
              helperText: 'At least 8 characters, or leave blank to generate',
            ),
            obscureText: true,
            autofocus: true,
            textInputAction: TextInputAction.done,
            validator: (value) {
              if (value != null && value.isNotEmpty && value.length < 8) {
                return 'Password must be at least 8 characters';
              }
              return null;
            },
          ),
        ),
      ),
      actions: (dialogContext) => [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext, false),
          child: const Text('Cancel'),
        ),
        AdminPrimaryButton(
          label: 'Set password',
          onPressed: () {
            if (formKey.currentState?.validate() ?? false) {
              Navigator.pop(dialogContext, true);
            }
          },
        ),
      ],
    );

    if (confirmed != true) {
      passwordCtrl.dispose();
      return;
    }
    if (!mounted) {
      passwordCtrl.dispose();
      return;
    }

    final supplied = passwordCtrl.text.trim();
    passwordCtrl.dispose();
    final userService = context.read<UserService>();
    try {
      final result = await userService.setPassword(
        user.id,
        password: supplied.isEmpty ? null : supplied,
      );
      if (!mounted) return;
      if (result.temporaryPassword != null) {
        await showProvisionedUserResultDialog(
          context,
          result,
          email: user.email,
          title: 'Password updated',
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Password updated for $name')),
        );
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
          SnackBar(content: Text('Failed to update password: $e')),
        );
      }
    }
  }

  Future<void> _setUserEnabled(AppUser user, {required bool enabled}) async {
    final userService = context.read<UserService>();
    if (!enabled) {
      final confirmed = await showAdminConfirm(
        context: context,
        title: 'Disable account?',
        message:
            '${user.displayName.isNotEmpty ? user.displayName : user.email} '
            'will be signed out and will not be able to sign in again until '
            'the account is re-enabled.',
        confirmLabel: 'Disable',
        destructive: true,
      );
      if (!confirmed) return;
    }
    try {
      await userService.disableUser(user.id, disabled: !enabled);
      await _refresh();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(enabled ? 'Account enabled' : 'Account disabled'),
          ),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to update account: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUid = FirebaseAuth.instance.currentUser?.uid;
    final departmentService = context.read<DepartmentService>();
    return FutureBuilder<List<AppUser>>(
      future: _usersFuture,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final users = snapshot.data ?? const <AppUser>[];

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 10, itemHeight: 72),
          );
        } else if (snapshot.hasError) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load users',
            message: 'Failed to load users: ${snapshot.error}',
            action: AdminPrimaryButton(
              label: 'Try again',
              icon: Icons.refresh_rounded,
              onPressed: _refresh,
            ),
          );
        } else if (users.isEmpty) {
          body = const AdminMessage(
            icon: Icons.people_outline_rounded,
            title: 'No users yet',
            message: 'No users available. Add the first account to get '
                'started.',
          );
        } else {
          body = RefreshIndicator(
            onRefresh: _refresh,
            child: FutureBuilder<List<Department>>(
              future: departmentService.listDepartments(includeInactive: true),
              builder: (context, deptSnapshot) {
                final departments = deptSnapshot.data ?? [];
                final deptMap = {for (var d in departments) d.id: d.name};

                return ListView(
                  padding: adminListPadding(context),
                  children: [
                    AdminListCard(
                      children: [
                        for (final user in users)
                          _UserRow(
                            user: user,
                            isSelf: user.id == currentUid,
                            department: user.departmentId != null
                                ? deptMap[user.departmentId] ??
                                    user.departmentId!
                                : null,
                            onEdit: () => _showEditUserDialog(user),
                            onSetPassword: user.id == currentUid
                                ? null
                                : () => _showSetPasswordDialog(user),
                            onToggle: (value) =>
                                _setUserEnabled(user, enabled: value),
                          ),
                      ],
                    ),
                  ],
                );
              },
            ),
          );
        }

        return AdminPage(
          title: 'Users',
          eyebrow: loading || snapshot.hasError
              ? 'User management'
              : adminCountLabel(users.length, 'user'),
          actions: [
            AdminOnly(
              child: AdminAddButton(
                label: 'Add user',
                icon: Icons.person_add_alt_1_rounded,
                busy: _adding,
                onPressed: _showAddUserDialog,
              ),
            ),
          ],
          body: AdminOnly(showError: true, child: body),
        );
      },
    );
  }
}

class _UserRow extends StatelessWidget {
  const _UserRow({
    required this.user,
    required this.isSelf,
    required this.department,
    required this.onEdit,
    required this.onSetPassword,
    required this.onToggle,
  });

  final AppUser user;
  final bool isSelf;
  final String? department;
  final VoidCallback onEdit;
  final VoidCallback? onSetPassword;
  final ValueChanged<bool> onToggle;

  @override
  Widget build(BuildContext context) {
    final name = user.displayName.isNotEmpty ? user.displayName : user.email;
    final meta = [
      if (user.permissionSetId != null && user.permissionSetId!.isNotEmpty)
        user.permissionSetId!,
      if (department != null && department!.isNotEmpty) department!,
    ].join(' \u00b7 ');
    return AdminRow(
      leading: PorcelainAvatar(name: name, solid: isSelf),
      title: isSelf ? '$name (you)' : name,
      lines: [user.email, meta],
      status: AdminStatusPill(
        active: !user.isDisabled,
        inactiveLabel: 'Disabled',
      ),
      trailing: [
        Tooltip(
          message: isSelf
              ? 'You cannot disable your own account'
              : (user.isDisabled ? 'Enable account' : 'Disable account'),
          child: Switch(
            value: !user.isDisabled,
            activeTrackColor: AppTheme.primary,
            // Never let an admin lock themselves out.
            onChanged: isSelf ? null : onToggle,
          ),
        ),
        AdminRowButton(
          icon: Icons.password_rounded,
          tooltip: isSelf
              ? 'You cannot change your own password here'
              : 'Set password',
          onPressed: onSetPassword,
        ),
        AdminRowButton(
          icon: Icons.edit_outlined,
          tooltip: 'Edit user',
          onPressed: onEdit,
        ),
      ],
      onTap: onEdit,
    );
  }
}
