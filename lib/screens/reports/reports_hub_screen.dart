import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../widgets/permission_guard.dart';

import '../../models/firestore_models.dart';
import '../../services/asset_report_service.dart';
import '../../services/csv_export_service.dart';
import '../../services/firebase_services.dart';
import '../../services/quarterly_report_service.dart';
import '../../services/simple_pdf_download.dart';

class ReportsHubScreen extends StatefulWidget {
  const ReportsHubScreen({super.key});

  @override
  State<ReportsHubScreen> createState() => _ReportsHubScreenState();
}

class _ReportsHubScreenState extends State<ReportsHubScreen> {
  bool _isGenerating = false;
  String? _status;
  List<Department> _departments = const [];
  String? _selectedDepartmentId;
  String? _customDepartmentId;
  String? _customStatus;
  late int _quarter;
  late int _year;

  /// Years offered in the quarterly report picker (current year first).
  static const int _yearsBack = 6;

  String get _quarterLabel => 'Q$_quarter $_year';

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _quarter = ((now.month - 1) ~/ 3) + 1;
    _year = now.year;
    _loadDepartments();
  }

  Future<void> _loadDepartments() async {
    try {
      final deptService = context.read<DepartmentService>();
      final departments =
          await deptService.listDepartments(includeInactive: false);
      if (mounted) {
        setState(() => _departments = departments);
      }
    } catch (e) {
      debugPrint('Failed to load departments for reports: $e');
    }
  }

  Future<void> _generateSummaryReport(BuildContext context) async {
    setState(() {
      _isGenerating = true;
      _status = 'Preparing data…';
    });
    try {
      final catalog = context.read<CatalogService>();
      final items = await catalog.listAllItems(pageSize: 500);
      if (!mounted) return;
      setState(() => _status = 'Building PDF…');
      final pdf = await AssetReportService().buildSummaryReport(items);
      final filename =
          'asset_summary_${DateTime.now().millisecondsSinceEpoch}.pdf';
      await SimplePdfDownload.downloadPdf(pdf, filename);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Report downloaded: $filename')),
      );
    } catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to generate report: $error')),
      );
    } finally {
      if (context.mounted) {
        setState(() {
          _isGenerating = false;
          _status = null;
        });
      }
    }
  }

  Map<String, String> get _departmentNames =>
      {for (final d in _departments) d.id: d.name};

  /// Category id to name for CSV export. Falls back to raw ids on failure so
  /// a lookup problem never blocks the export itself.
  Future<Map<String, String>> _categoryNames(CatalogService catalog) async {
    try {
      final categories = await catalog.listCategories();
      return {for (final c in categories) c.id: c.name};
    } catch (e) {
      debugPrint('Failed to load categories for CSV export: $e');
      return const {};
    }
  }

  Future<void> _exportToCsv(BuildContext context) async {
    setState(() {
      _isGenerating = true;
      _status = 'Loading items…';
    });
    try {
      final catalog = context.read<CatalogService>();
      final items = await catalog.listAllItems(pageSize: 1000);

      if (items.isEmpty) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('No items to export')),
          );
        }
        return;
      }

      if (!mounted) return;
      setState(() => _status = 'Generating CSV…');
      final categoryNames = await _categoryNames(catalog);
      final filename =
          'inventory_export_${DateTime.now().millisecondsSinceEpoch}.csv';
      await CsvExportService.exportItemsToCsv(
        items,
        filename,
        categoryNames: categoryNames,
        departmentNames: _departmentNames,
      );

      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('CSV exported: $filename')),
        );
      }
    } catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to export CSV: $error')),
        );
      }
    } finally {
      if (context.mounted) {
        setState(() {
          _isGenerating = false;
          _status = null;
        });
      }
    }
  }

  Future<void> _generateDepartmentReport(BuildContext context) async {
    if (_selectedDepartmentId == null || _selectedDepartmentId!.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a department first')),
      );
      return;
    }
    setState(() {
      _isGenerating = true;
      _status = 'Loading department items…';
    });
    try {
      final catalog = context.read<CatalogService>();
      final items = await catalog.listAllItems(pageSize: 500);
      final filtered = items
          .where((item) => item.departmentId == _selectedDepartmentId)
          .toList();
      if (!context.mounted) return;
      if (filtered.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Department has no items')),
        );
      } else {
        setState(() => _status = 'Building department PDF…');
        final pdf = await AssetReportService().buildSummaryReport(filtered);
        final filename =
            'dept_${_selectedDepartmentId}_${DateTime.now().millisecondsSinceEpoch}.pdf';
        await SimplePdfDownload.downloadPdf(pdf, filename);
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Department report downloaded: $filename')),
          );
        }
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to build department report: $e')),
        );
      }
    } finally {
      if (context.mounted) {
        setState(() {
          _isGenerating = false;
          _status = null;
        });
      }
    }
  }

  Future<void> _generateQuarterlyReport(BuildContext context) async {
    // Capture the selection so a change mid-generation can't mix periods.
    final quarter = _quarter;
    final year = _year;
    final label = 'Q$quarter $year';
    setState(() {
      _isGenerating = true;
      _status = 'Loading all assets…';
    });
    try {
      final catalog = context.read<CatalogService>();
      final deptService = context.read<DepartmentService>();

      final items = await catalog.listAllItems(pageSize: 500);
      if (!context.mounted) return;
      if (QuarterlyReportService.itemsAsOfQuarterEnd(items, quarter, year)
          .isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content: Text('No assets recorded up to the end of $label')),
        );
        return;
      }
      setState(() => _status = 'Loading departments & categories…');
      final departments = await deptService.listDepartments();
      final categories = await catalog.listCategories();

      if (!mounted) return;
      setState(() => _status = 'Building $label Report…');
      final pdf = await QuarterlyReportService().buildQuarterlyReport(
        items: items,
        departments: departments,
        categories: categories,
        quarter: quarter,
        year: year,
      );
      final filename =
          'Q${quarter}_${year}_Asset_Report_${DateTime.now().millisecondsSinceEpoch}.pdf';
      await SimplePdfDownload.downloadPdf(pdf, filename);
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$label Report downloaded: $filename')),
      );
    } catch (error) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to generate quarterly report: $error')),
      );
    } finally {
      if (context.mounted) {
        setState(() {
          _isGenerating = false;
          _status = null;
        });
      }
    }
  }

  Future<void> _generateCustomReport(BuildContext context) async {
    setState(() {
      _isGenerating = true;
      _status = 'Loading items…';
    });
    try {
      final catalog = context.read<CatalogService>();
      final items = await catalog.listAllItems(pageSize: 1000);
      Iterable<InventoryItem> filtered = items;
      if (_customDepartmentId != null && _customDepartmentId!.isNotEmpty) {
        filtered =
            filtered.where((item) => item.departmentId == _customDepartmentId);
      }
      if (_customStatus != null && _customStatus!.isNotEmpty) {
        filtered = filtered.where(
            (item) => (item.status ?? '').toLowerCase() == _customStatus);
      }
      final list = filtered.toList();
      if (!context.mounted) return;
      if (list.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No items match the selected filters')),
        );
      } else {
        setState(() => _status = 'Generating custom CSV…');
        final categoryNames = await _categoryNames(catalog);
        final filename =
            'custom_report_${DateTime.now().millisecondsSinceEpoch}.csv';
        await CsvExportService.exportItemsToCsv(
          list,
          filename,
          categoryNames: categoryNames,
          departmentNames: _departmentNames,
        );
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Custom report exported: $filename')),
          );
        }
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed to export custom report: $e')),
        );
      }
    } finally {
      if (context.mounted) {
        setState(() {
          _isGenerating = false;
          _status = null;
        });
      }
    }
  }

  /// White-on-ink dropdown used for the quarterly report period.
  Widget _buildPeriodDropdown({
    required String label,
    required int value,
    required Map<int, String> items,
    required ValueChanged<int> onChanged,
  }) {
    return DropdownButtonFormField<int>(
      initialValue: value,
      isExpanded: true,
      dropdownColor: const Color(0xFF1F1F1F),
      iconEnabledColor: Colors.white,
      style: const TextStyle(color: Colors.white, fontSize: 14),
      decoration: InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(color: Color(0xFFB3B3B3)),
        isDense: true,
        enabledBorder: const OutlineInputBorder(
          borderSide: BorderSide(color: Color(0xFF737373)),
        ),
        focusedBorder: const OutlineInputBorder(
          borderSide: BorderSide(color: Colors.white),
        ),
        disabledBorder: const OutlineInputBorder(
          borderSide: BorderSide(color: Color(0xFF404040)),
        ),
      ),
      items: [
        for (final entry in items.entries)
          DropdownMenuItem<int>(value: entry.key, child: Text(entry.value)),
      ],
      onChanged: _isGenerating
          ? null
          : (selected) {
              if (selected != null) onChanged(selected);
            },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Reporting Hub')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: ListView(
          children: [
            Text(
              'Generate exportable summaries and PDF reports. Additional report types will return as we finish the migration.',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 24),

            // Quarterly Report — featured card (premium ink gradient)
            ReportsOnly(
              child: Card(
                clipBehavior: Clip.antiAlias,
                child: Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      colors: [
                        Color(0xFF0A0A0A),    // ink
                        Color(0xFF1F1F1F),    // soft graphite
                      ],
                      begin: Alignment.topLeft,
                      end: Alignment.bottomRight,
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 10, vertical: 4),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                _quarterLabel,
                                style: const TextStyle(
                                  color: Color(0xFF0A0A0A),
                                  fontSize: 12,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                            const Spacer(),
                            const Icon(Icons.auto_awesome,
                                color: Color(0xFFD4D4D4),
                                size: 20),
                          ],
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Quarterly Asset Report',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'Professional PDF with cover page, executive summary, charts, and full asset register.',
                          style: TextStyle(
                            color: Color(0xFFB3B3B3),
                            fontSize: 13,
                          ),
                        ),
                        const SizedBox(height: 16),
                        Row(
                          children: [
                            Expanded(
                              child: _buildPeriodDropdown(
                                label: 'Quarter',
                                value: _quarter,
                                items: const {
                                  1: 'Q1 (Jan – Mar)',
                                  2: 'Q2 (Apr – Jun)',
                                  3: 'Q3 (Jul – Sep)',
                                  4: 'Q4 (Oct – Dec)',
                                },
                                onChanged: (value) =>
                                    setState(() => _quarter = value),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: _buildPeriodDropdown(
                                label: 'Year',
                                value: _year,
                                items: {
                                  for (var i = 0; i < _yearsBack; i++)
                                    DateTime.now().year - i:
                                        '${DateTime.now().year - i}',
                                },
                                onChanged: (value) =>
                                    setState(() => _year = value),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          'Includes assets acquired on or before the last day of the quarter.',
                          style: TextStyle(
                            color: Color(0xFFB3B3B3),
                            fontSize: 12,
                          ),
                        ),
                        const SizedBox(height: 16),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton.icon(
                            onPressed: _isGenerating
                                ? null
                                : () => _generateQuarterlyReport(context),
                            icon: const Icon(Icons.picture_as_pdf),
                            label: Text('Generate $_quarterLabel Report'),
                            style: FilledButton.styleFrom(
                              backgroundColor: Colors.white,
                              foregroundColor: Colors.black,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),

            const SizedBox(height: 24),
            Text('Other Reports',
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            ReportsOnly(
              child: FilledButton.icon(
                onPressed: _isGenerating
                    ? null
                    : () => _generateSummaryReport(context),
                icon: const Icon(Icons.picture_as_pdf),
                label: const Text('Complete Assets Report (PDF)'),
                style: FilledButton.styleFrom(
                  backgroundColor: Colors.black,
                  foregroundColor: Colors.white,
                ),
              ),
            ),
            const SizedBox(height: 12),
            ReportsOnly(
              child: OutlinedButton.icon(
                onPressed: _isGenerating ? null : () => _exportToCsv(context),
                icon: const Icon(Icons.description_outlined),
                label: const Text('Generate Full Report (CSV)'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.black,
                  side: const BorderSide(color: Color(0xFF737373)),
                ),
              ),
            ),
            const SizedBox(height: 24),
            Text('Department Report',
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            DropdownButtonFormField<String>(
              initialValue: _selectedDepartmentId,
              decoration: const InputDecoration(
                labelText: 'Department',
                border: OutlineInputBorder(),
              ),
              items: _departments
                  .map(
                      (d) => DropdownMenuItem(value: d.id, child: Text(d.name)))
                  .toList(),
              onChanged: (value) =>
                  setState(() => _selectedDepartmentId = value),
            ),
            const SizedBox(height: 12),
            ReportsOnly(
              child: FilledButton.icon(
                onPressed: _isGenerating
                    ? null
                    : () => _generateDepartmentReport(context),
                icon: const Icon(Icons.picture_as_pdf_outlined),
                label: const Text('Generate Department PDF'),
                style: FilledButton.styleFrom(
                  backgroundColor: Colors.black,
                  foregroundColor: Colors.white,
                ),
              ),
            ),
            const SizedBox(height: 24),
            Text('Custom Report Builder',
                style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 8),
            DropdownButtonFormField<String?>(
              initialValue: _customDepartmentId,
              decoration: const InputDecoration(
                labelText: 'Department (optional)',
                border: OutlineInputBorder(),
              ),
              items: [
                const DropdownMenuItem<String?>(
                    value: null, child: Text('All departments')),
                ..._departments.map((d) => DropdownMenuItem<String?>(
                    value: d.id, child: Text(d.name))),
              ],
              onChanged: (value) => setState(() => _customDepartmentId = value),
            ),
            const SizedBox(height: 8),
            DropdownButtonFormField<String?>(
              initialValue: _customStatus,
              decoration: const InputDecoration(
                labelText: 'Status (optional)',
                border: OutlineInputBorder(),
              ),
              items: const [
                DropdownMenuItem<String?>(
                    value: null, child: Text('Any status')),
                DropdownMenuItem<String?>(
                    value: 'active', child: Text('Active')),
                DropdownMenuItem<String?>(
                    value: 'pending', child: Text('Pending')),
                DropdownMenuItem<String?>(
                    value: 'inactive', child: Text('Inactive')),
              ],
              onChanged: (value) => setState(() => _customStatus = value),
            ),
            const SizedBox(height: 12),
            ReportsOnly(
              child: OutlinedButton.icon(
                onPressed:
                    _isGenerating ? null : () => _generateCustomReport(context),
                icon: const Icon(Icons.table_view_outlined),
                label: const Text('Export Custom CSV'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.black,
                  side: const BorderSide(color: Color(0xFF737373)),
                ),
              ),
            ),
            const SizedBox(height: 24),
            if (_isGenerating) ...[
              const LinearProgressIndicator(),
              const SizedBox(height: 12),
              Text(_status ?? 'Working…'),
            ],
          ],
        ),
      ),
    );
  }
}
