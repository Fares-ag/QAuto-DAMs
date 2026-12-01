import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/bulk_qr_pdf_service.dart';
import '../../services/cache_service.dart';
import '../../services/firebase_services.dart';
import '../../services/simple_pdf_download.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_form.dart';
import '../../widgets/porcelain_item_row.dart' show porcelainCount;

class BulkQrPrintScreen extends StatefulWidget {
  const BulkQrPrintScreen({super.key});

  static const String routeName = '/bulk-qr';

  @override
  State<BulkQrPrintScreen> createState() => _BulkQrPrintScreenState();
}

class _BulkQrPrintScreenState extends State<BulkQrPrintScreen> {
  bool _isGenerating = false;
  String? _statusMessage;
  String? _selectedDepartmentId;
  List<Department> _departments = [];
  Map<String, Department> _departmentById = {};
  final _cache = CacheService.instance;
  List<InventoryItem> _allItems = [];
  List<InventoryItem>? _items;
  bool _isLoadingItems = false;
  String? _loadingError;

  List<InventoryItem> get _safeItems => _items ?? const <InventoryItem>[];
  int get _totalItemCount =>
      _allItems.isNotEmpty ? _allItems.length : _safeItems.length;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadDepartments();
      _loadItems();
    });
  }

  Future<void> _loadDepartments() async {
    if (!mounted) return;
    try {
      final deptService = context.read<DepartmentService>();
      final departments =
          await deptService.listDepartments(includeInactive: false);
      if (mounted) {
        final filtered =
            _allItems.isNotEmpty ? _applyFilter(_allItems, departments) : null;
        setState(() {
          _departments = departments;
          _departmentById = {
            for (final dept in departments) dept.id: dept,
          };
          if (filtered != null) {
            _items = filtered;
          }
        });
      }
    } catch (e) {
      debugPrint('Error loading departments: $e');
    }
  }

  List<InventoryItem> _applyFilter(
    List<InventoryItem> source,
    List<Department> departments,
  ) {
    if (_selectedDepartmentId == null || _selectedDepartmentId!.isEmpty) {
      return source;
    }
    final selectedDept = departments.firstWhere(
      (d) => d.id == _selectedDepartmentId,
      orElse: () => const Department(id: '', name: ''),
    );
    if (selectedDept.id.isEmpty) {
      return source;
    }
    final deptNameUpper = selectedDept.name.toUpperCase().trim();
    return source.where((item) {
      final itemDeptId = item.departmentId.trim();
      if (itemDeptId.isEmpty) return false;
      if (itemDeptId == selectedDept.id) return true;
      final itemDeptNameUpper = itemDeptId.toUpperCase().trim();
      return itemDeptNameUpper == deptNameUpper ||
          itemDeptId == selectedDept.name;
    }).toList();
  }

  Future<void> _loadItems() async {
    if (!mounted) return;

    setState(() {
      _isLoadingItems = _allItems.isEmpty;
      _loadingError = null;
    });

    try {
      final catalog = context.read<CatalogService>();
      final deptService = context.read<DepartmentService>();

      final cached =
          _cache.get<List<InventoryItem>>(CacheKeys.items(null, null));
      if (cached != null && cached.isNotEmpty) {
        _allItems = cached;
        final departments = _departments.isNotEmpty
            ? _departments
            : await deptService.listDepartments(includeInactive: false);
        if (_departments.isEmpty && mounted) {
          setState(() {
            _departments = departments;
            _departmentById = {
              for (final dept in departments) dept.id: dept,
            };
          });
        }
        final filtered = _applyFilter(_allItems, departments);
        if (mounted) {
          setState(() {
            _items = filtered;
            _isLoadingItems = false;
          });
        }
      }

      // Load ALL items from database
      debugPrint('Loading all items from database...');
      final allItems = await catalog.listAllItems(pageSize: 1000);
      debugPrint('Loaded ${allItems.length} total items from database');

      if (!mounted) return;

      _allItems = allItems;
      _cache.set(
        CacheKeys.items(null, null),
        allItems,
        ttl: const Duration(minutes: 30),
      );
      final departments = _departments.isNotEmpty
          ? _departments
          : await deptService.listDepartments(includeInactive: false);
      if (_departments.isEmpty && mounted) {
        setState(() {
          _departments = departments;
          _departmentById = {
            for (final dept in departments) dept.id: dept,
          };
        });
      }
      final filteredItems = _applyFilter(_allItems, departments);

      if (mounted) {
        setState(() {
          _items = filteredItems;
          _isLoadingItems = false;
        });
      }
    } catch (e) {
      debugPrint('Error loading items: $e');
      if (mounted) {
        setState(() {
          _items ??= const <InventoryItem>[];
          _isLoadingItems = false;
          _loadingError = e.toString();
        });
      }
    }
  }

  Future<void> _generateAndDownload(List<InventoryItem> items) async {
    if (items.isEmpty) return;
    if (!mounted) return;

    setState(() {
      _isGenerating = true;
      _statusMessage = 'Generating PDF…';
    });

    try {
      final pdfFiles = await BulkQrPdfService.generateBulkQrPdfs(
        items,
        onProgress: (current, total) {
          if (!mounted) return;
          setState(() {
            _statusMessage = 'Processing $current of $total';
          });
        },
        pageWidthMm: 33,
        pageHeightMm: 106.68,
      );

      if (!mounted) return;

      for (var i = 0; i < pdfFiles.length; i++) {
        if (!mounted) return;
        final bytes = pdfFiles[i];
        final filename =
            'qr_labels_part_${i + 1}_of_${pdfFiles.length}_${DateTime.now().millisecondsSinceEpoch}.pdf';
        await SimplePdfDownload.downloadPdf(bytes, filename);
      }

      if (!mounted) return;
      if (!context.mounted) return;

      setState(() => _statusMessage = 'Complete!');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
              'QR PDF generated successfully! ${pdfFiles.length} file(s) downloaded.'),
          duration: const Duration(seconds: 3),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      if (!context.mounted) return;

      setState(() => _statusMessage = 'Failed: $error');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Error generating PDF: $error'),
          duration: const Duration(seconds: 5),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _isGenerating = false);
      }
    }
  }

  String _departmentLabelForItem(InventoryItem item) {
    final deptId = item.departmentId.trim();
    if (deptId.isEmpty) return 'N/A';
    final byId = _departmentById[deptId];
    if (byId != null) return byId.name;
    // Fallback: if item stores department name, return it as-is
    return deptId;
  }

  @override
  Widget build(BuildContext context) {
    final items = _safeItems;
    final ready = !_isLoadingItems && _loadingError == null && items.isNotEmpty;

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: PorcelainFormWidth(
          child: Column(
            children: [
              PorcelainTopBar(enabled: !_isGenerating),
              Expanded(
                child: ListView.builder(
                  padding: const EdgeInsets.fromLTRB(22, 18, 22, 24),
                  // Row 0 is the header (title, filter, status).
                  itemCount: (ready ? items.length : 0) + 1,
                  itemBuilder: (context, index) {
                    if (index == 0) return _buildHeader(context, ready);
                    final item = items[index - 1];
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: PorcelainCard(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 16, vertical: 14),
                        child: Row(
                          children: [
                            const PorcelainIconTile(
                                icon: Icons.qr_code_2_rounded),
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
                                    '${item.assetId} \u2022 Dept: '
                                    '${_departmentLabelForItem(item)}',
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
                  },
                ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: ready
          ? PorcelainFormWidth(
              child: PorcelainSubmitBar(
                label: 'Print ${porcelainCount(items.length)} '
                    '${items.length == 1 ? 'label' : 'labels'}',
                icon: Icons.picture_as_pdf_outlined,
                busyLabel: _statusMessage ?? 'Generating PDF\u2026',
                busy: _isGenerating,
                onPressed: () => _generateAndDownload(_safeItems),
              ),
            )
          : null,
    );
  }

  Widget _buildHeader(BuildContext context, bool ready) {
    const secondary = TextStyle(
      fontSize: 14,
      height: 1.45,
      fontWeight: FontWeight.w500,
      color: AppTheme.lightTextSecondary,
    );
    final items = _safeItems;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const PorcelainPageTitle(title: 'QR labels'),
        const SizedBox(height: 22),
        PorcelainFormCard(
          title: 'Filter by department',
          children: [
            DropdownButtonFormField<String>(
              initialValue: _selectedDepartmentId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'Department',
              ),
              items: [
                const DropdownMenuItem<String>(
                  value: null,
                  child: Text('All Departments'),
                ),
                ..._departments.map((dept) => DropdownMenuItem(
                      value: dept.id,
                      child: Text(dept.name, overflow: TextOverflow.ellipsis),
                    )),
              ],
              onChanged: (value) {
                final departments = _departments;
                setState(() {
                  _selectedDepartmentId = value;
                  _items = _applyFilter(_allItems, departments);
                });
              },
            ),
          ],
        ),
        if (_isLoadingItems)
          const Padding(
            padding: EdgeInsets.only(top: 48),
            child: Column(
              children: [
                CircularProgressIndicator(),
                SizedBox(height: 16),
                Text('Loading items...', style: secondary),
              ],
            ),
          )
        else if (_loadingError != null)
          PorcelainCard(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Error loading items',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: AppTheme.primary,
                  ),
                ),
                const SizedBox(height: 6),
                Text(_loadingError!, style: secondary),
                const SizedBox(height: 14),
                OutlinedButton.icon(
                  onPressed: _loadItems,
                  icon: const Icon(Icons.refresh),
                  label: const Text('Retry'),
                ),
              ],
            ),
          )
        else if (items.isEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 40),
            child: Text(
              _selectedDepartmentId != null
                  ? 'No items found for selected department.'
                  : 'No items found.',
              textAlign: TextAlign.center,
              style: secondary,
            ),
          )
        else ...[
          Text(
            '${items.length} items ready for QR printing.',
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.2,
              color: AppTheme.primary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            _selectedDepartmentId != null
                ? 'Showing ${items.length} of $_totalItemCount items for '
                    'selected department.'
                : 'Showing all $_totalItemCount items.',
            style: secondary,
          ),
          if (_statusMessage != null) ...[
            const SizedBox(height: 8),
            Text(
              _statusMessage!,
              style: secondary.copyWith(
                fontWeight: FontWeight.w700,
                color: AppTheme.primary,
              ),
            ),
          ],
          const SizedBox(height: 16),
        ],
      ],
    );
  }
}
