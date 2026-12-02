import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_form.dart';
import '../../widgets/porcelain_item_row.dart';

class BulkAssignScreen extends StatefulWidget {
  const BulkAssignScreen({super.key});

  @override
  State<BulkAssignScreen> createState() => _BulkAssignScreenState();
}

class _BulkAssignScreenState extends State<BulkAssignScreen> {
  final List<String> _selectedItemIds = [];
  String? _selectedDepartmentId;
  String? _selectedStaffId;
  List<InventoryItem> _items = [];
  List<Department> _departments = [];
  List<StaffMember> _staff = [];
  bool _isLoading = false;
  bool _isAssigning = false;

  final _searchController = TextEditingController();
  String _searchQuery = '';

  List<InventoryItem> get _filteredItems {
    final query = _searchQuery.trim().toLowerCase();
    if (query.isEmpty) return _items;
    return _items.where((item) {
      return item.name.toLowerCase().contains(query) ||
          item.assetId.toLowerCase().contains(query);
    }).toList();
  }

  /// Department id → name (inactive ones included), for the rows.
  Map<String, String> _departmentNames = const {};

  @override
  void initState() {
    super.initState();
    _loadData();
    _searchController.addListener(() {
      setState(() => _searchQuery = _searchController.text);
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadData() async {
    setState(() => _isLoading = true);
    try {
      final catalog = context.read<CatalogService>();
      final deptService = context.read<DepartmentService>();
      final staffService = context.read<StaffService>();

      // Every item, not just the first 1000 by name.
      final items = await catalog.listAllItems();
      final allDepartments =
          await deptService.listDepartments(includeInactive: true);
      final staff = await staffService.listStaff(activeOnly: true);

      if (!mounted) return;
      setState(() {
        _items = items;
        // Only active departments can be assigned to; the names of all of
        // them are kept so each row can say where the item is now.
        _departments = allDepartments.where((d) => d.isActive).toList();
        _departmentNames = {for (final d in allDepartments) d.id: d.name};
        _staff = staff;
      });
    } catch (e) {
      debugPrint('Bulk assign: loading failed: $e');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not load the items. Check your connection '
                'and try again.'),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  Future<void> _assignItems() async {
    if (_selectedItemIds.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select at least one item')),
      );
      return;
    }

    if (_selectedDepartmentId == null && _selectedStaffId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('Please select a department or staff member')),
      );
      return;
    }

    setState(() => _isAssigning = true);
    try {
      final catalog = context.read<CatalogService>();
      int successCount = 0;
      int failureCount = 0;
      Object? firstError;

      for (final itemId in _selectedItemIds) {
        try {
          final updates = <String, dynamic>{};
          if (_selectedDepartmentId != null) {
            updates['departmentId'] = _selectedDepartmentId;
          }
          if (_selectedStaffId != null) {
            updates['assignedTo'] = _selectedStaffId;
          }
          await catalog.updateItem(itemId, updates);
          successCount++;
        } catch (e) {
          // Keep going, but remember that this one failed.
          failureCount++;
          firstError ??= e;
        }
      }

      if (mounted) {
        final message = failureCount == 0
            ? 'Assigned $successCount item(s)'
            : 'Assigned $successCount item(s); $failureCount failed'
                '${firstError != null ? ' ($firstError)' : ''}';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(message)),
        );
        // Stay on the screen when nothing was saved so the user can retry.
        if (successCount > 0) {
          Navigator.of(context).pop(true);
        }
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error assigning items: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isAssigning = false);
      }
    }
  }

  void _toggleItem(String itemId) {
    setState(() {
      if (_selectedItemIds.contains(itemId)) {
        _selectedItemIds.remove(itemId);
      } else {
        _selectedItemIds.add(itemId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final items = _filteredItems;
    final count = _selectedItemIds.length;

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: PorcelainFormWidth(
          child: Column(
            children: [
              PorcelainTopBar(enabled: !_isAssigning),
              Expanded(
                child: _isLoading
                    ? const Center(child: CircularProgressIndicator())
                    : ListView.builder(
                        padding: const EdgeInsets.fromLTRB(22, 18, 22, 24),
                        // Row 0 is the header (title, options, search).
                        itemCount: items.length + 1,
                        itemBuilder: (context, index) {
                          if (index == 0) return _buildHeader(context, count);
                          final item = items[index - 1];
                          return Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: _SelectableItemRow(
                              item: item,
                              departmentName:
                                  _departmentNames[item.departmentId.trim()] ??
                                      item.departmentId.trim(),
                              selected: _selectedItemIds.contains(item.id),
                              onTap: () => _toggleItem(item.id),
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: _isLoading
          ? null
          : PorcelainFormWidth(
              child: PorcelainSubmitBar(
                label: count == 0
                    ? 'Assign items'
                    : 'Assign $count ${count == 1 ? 'item' : 'items'}',
                busyLabel: 'Assigning\u2026',
                busy: _isAssigning,
                onPressed: _assignItems,
              ),
            ),
    );
  }

  Widget _buildHeader(BuildContext context, int count) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const PorcelainPageTitle(title: 'Bulk assign'),
        const SizedBox(height: 22),
        PorcelainFormCard(
          title: 'Assign to',
          children: [
            DropdownButtonFormField<String>(
              initialValue: _selectedDepartmentId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Department',
              ),
              items: [
                const DropdownMenuItem(value: null, child: Text('None')),
                ..._departments.map((dept) => DropdownMenuItem(
                      value: dept.id,
                      child: Text(dept.name, overflow: TextOverflow.ellipsis),
                    )),
              ],
              onChanged: (value) =>
                  setState(() => _selectedDepartmentId = value),
            ),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _selectedStaffId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Staff Member',
              ),
              items: [
                const DropdownMenuItem(value: null, child: Text('None')),
                ..._staff.map((member) => DropdownMenuItem(
                      value: member.id,
                      child: Text(member.displayName,
                          overflow: TextOverflow.ellipsis),
                    )),
              ],
              onChanged: (value) => setState(() => _selectedStaffId = value),
            ),
          ],
        ),
        const SizedBox(height: 10),
        PorcelainSearchField(
          controller: _searchController,
          hintText: 'Search by name or asset ID',
        ),
        const SizedBox(height: 18),
        Text(
          '$count item(s) selected',
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            color: AppTheme.lightTextSecondary,
          ),
        ),
        const SizedBox(height: 12),
        if (_filteredItems.isEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 24),
            child: Text(
              _items.isEmpty
                  ? 'There are no items to assign.'
                  : 'No items match "${_searchQuery.trim()}".',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w500,
                color: AppTheme.lightTextSecondary,
              ),
            ),
          ),
      ],
    );
  }
}

/// One item that can be ticked: a white card with a round check mark.
class _SelectableItemRow extends StatelessWidget {
  const _SelectableItemRow({
    required this.item,
    required this.departmentName,
    required this.selected,
    required this.onTap,
  });

  final InventoryItem item;

  /// The item's current department by name (empty when it has none).
  final String departmentName;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final details = [
      item.assetId,
      if (departmentName.isNotEmpty) departmentName,
    ].join(' \u2022 ');
    return Semantics(
      button: true,
      selected: selected,
      child: PorcelainCard(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        onTap: onTap,
        child: Row(
          children: [
            PorcelainCheckMark(selected: selected),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.2,
                      color: AppTheme.primary,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    details,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.lightTextSecondary,
                    ),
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
