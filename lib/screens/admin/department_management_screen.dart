import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/skeleton_list.dart';

class DepartmentManagementScreen extends StatefulWidget {
  const DepartmentManagementScreen({super.key});

  @override
  State<DepartmentManagementScreen> createState() => _DepartmentManagementScreenState();
}

class _DepartmentManagementScreenState extends State<DepartmentManagementScreen> {
  Future<void> _showDepartmentDialog(BuildContext context, {Department? department}) async {
    final nameController = TextEditingController(text: department?.name ?? '');
    final descriptionController = TextEditingController(text: department?.description ?? '');
    final service = context.read<DepartmentService>();

    final result = await showAdminDialog<bool>(
      context: context,
      title: department == null ? 'Add department' : 'Edit department',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Department name',
            child: TextField(
              controller: nameController,
              textCapitalization: TextCapitalization.words,
              decoration: adminFieldDecoration(hintText: 'For example, Workshop'),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Description',
            child: TextField(
              controller: descriptionController,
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
          label: 'Save',
          onPressed: () {
            if (nameController.text.trim().isEmpty) return;
            Navigator.pop(dialogContext, true);
          },
        ),
      ],
    );

    if (result == true) {
      final name = nameController.text.trim();
      final description = descriptionController.text.trim().isEmpty ? null : descriptionController.text.trim();
      if (department == null) {
        await service.addDepartment(name, description: description);
      } else {
        await service.updateDepartment(
          department.id,
          name: name,
          description: description,
        );
      }
    }
  }

  Future<void> _confirmDelete(BuildContext context, Department department) async {
    final service = context.read<DepartmentService>();
    final confirm = await showAdminConfirm(
      context: context,
      title: 'Delete department',
      message: 'Are you sure you want to delete "${department.name}"?',
      confirmLabel: 'Delete',
      destructive: true,
    );

    if (confirm) {
      await service.deleteDepartment(department.id);
    }
  }

  @override
  Widget build(BuildContext context) {
    final service = context.watch<DepartmentService>();
    return StreamBuilder<List<Department>>(
      stream: service.watchDepartments(),
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final departments = snapshot.data ?? const <Department>[];

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 8, itemHeight: 64),
          );
        } else if (snapshot.hasError) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load departments',
            message: 'Failed to load departments: ${snapshot.error}',
          );
        } else if (departments.isEmpty) {
          body = const AdminMessage(
            icon: Icons.apartment_rounded,
            title: 'No departments found',
            message: 'Add a department to group items and people.',
          );
        } else {
          body = ListView(
            padding: adminListPadding(context),
            children: [
              AdminListCard(
                children: [
                  for (final department in departments)
                    AdminRow(
                      leading: const AdminIconTile(Icons.apartment_rounded),
                      title: department.name,
                      lines: [department.description ?? ''],
                      status: AdminStatusPill(active: department.isActive),
                      trailing: [
                        AdminRowButton(
                          icon: department.isActive
                              ? Icons.visibility_off_outlined
                              : Icons.visibility_outlined,
                          tooltip: department.isActive ? 'Deactivate' : 'Activate',
                          onPressed: () => service.setDepartmentStatus(
                              department.id, !department.isActive),
                        ),
                        AdminRowButton(
                          icon: Icons.edit_outlined,
                          tooltip: 'Edit department',
                          onPressed: () => _showDepartmentDialog(context,
                              department: department),
                        ),
                        AdminRowButton(
                          icon: Icons.delete_outline_rounded,
                          tooltip: 'Delete department',
                          onPressed: () => _confirmDelete(context, department),
                        ),
                      ],
                    ),
                ],
              ),
            ],
          );
        }

        return AdminPage(
          title: 'Departments',
          eyebrow: loading || snapshot.hasError
              ? 'Department management'
              : adminCountLabel(departments.length, 'department'),
          actions: [
            DepartmentManagementOnly(
              child: AdminAddButton(
                label: 'Add department',
                onPressed: () => _showDepartmentDialog(context),
              ),
            ),
          ],
          body: DepartmentManagementOnly(showError: true, child: body),
        );
      },
    );
  }
}
