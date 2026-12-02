import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../models/item_status.dart';
import '../../services/firebase_services.dart';
import '../../services/permission_service.dart';
import '../../widgets/porcelain_form.dart';
import 'finance_edit_item_screen.dart';

class EditItemScreen extends StatefulWidget {
  const EditItemScreen({super.key, required this.item});

  final InventoryItem item;

  @override
  State<EditItemScreen> createState() => _EditItemScreenState();
}

class _EditItemScreenState extends State<EditItemScreen> {
  late final _formKey = GlobalKey<FormState>();
  late final _nameController = TextEditingController(text: widget.item.name);
  late final _descriptionController =
      TextEditingController(text: widget.item.description ?? '');
  late final _quantityController =
      TextEditingController(text: widget.item.quantity?.toString() ?? '');
  late final _assetIdController =
      TextEditingController(text: widget.item.assetId);
  late final _assetNumberController =
      TextEditingController(text: widget.item.assetNumber ?? '');

  String? _selectedCategoryId;
  String? _selectedDepartmentId;
  String? _selectedLocationId;
  String? _selectedStatus;
  DateTime? _purchaseDate;
  DateTime? _warrantyExpiry;

  List<Category> _categories = [];
  List<Department> _departments = [];
  List<Location> _locations = [];
  bool _isLoading = false;

  /// Flips once the lists are in, so the dropdowns rebuild around the
  /// resolved values (a dropdown reads its value only when first built).
  bool _listsLoaded = false;

  @override
  void initState() {
    super.initState();
    _selectedCategoryId = widget.item.categoryId;
    _selectedDepartmentId = widget.item.departmentId;
    _selectedLocationId = widget.item.locationId;
    _selectedStatus = widget.item.status;
    _purchaseDate = widget.item.purchaseDate;
    _warrantyExpiry = widget.item.warrantyExpiry;
    _checkUserRole();
    _loadDropdownData();
  }

  Future<void> _checkUserRole() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;

    final permissionService = context.read<PermissionService>();
    final isFinance = await permissionService.isFinance(user.uid);
    final isAdmin = await permissionService.isAdmin(user.uid);

    // If finance-only user, redirect to finance edit screen
    if (isFinance && !isAdmin && mounted) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          Navigator.of(context).pushReplacement(
            MaterialPageRoute(
              builder: (_) => FinanceEditItemScreen(item: widget.item),
            ),
          );
        }
      });
    }
  }

  Future<void> _loadDropdownData() async {
    final catalog = context.read<CatalogService>();
    final deptService = context.read<DepartmentService>();

    // Inactive ones are loaded too: this item may still belong to one.
    var categories = const <Category>[];
    var departments = const <Department>[];
    var locations = const <Location>[];
    try {
      categories = await catalog.listCategories();
      departments = await deptService.listDepartments(includeInactive: true);
      locations = await catalog.listLocations();
    } catch (e) {
      debugPrint('Edit item: could not load the lists: $e');
    }

    if (!mounted) return;
    setState(() {
      _categories = categories;
      _departments = departments;
      _locations = locations;
      // Older records store a name where an id belongs ("fleet" for the
      // Fleet department). Point the form at the matching entry, so it opens
      // showing the right choice and saves the id.
      _selectedCategoryId = _matchingId(
        _selectedCategoryId,
        {for (final c in categories) c.id: c.name},
      );
      _selectedDepartmentId = _matchingId(
        _selectedDepartmentId,
        {for (final d in departments) d.id: d.name},
      );
      _selectedLocationId = _matchingId(
        _selectedLocationId,
        {for (final l in locations) l.id: l.name},
      );
      _listsLoaded = true;
    });
  }

  /// [stored] when it is one of the ids, the id whose name it matches
  /// (ignoring case), or [stored] unchanged when nothing matches.
  static String? _matchingId(String? stored, Map<String, String> namesById) {
    final value = stored?.trim() ?? '';
    if (value.isEmpty) return null;
    if (namesById.containsKey(value)) return value;
    final lower = value.toLowerCase();
    for (final entry in namesById.entries) {
      if (entry.value.trim().toLowerCase() == lower) return entry.key;
    }
    return value;
  }

  /// Menu entries for [options] (id → name), plus one for [selected] when it
  /// is not among them: an inactive or deleted entry, or a value from older
  /// data. Without it the dropdown would open blank (and assert in debug).
  static List<DropdownMenuItem<String>> _menu(
    Map<String, String> options,
    String? selected,
  ) {
    return [
      for (final entry in options.entries)
        DropdownMenuItem(
          value: entry.key,
          child: Text(entry.value, overflow: TextOverflow.ellipsis),
        ),
      if (selected != null &&
          selected.isNotEmpty &&
          !options.containsKey(selected))
        DropdownMenuItem(
          value: selected,
          child: Text(selected, overflow: TextOverflow.ellipsis),
        ),
    ];
  }

  Future<void> _selectDate(BuildContext context, bool isPurchase) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: isPurchase
          ? (_purchaseDate ?? DateTime.now())
          : (_warrantyExpiry ?? DateTime.now()),
      firstDate: DateTime(2000),
      lastDate: DateTime.now().add(const Duration(days: 365 * 10)),
    );
    if (picked != null) {
      setState(() {
        if (isPurchase) {
          _purchaseDate = picked;
        } else {
          _warrantyExpiry = picked;
        }
      });
    }
  }

  Future<void> _saveItem() async {
    if (!_formKey.currentState!.validate()) return;
    if (_selectedCategoryId == null || _selectedCategoryId!.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a category')),
      );
      return;
    }
    if (_selectedDepartmentId == null || _selectedDepartmentId!.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a department')),
      );
      return;
    }

    setState(() => _isLoading = true);

    try {
      final catalog = context.read<CatalogService>();

      final updates = <String, dynamic>{
        'assetId': _assetIdController.text.trim(),
        'name': _nameController.text.trim(),
        'categoryId': _selectedCategoryId!,
        'departmentId': _selectedDepartmentId!,
        // Text fields the user emptied are deleted, not silently kept.
        'description': _descriptionController.text.trim().isNotEmpty
            ? _descriptionController.text.trim()
            : FieldValue.delete(),
        'quantity': int.tryParse(_quantityController.text.trim()) ??
            FieldValue.delete(),
        if (_selectedStatus != null) 'status': _selectedStatus,
        // A cleared location or date is removed, not silently kept.
        'locationId': _selectedLocationId ?? FieldValue.delete(),
        'purchaseDate': _purchaseDate ?? FieldValue.delete(),
        'warrantyExpiry': _warrantyExpiry ?? FieldValue.delete(),
        'assetNumber': _assetNumberController.text.trim().isNotEmpty
            ? _assetNumberController.text.trim()
            : FieldValue.delete(),
      };

      await catalog.updateItem(widget.item.id, updates);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Item updated successfully')),
        );
        Navigator.of(context).pop(true);
      }
    } on ItemStateException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(e.message)));
      }
    } catch (e) {
      debugPrint('Updating the item failed: $e');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not save the changes. Check your '
                'connection and try again.'),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  @override
  void dispose() {
    _nameController.dispose();
    _descriptionController.dispose();
    _quantityController.dispose();
    _assetIdController.dispose();
    _assetNumberController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _formKey,
      child: PorcelainPage(
        title: 'Edit item',
        eyebrow: widget.item.name,
        backEnabled: !_isLoading,
        bottomBar: PorcelainSubmitBar(
          label: 'Save changes',
          busy: _isLoading,
          onPressed: _saveItem,
        ),
        children: [
          PorcelainFormCard(
            title: 'Basics',
            children: [
              // Asset ID
              TextFormField(
                controller: _assetIdController,
                decoration: const InputDecoration(
                  labelText: 'Asset ID *',
                ),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Asset ID is required';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Asset Number (optional)
              TextFormField(
                controller: _assetNumberController,
                decoration: const InputDecoration(
                  labelText: 'Asset Number',
                  hintText: 'Optional asset number',
                  helperText: 'Optional: Additional asset identifier',
                ),
              ),
              const SizedBox(height: 16),

              // Name
              TextFormField(
                controller: _nameController,
                decoration: const InputDecoration(
                  labelText: 'Item Name *',
                ),
                validator: (value) {
                  if (value == null || value.trim().isEmpty) {
                    return 'Item name is required';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Description
              TextFormField(
                controller: _descriptionController,
                decoration: const InputDecoration(
                  labelText: 'Description',
                ),
                maxLines: 3,
              ),
            ],
          ),
          PorcelainFormCard(
            title: 'Where it lives',
            children: [
              // Category
              DropdownButtonFormField<String>(
                key: ValueKey('category-$_listsLoaded'),
                initialValue: _selectedCategoryId,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Category *',
                ),
                items: _menu(
                  {
                    for (final c in _categories)
                      if (c.isActive || c.id == _selectedCategoryId)
                        c.id: c.name,
                  },
                  _selectedCategoryId,
                ),
                onChanged: (value) =>
                    setState(() => _selectedCategoryId = value),
                validator: (value) {
                  if (value == null || value.isEmpty) {
                    return 'Please select a category';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Department
              DropdownButtonFormField<String>(
                key: ValueKey('department-$_listsLoaded'),
                initialValue: _selectedDepartmentId,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Department *',
                ),
                items: _menu(
                  {
                    for (final d in _departments)
                      if (d.isActive || d.id == _selectedDepartmentId)
                        d.id: d.name,
                  },
                  _selectedDepartmentId,
                ),
                onChanged: (value) =>
                    setState(() => _selectedDepartmentId = value),
                validator: (value) {
                  if (value == null || value.isEmpty) {
                    return 'Please select a department';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Location
              DropdownButtonFormField<String>(
                key: ValueKey('location-$_listsLoaded'),
                initialValue: _selectedLocationId,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Location',
                ),
                items: [
                  const DropdownMenuItem(value: null, child: Text('None')),
                  ..._menu(
                    {for (final loc in _locations) loc.id: loc.name},
                    _selectedLocationId,
                  ),
                ],
                onChanged: (value) =>
                    setState(() => _selectedLocationId = value),
              ),
              const SizedBox(height: 16),

              // Quantity
              TextFormField(
                controller: _quantityController,
                decoration: const InputDecoration(
                  labelText: 'Quantity',
                ),
                keyboardType: TextInputType.number,
                validator: (value) {
                  final text = value?.trim() ?? '';
                  if (text.isEmpty) return null;
                  final quantity = int.tryParse(text);
                  if (quantity == null || quantity < 0) {
                    return 'Enter a whole number, 0 or more';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Status
              DropdownButtonFormField<String>(
                initialValue: _selectedStatus,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Status',
                ),
                items: [
                  for (final status in ItemStatus.all)
                    DropdownMenuItem(
                      value: status,
                      child: Text(ItemStatus.label(status)),
                    ),
                  // Keep a legacy/unknown stored value selectable instead of
                  // crashing the dropdown.
                  if (_selectedStatus != null &&
                      !ItemStatus.all.contains(_selectedStatus))
                    DropdownMenuItem(
                      value: _selectedStatus,
                      child: Text(ItemStatus.label(_selectedStatus)),
                    ),
                ],
                onChanged: (value) => setState(() => _selectedStatus = value),
              ),
            ],
          ),
          PorcelainFormCard(
            title: 'Purchase',
            children: [
              PorcelainDateField(
                label: 'Purchase Date',
                value: _purchaseDate,
                onTap: () => _selectDate(context, true),
                onClear: () => setState(() => _purchaseDate = null),
              ),
              const SizedBox(height: 12),
              PorcelainDateField(
                label: 'Warranty Expiry',
                value: _warrantyExpiry,
                onTap: () => _selectDate(context, false),
                onClear: () => setState(() => _warrantyExpiry = null),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
