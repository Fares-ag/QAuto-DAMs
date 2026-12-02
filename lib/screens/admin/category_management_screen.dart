import 'package:firebase_core/firebase_core.dart' show FirebaseException;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/category_rules.dart';
import '../../services/firebase_services.dart';
import '../../utils/network_utils.dart';
import '../../utils/dispose_later.dart';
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

  /// The categories as last loaded, kept in step with this screen's own
  /// writes; a new name is checked against it for duplicates.
  List<Category> _loaded = const [];

  /// The category whose item count is being read before a delete.
  String? _checkingId;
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
    final future =
        context.read<CatalogService>().listCategories(includeInactive: true);
    _categoriesFuture = future;
    future.then((list) {
      // Ignore a load that a newer reload has replaced.
      if (identical(future, _categoriesFuture)) _loaded = list;
    }, onError: (_) {});
  }

  void _showMessage(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text)));
  }

  /// Why a write failed, in plain words. The exception itself goes to the
  /// log, never to the screen.
  static String _failureReason(Object error) {
    if (error is FirebaseException) {
      if (error.code == 'permission-denied') {
        return 'You do not have permission to do this.';
      }
      if (error.code == 'unavailable' ||
          error.code == 'deadline-exceeded' ||
          error.code == 'network-request-failed') {
        return 'Check your internet connection and try again.';
      }
    } else if (NetworkUtils.isNetworkError(error)) {
      return 'Check your internet connection and try again.';
    }
    return 'Please try again.';
  }

  Future<void> _showCategoryDialog({Category? category}) async {
    final nameController = TextEditingController(text: category?.name ?? '');
    final descController = TextEditingController(text: category?.description ?? '');
    final isActive = ValueNotifier<bool>(category?.isActive ?? true);
    final nameError = ValueNotifier<String?>(null);
    final service = context.read<CatalogService>();

    final result = await showAdminDialog<bool>(
      context: context,
      title: category == null ? 'Add category' : 'Edit category',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Category name',
            child: ValueListenableBuilder<String?>(
              valueListenable: nameError,
              builder: (context, error, _) {
                return TextField(
                  controller: nameController,
                  textCapitalization: TextCapitalization.words,
                  // The error goes away as soon as the name is edited.
                  onChanged: (_) => nameError.value = null,
                  decoration:
                      adminFieldDecoration(hintText: 'For example, Vehicles')
                          .copyWith(errorText: error, errorMaxLines: 3),
                );
              },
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
            // An empty name, or one another category already has, is
            // refused here with the reason shown on the field.
            final error = CategoryRules.nameError(
              nameController.text,
              _loaded,
              editingId: category?.id,
            );
            nameError.value = error;
            if (error == null) Navigator.pop(dialogContext, true);
          },
        ),
      ],
    );

    final name = nameController.text.trim();
    final description = descController.text.trim().isEmpty ? null : descController.text.trim();
    final active = isActive.value;
    // Not disposed on the spot: the dialog is still animating closed.
    disposeAfterClosing([nameController, descController, isActive, nameError]);
    if (result != true) return;

    try {
      if (category == null) {
        final created = await service.createCategory(
            name: name, description: description, isActive: active);
        _loaded = [..._loaded, created];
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
        _loaded = [
          for (final c in _loaded) c.id == updated.id ? updated : c,
        ];
      }
    } catch (e) {
      debugPrint('Saving category "$name" failed: $e');
      _showMessage('Could not save "$name". ${_failureReason(e)}');
      return;
    }
    if (!mounted) return;
    setState(_reloadCategories);
    _showMessage(category == null ? 'Category added' : 'Category saved');
  }

  Future<void> _deleteCategory(Category category) async {
    // One check at a time: counting reads the whole inventory.
    if (_checkingId != null) return;
    final service = context.read<CatalogService>();

    // Items keep pointing at a deleted category and would then show its raw
    // id, so find out how many use it before asking.
    setState(() => _checkingId = category.id);
    final int inUse;
    try {
      final items = await service.listAllItems();
      inUse = CategoryRules.itemsUsing(category, items);
    } catch (e) {
      debugPrint('Counting items in category ${category.id} failed: $e');
      if (mounted) setState(() => _checkingId = null);
      _showMessage('Could not check whether items use "${category.name}", '
          'so it was not deleted. ${_failureReason(e)}');
      return;
    }
    if (!mounted) return;
    setState(() => _checkingId = null);

    final bool confirm;
    if (inUse == 0) {
      confirm = await showAdminConfirm(
        context: context,
        title: 'Delete category',
        message: 'Are you sure you want to delete "${category.name}"?',
        confirmLabel: 'Delete',
        destructive: true,
      );
    } else {
      final one = inUse == 1;
      confirm = await showAdminConfirm(
        context: context,
        title: 'This category is in use',
        message: '${adminCountLabel(inUse, 'item')} '
            '${one ? 'uses' : 'use'} "${category.name}". If you delete it, '
            '${one ? 'that item' : 'those items'} will be left without a '
            'category until ${one ? 'it is' : 'they are'} moved to another '
            'one. To stop it being chosen for new items without affecting '
            'existing ones, make it inactive instead.',
        confirmLabel: 'Delete anyway',
        destructive: true,
      );
    }
    if (!confirm) return;

    try {
      await service.deleteCategory(category.id);
      _loaded = [
        for (final c in _loaded)
          if (c.id != category.id) c,
      ];
    } catch (e) {
      debugPrint('Deleting category ${category.id} failed: $e');
      _showMessage('Could not delete "${category.name}". ${_failureReason(e)}');
      return;
    }
    if (!mounted) return;
    setState(_reloadCategories);
    _showMessage('Category deleted');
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
                          if (_checkingId == category.id)
                            // Counting the items that use it.
                            const SizedBox(
                              width: 44,
                              height: 44,
                              child: Center(
                                child: SizedBox(
                                  width: 18,
                                  height: 18,
                                  child:
                                      CircularProgressIndicator(strokeWidth: 2),
                                ),
                              ),
                            )
                          else
                            AdminRowButton(
                              icon: Icons.delete_outline_rounded,
                              tooltip: 'Delete category',
                              onPressed: _checkingId != null
                                  ? null
                                  : () => _deleteCategory(category),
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
