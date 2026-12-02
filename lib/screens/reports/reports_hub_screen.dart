import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../widgets/permission_guard.dart';

import '../../models/firestore_models.dart';
import '../../models/item_status.dart';
import '../../services/asset_report_service.dart';
import '../../services/csv_export_service.dart';
import '../../services/firebase_services.dart';
import '../../services/name_directory.dart';
import '../../services/quarterly_report_service.dart';
import '../../services/report_filters.dart';
import '../../services/simple_pdf_download.dart';
import '../../theme/app_theme.dart';
import '../../widgets/handover_widgets.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_sections.dart';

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
      final names = await _loadNames();
      if (!mounted) return;
      setState(() => _status = 'Building PDF…');
      final pdf =
          await AssetReportService().buildSummaryReport(items, names: names);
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

  /// Names for the ids an item stores (category, department, location,
  /// assignee), including inactive departments, categories and staff: an
  /// item can still point at one. A list that fails to load leaves its
  /// values as stored, so a lookup problem never blocks the report itself.
  Future<NameDirectory> _loadNames() {
    // Called part-way through a report; the screen may have been closed.
    if (!mounted) return Future.value(NameDirectory.empty);
    return NameDirectory.load(
      catalog: context.read<CatalogService>(),
      departments: context.read<DepartmentService>(),
      staff: context.read<StaffService>(),
    );
  }

  /// The department chosen in a dropdown, or null when none is.
  Department? _departmentWithId(String? id) {
    if (id == null || id.isEmpty) return null;
    for (final department in _departments) {
      if (department.id == id) return department;
    }
    return null;
  }

  Future<void> _saveCsv(
    List<InventoryItem> items,
    String filename,
    NameDirectory names,
  ) {
    return CsvExportService.exportItemsToCsv(
      items,
      filename,
      categoryNames: names.categories,
      departmentNames: names.departments,
      locationNames: names.locations,
      assigneeNames: names.staff,
    );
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
      final names = await _loadNames();
      final filename =
          'inventory_export_${DateTime.now().millisecondsSinceEpoch}.csv';
      await _saveCsv(items, filename, names);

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
    final department = _departmentWithId(_selectedDepartmentId);
    if (department == null) {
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
      // By id or by name, as the Items screen does: older records store the
      // department's name where its id belongs.
      final filtered = ReportFilters.apply(items, department: department);
      if (!context.mounted) return;
      if (filtered.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Department has no items')),
        );
      } else {
        setState(() => _status = 'Building department PDF…');
        final names = await _loadNames();
        final pdf = await AssetReportService()
            .buildSummaryReport(filtered, names: names);
        final filename =
            'dept_${department.id}_${DateTime.now().millisecondsSinceEpoch}.pdf';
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
      final names = await _loadNames();

      if (!mounted) return;
      setState(() => _status = 'Building $label Report…');
      final pdf = await QuarterlyReportService().buildQuarterlyReport(
        items: items,
        departments: departments,
        categories: categories,
        quarter: quarter,
        year: year,
        names: names,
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
      final list = ReportFilters.apply(
        items,
        department: _departmentWithId(_customDepartmentId),
        status: _customStatus,
      );
      if (!context.mounted) return;
      if (list.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No items match the selected filters')),
        );
      } else {
        setState(() => _status = 'Generating custom CSV…');
        final names = await _loadNames();
        final filename =
            'custom_report_${DateTime.now().millisecondsSinceEpoch}.csv';
        await _saveCsv(list, filename, names);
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

  // ── UI ────────────────────────────────────────────────────────────────────

  /// Pill dropdown for the quarterly report period.
  Widget _periodDropdown({
    required int value,
    required Map<int, String> items,
    required ValueChanged<int> onChanged,
  }) {
    return PorcelainPillDropdown<int>(
      value: value,
      items: [
        for (final entry in items.entries)
          DropdownMenuItem<int>(
            value: entry.key,
            child: Text(entry.value,
                maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: _isGenerating
          ? null
          : (selected) {
              if (selected != null) onChanged(selected);
            },
    );
  }

  /// White pill button used by every report except the featured one.
  Widget _secondaryButton({
    required IconData icon,
    required String label,
    required VoidCallback onPressed,
  }) {
    return SizedBox(
      width: double.infinity,
      child: OutlinedButton.icon(
        onPressed: _isGenerating ? null : onPressed,
        icon: Icon(icon, size: 18),
        label: Text(label),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final quiet = Theme.of(context).textTheme.bodyMedium?.copyWith(
          color: AppTheme.lightTextSecondary,
          height: 1.45,
        );
    const gap = SizedBox(height: 14);

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: ListView(
              padding: EdgeInsets.fromLTRB(
                  22, 12, 22, 32 + MediaQuery.paddingOf(context).bottom),
              children: [
                const PorcelainBackHeader(title: 'Reports'),
                const SizedBox(height: 8),
                Text(
                  'PDF reports and CSV exports of the asset register.',
                  style: quiet,
                ),
                const SizedBox(height: 26),

                // Quarterly report: the featured one, and the only solid
                // black button on the page.
                ReportsOnly(
                  child: _ReportCard(
                    badge: _quarterLabel,
                    title: 'Quarterly asset report',
                    description: 'PDF with a cover page, executive summary, '
                        'charts and the full asset register.',
                    children: [
                      Row(
                        children: [
                          Expanded(
                            flex: 3,
                            child: _periodDropdown(
                              value: _quarter,
                              items: const {
                                1: 'Q1 · Jan–Mar',
                                2: 'Q2 · Apr–Jun',
                                3: 'Q3 · Jul–Sep',
                                4: 'Q4 · Oct–Dec',
                              },
                              onChanged: (value) =>
                                  setState(() => _quarter = value),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            flex: 2,
                            child: _periodDropdown(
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
                      const SizedBox(height: 10),
                      Text(
                        'Includes assets acquired on or before the last day '
                        'of the quarter.',
                        style: quiet?.copyWith(fontSize: 13),
                      ),
                      gap,
                      DecoratedBox(
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(29),
                          boxShadow:
                              _isGenerating ? null : AppTheme.shadowInk,
                        ),
                        child: FilledButton.icon(
                          onPressed: _isGenerating
                              ? null
                              : () => _generateQuarterlyReport(context),
                          style: handoverSubmitStyle(),
                          icon: const Icon(Icons.picture_as_pdf_outlined,
                              size: 20),
                          label: Text('Generate $_quarterLabel report'),
                        ),
                      ),
                    ],
                  ),
                ),
                gap,
                ReportsOnly(
                  child: _ReportCard(
                    title: 'Complete assets report',
                    description: 'A PDF summary covering every asset in the '
                        'register.',
                    children: [
                      _secondaryButton(
                        icon: Icons.picture_as_pdf_outlined,
                        label: 'Download PDF',
                        onPressed: () => _generateSummaryReport(context),
                      ),
                    ],
                  ),
                ),
                gap,
                ReportsOnly(
                  child: _ReportCard(
                    title: 'Full export',
                    description: 'Every asset as a CSV file, to open in a '
                        'spreadsheet.',
                    children: [
                      _secondaryButton(
                        icon: Icons.table_rows_outlined,
                        label: 'Export CSV',
                        onPressed: () => _exportToCsv(context),
                      ),
                    ],
                  ),
                ),
                gap,
                ReportsOnly(
                  child: _ReportCard(
                    title: 'Department report',
                    description: 'The PDF summary for one department.',
                    children: [
                      PorcelainPillDropdown<String>(
                        value: _selectedDepartmentId,
                        hint: 'Choose a department',
                        items: [
                          for (final d in _departments)
                            DropdownMenuItem<String>(
                              value: d.id,
                              child: Text(d.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis),
                            ),
                        ],
                        onChanged: (value) =>
                            setState(() => _selectedDepartmentId = value),
                      ),
                      const SizedBox(height: 10),
                      _secondaryButton(
                        icon: Icons.picture_as_pdf_outlined,
                        label: 'Download department PDF',
                        onPressed: () => _generateDepartmentReport(context),
                      ),
                    ],
                  ),
                ),
                gap,
                ReportsOnly(
                  child: _ReportCard(
                    title: 'Custom export',
                    description: 'A CSV of the assets that match a department '
                        'and a status.',
                    children: [
                      PorcelainPillDropdown<String?>(
                        value: _customDepartmentId,
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null, child: Text('All departments')),
                          for (final d in _departments)
                            DropdownMenuItem<String?>(
                              value: d.id,
                              child: Text(d.name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis),
                            ),
                        ],
                        onChanged: (value) =>
                            setState(() => _customDepartmentId = value),
                      ),
                      const SizedBox(height: 10),
                      PorcelainPillDropdown<String?>(
                        value: _customStatus,
                        items: [
                          const DropdownMenuItem<String?>(
                              value: null, child: Text('Any status')),
                          // Every real status; legacy "available" items are
                          // found under Active.
                          for (final status in ItemStatus.all)
                            DropdownMenuItem<String?>(
                              value: status,
                              child: Text(ItemStatus.label(status)),
                            ),
                        ],
                        onChanged: (value) =>
                            setState(() => _customStatus = value),
                      ),
                      const SizedBox(height: 10),
                      _secondaryButton(
                        icon: Icons.table_view_outlined,
                        label: 'Export custom CSV',
                        onPressed: () => _generateCustomReport(context),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      // Progress stays in view however far the page is scrolled.
      bottomNavigationBar: !_isGenerating
          ? null
          : Align(
              alignment: Alignment.bottomCenter,
              heightFactor: 1,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 720),
                child: SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(22, 8, 22, 16),
                    child: Semantics(
                      liveRegion: true,
                      child: PorcelainCard(
                        radius: 28,
                        padding: const EdgeInsets.fromLTRB(18, 16, 20, 16),
                        child: Row(
                          children: [
                            const HandoverButtonSpinner(),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Text(
                                _status ?? 'Working…',
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: AppTheme.primary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
    );
  }
}

/// One report: a bold name, one grey line saying what it contains, then its
/// controls and button.
class _ReportCard extends StatelessWidget {
  const _ReportCard({
    required this.title,
    required this.description,
    required this.children,
    this.badge,
  });

  final String title;
  final String description;
  final List<Widget> children;

  /// Small pill above the title (the selected period, for example).
  final String? badge;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (badge != null) ...[
            Align(
              alignment: Alignment.centerLeft,
              child: PorcelainPill(badge!),
            ),
            const SizedBox(height: 12),
          ],
          Text(
            title,
            style: const TextStyle(
              fontSize: 18,
              height: 1.25,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.4,
              color: AppTheme.primary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            description,
            style: const TextStyle(
              fontSize: 13,
              height: 1.45,
              fontWeight: FontWeight.w600,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          const SizedBox(height: 16),
          ...children,
        ],
      ),
    );
  }
}
