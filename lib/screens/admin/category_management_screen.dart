import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';

class CategoryManagementScreen extends StatefulWidget {
  const CategoryManagementScreen({super.key});

  @override
  State<CategoryManagementScreen> createState() => _CategoryManagementScreenState();
}

class _CategoryManagementScreenState extends State<CategoryManagementScreen> {
  late Future<List<Category>> _categoriesFuture;
  final TextEditingController _searchController = TextEditingController();
  String _searchTerm = '';
  _SortField _sortField = _SortField.name;

  @override
  void initState() {
    super.initState();
    _reloadCategories();
    _searchController.addListener(() {
      final term = _searchController.text.toLowerCase();
      if (term != _searchTerm) setState(() => _searchTerm = term);
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  void _reloadCategories() {
    _categoriesFuture = context.read<CatalogService>().listCategories(includeInactive: true);
  }

  Future<void> _showCategoryDialog({Category? category}) async {
    final nameController = TextEditingController(text: category?.name ?? '');
    final descController = TextEditingController(text: category?.description ?? '');
    final isActive = ValueNotifier<bool>(category?.isActive ?? true);
    final service = context.read<CatalogService>();

    final result = await showAdminDialog<bool>(
      context: context,
      title: category == null ? 'Add category' : 'Edit category',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Category name',
            child: TextField(
              controller: nameController,
              textCapitalization: TextCapitalization.words,
              decoration: adminFieldDecoration(hintText: 'For example, Vehicles'),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Description',
            child: TextField(
              controller: descController,
              maxLines: 2,
              decoration: adminFieldDecoration(),
            ),
          ),
          const SizedBox(height: 14),
          ValueListenableBuilder<bool>(
            valueListenable: isActive,
            builder: (context, value, _) {
              return AdminSwitchRow(
                label: 'Active',
                hint: 'Inactive categories cannot be chosen for new items',
                value: value,
                onChanged: (newValue) => isActive.value = newValue,
              );
            },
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
      final description = descController.text.trim().isEmpty ? null : descController.text.trim();
      final active = isActive.value;
      if (category == null) {
        await service.createCategory(name: name, description: description, isActive: active);
      } else {
        final updated = Category(
          id: category.id,
          name: name,
          description: description,
          parentId: category.parentId,
          sortOrder: category.sortOrder,
          isActive: active,
        );
        await service.updateCategory(updated);
      }
      if (mounted) setState(_reloadCategories);
      // Dispose controllers after use
      nameController.dispose();
      descController.dispose();
      isActive.dispose();
    } else {
      // Dispose controllers if dialog was cancelled
      nameController.dispose();
      descController.dispose();
      isActive.dispose();
    }
  }

  Future<void> _deleteCategory(Category category) async {
    final service = context.read<CatalogService>();
    final confirm = await showAdminConfirm(
      context: context,
      title: 'Delete category',
      message: 'Are you sure you want to delete "${category.name}"?',
      confirmLabel: 'Delete',
      destructive: true,
    );

    if (confirm) {
      await service.deleteCategory(category.id);
      if (mounted) setState(_reloadCategories);
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Category>>(
      future: _categoriesFuture,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final all = snapshot.data ?? const <Category>[];

        Widget list;
        if (loading) {
          list = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 10, itemHeight: 64),
          );
        } else if (snapshot.hasError) {
          list = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load categories',
            message: 'Failed to load categories: ${snapshot.error}',
            action: AdminPrimaryButton(
              label: 'Try again',
              icon: Icons.refresh_rounded,
              onPressed: () => setState(_reloadCategories),
            ),
          );
        } else {
          // Work on a copy: sorting must not reorder the loaded list.
          var categories = List<Category>.of(all);
          if (_searchTerm.isNotEmpty) {
            categories = categories
                .where((category) => category.name.toLowerCase().contains(_searchTerm))
                .toList();
          }
          categories.sort((a, b) {
            switch (_sortField) {
              case _SortField.name:
                return a.name.toLowerCase().compareTo(b.name.toLowerCase());
              case _SortField.status:
                return b.isActive.toString().compareTo(a.isActive.toString());
            }
          });
          if (categories.isEmpty) {
            list = AdminMessage(
              icon: Icons.category_outlined,
              title: 'No categories found',
              message: _searchTerm.isEmpty
                  ? 'Add a category to start grouping items.'
                  : 'Nothing matches "${_searchController.text.trim()}".',
            );
          } else {
            list = ListView(
              padding: adminListPadding(context),
              children: [
                AdminListCard(
                  children: [
                    for (final category in categories)
                      AdminRow(
                        leading: const AdminIconTile(Icons.category_outlined),
                        title: category.name,
                        lines: [category.description ?? ''],
                        status: AdminStatusPill(active: category.isActive),
                        trailing: [
                          AdminRowButton(
                            icon: Icons.edit_outlined,
                            tooltip: 'Edit category',
                            onPressed: () => _showCategoryDialog(category: category),
                          ),
                          AdminRowButton(
                            icon: Icons.delete_outline_rounded,
                            tooltip: 'Delete category',
                            onPressed: () => _deleteCategory(category),
                          ),
                        ],
                        onTap: () => _showCategoryDialog(category: category),
                      ),
                  ],
                ),
              ],
            );
          }
        }

        return AdminPage(
          title: 'Categories',
          eyebrow: loading || snapshot.hasError
              ? 'Category management'
              : adminCountLabel(all.length, 'category', 'categories'),
          actions: [
            ItemManagementOnly(
              child: AdminAddButton(
                label: 'Add category',
                onPressed: () => _showCategoryDialog(),
              ),
            ),
          ],
          body: ItemManagementOnly(
            showError: true,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
                  child: PorcelainSearchField(
                    controller: _searchController,
                    hintText: 'Search categories',
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 6),
                  child: Row(
                    children: [
                      const Text(
                        'Sort by',
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(width: 10),
                      for (final field in _SortField.values) ...[
                        PorcelainFilterChip(
                          label: field == _SortField.name ? 'Name' : 'Status',
                          selected: field == _sortField,
                          onTap: () => setState(() => _sortField = field),
                        ),
                        const SizedBox(width: 8),
                      ],
                    ],
                  ),
                ),
                Expanded(child: list),
              ],
            ),
          ),
        );
      },
    );
  }
}

enum _SortField { name, status }
