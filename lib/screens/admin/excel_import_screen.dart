import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:provider/provider.dart';
import '../../models/firestore_models.dart';
import '../../services/excel_vehicle_import_service.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';

class ExcelImportScreen extends StatefulWidget {
  const ExcelImportScreen({super.key});

  @override
  State<ExcelImportScreen> createState() => _ExcelImportScreenState();
}

class _ExcelImportScreenState extends State<ExcelImportScreen> {
  // Bytes + name instead of a dart:io File, so picking also works on web
  // (where PlatformFile.path is unavailable).
  Uint8List? _selectedBytes;
  String? _selectedFileName;
  bool _isImporting = false;
  String? _status;
  int _importedCount = 0;
  int _skippedCount = 0;
  int _errorCount = 0;
  List<String> _errors = [];
  List<String> _skipped = [];

  // What the selected file contains, read when it is picked so problems show
  // before anything is written. The import itself reads the file again.
  List<InventoryItem> _previewItems = const [];
  int _previewDuplicates = 0;
  int _previewBlankRows = 0;
  String? _previewError;

  bool get _hasFile => _selectedBytes != null;

  /// A file is chosen and it can be imported (it has readable rows).
  bool get _canImport =>
      _hasFile && !_isImporting && _previewError == null;

  void _readPreview(Uint8List bytes) {
    try {
      final parsed = ExcelVehicleImportService.parseBytes(bytes);
      _previewItems = parsed.items;
      _previewDuplicates = parsed.duplicateRows.length;
      _previewBlankRows = parsed.blankRowsSkipped;
      _previewError = null;
    } catch (e) {
      _previewItems = const [];
      _previewDuplicates = 0;
      _previewBlankRows = 0;
      _previewError = e.toString();
    }
  }

  void _removeFile() {
    setState(() {
      _selectedBytes = null;
      _selectedFileName = null;
      _status = null;
      _previewItems = const [];
      _previewDuplicates = 0;
      _previewBlankRows = 0;
      _previewError = null;
    });
  }

  Future<void> _pickFile() async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        // Legacy .xls is not supported by the parser.
        allowedExtensions: const ['xlsx'],
        allowMultiple: false,
        withData: true,
      );
      if (!mounted || result == null) return;

      final picked = result.files.single;
      final bytes = picked.bytes;
      if (bytes == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Could not read the selected file')),
        );
        return;
      }
      setState(() {
        _selectedBytes = bytes;
        _selectedFileName = picked.name;
        _status = null;
        _importedCount = 0;
        _skippedCount = 0;
        _errorCount = 0;
        _errors = [];
        _skipped = [];
        _readPreview(bytes);
      });
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error picking file: $e')),
        );
      }
    }
  }

  Future<void> _importFile() async {
    final bytes = _selectedBytes;
    if (bytes == null) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Please select a file first')),
        );
      }
      return;
    }

    setState(() {
      _isImporting = true;
      _status = 'Processing Excel file...';
      _importedCount = 0;
      _skippedCount = 0;
      _errorCount = 0;
      _errors = [];
      _skipped = [];
    });

    // Counted locally so the import keeps accurate totals (and keeps going)
    // even if this screen is closed part-way through.
    int imported = 0;
    final List<String> errors = [];
    final List<String> skipped = [];

    try {
      final catalog = context.read<CatalogService>();

      final parsed = ExcelVehicleImportService.parseBytes(bytes);
      skipped.addAll(parsed.duplicateRows);
      final items = parsed.items;

      if (items.isEmpty) {
        if (!mounted) return;
        setState(() {
          _isImporting = false;
          _skipped = skipped;
          _skippedCount = skipped.length;
          _status = 'No items found in file';
        });
        return;
      }

      // Skip rows whose asset ID is already in the inventory, so importing
      // the same sheet twice does not duplicate every vehicle.
      if (mounted) {
        setState(() => _status = 'Checking existing inventory...');
      }
      final existingAssetIds = (await catalog.listAllItems(pageSize: 1000))
          .map((item) => item.assetId.trim().toLowerCase())
          .toSet();

      if (mounted) {
        setState(() => _status = 'Importing ${items.length} items...');
      }

      for (int i = 0; i < items.length; i++) {
        final item = items[i];
        if (existingAssetIds.contains(item.assetId.trim().toLowerCase())) {
          skipped.add(
              '${item.assetId}: already in the inventory, not imported again');
        } else {
          try {
            await catalog.createItem(item);
            imported++;
          } catch (e) {
            debugPrint('Excel import failed for ${item.assetId}: $e');
            errors.add('${item.assetId}: $e');
          }
        }
        if (mounted) {
          setState(() {
            _importedCount = imported;
            _skippedCount = skipped.length;
            _errorCount = errors.length;
            _errors = List.of(errors);
            _skipped = List.of(skipped);
            _status = 'Processed ${i + 1}/${items.length} rows...';
          });
        }
      }

      if (mounted) {
        setState(() {
          _isImporting = false;
          _status = errors.isEmpty
              ? 'Import complete!'
              : 'Import finished with ${errors.length} errors';
        });

        final summary = StringBuffer('Imported $imported items');
        if (skipped.isNotEmpty) summary.write(', ${skipped.length} skipped');
        if (errors.isNotEmpty) summary.write(', ${errors.length} failed');
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(summary.toString()),
            duration: const Duration(seconds: 3),
          ),
        );
      }
    } catch (e) {
      debugPrint('Excel import failed: $e');
      if (mounted) {
        setState(() {
          _isImporting = false;
          _importedCount = imported;
          _status = 'Import failed: $e';
        });

        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error importing file: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    // Block back navigation while rows are being written.
    return PopScope(
      canPop: !_isImporting,
      child: _buildScaffold(context),
    );
  }

  Widget _buildScaffold(BuildContext context) {
    return AdminPage(
      title: 'Import',
      eyebrow: 'Vehicles from Excel',
      maxWidth: 760,
      body: ItemManagementOnly(
        showError: true,
        child: ListView(
          padding: adminListPadding(context),
          children: [
            _stepTitle('1', 'Choose a file'),
            _buildChooseCard(),
            const SizedBox(height: 26),
            _stepTitle('2', 'Check what will be imported'),
            _buildCheckCard(),
            const SizedBox(height: 26),
            _stepTitle('3', 'Results'),
            _buildResultsCard(),
          ],
        ),
      ),
    );
  }

  Widget _stepTitle(String number, String title) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
      child: Row(
        children: [
          Container(
            width: 26,
            height: 26,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              color: AppTheme.primary,
              shape: BoxShape.circle,
            ),
            child: Text(
              number,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w800,
                color: Colors.white,
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              title,
              style: const TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.3,
                color: AppTheme.primary,
              ),
            ),
          ),
        ],
      ),
    );
  }

  static const _muted = TextStyle(
    fontSize: 14,
    height: 1.45,
    fontWeight: FontWeight.w500,
    color: AppTheme.lightTextSecondary,
  );

  Widget _buildChooseCard() {
    return PorcelainCard(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CustomPaint(
            foregroundPainter: const _DashedRectPainter(),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
              decoration: BoxDecoration(
                color: AppTheme.lightBg,
                borderRadius: BorderRadius.circular(20),
              ),
              child: Column(
                children: [
                  const AdminIconTile(Icons.table_chart_outlined),
                  const SizedBox(height: 12),
                  Text(
                    _hasFile
                        ? (_selectedFileName ?? 'Excel file')
                        : 'An Excel file (.xlsx) with the vehicle list',
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: AppTheme.primary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    _hasFile
                        ? 'File selected'
                        : 'The first sheet is read. Legacy .xls files are '
                            'not supported.',
                    textAlign: TextAlign.center,
                    style: _muted.copyWith(fontSize: 13),
                  ),
                  const SizedBox(height: 16),
                  Wrap(
                    alignment: WrapAlignment.center,
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (_hasFile)
                        OutlinedButton.icon(
                          onPressed: _isImporting ? null : _pickFile,
                          icon: const Icon(Icons.folder_open_rounded, size: 18),
                          label: const Text('Choose another file'),
                        )
                      else
                        AdminPrimaryButton(
                          label: 'Choose .xlsx file',
                          icon: Icons.folder_open_rounded,
                          onPressed: _isImporting ? null : _pickFile,
                        ),
                      if (_hasFile)
                        TextButton(
                          onPressed: _isImporting ? null : _removeFile,
                          child: const Text('Remove file'),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCheckCard() {
    final theme = Theme.of(context);
    const columns = [
      'Plate (or License Plate): used as the Asset ID',
      'Name (or Description): item name',
      'Model: item description',
      'Assigned To (or Assigned)',
      'Value (or Current Value)',
    ];

    Widget formatHelp() {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'The first row of the first sheet must be a header row. '
            'At least one of Plate, Name or Model is required. '
            'These column headers are read:',
            style: _muted,
          ),
          const SizedBox(height: 10),
          for (final col in columns)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Padding(
                    padding: EdgeInsets.only(top: 2),
                    child: Icon(Icons.check_rounded,
                        size: 16, color: AppTheme.primary),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      col,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.primary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          const SizedBox(height: 6),
          Text(
            'Every row is imported as a vehicle: category "vehicles", '
            'department "fleet", status "In Use". Other columns are ignored. '
            'Blank rows, rows that repeat an asset ID, and asset IDs '
            'already in the inventory are skipped.',
            style: _muted.copyWith(fontSize: 13),
          ),
        ],
      );
    }

    if (!_hasFile) {
      return PorcelainCard(padding: const EdgeInsets.all(20), child: formatHelp());
    }

    final previewError = _previewError;
    if (previewError != null) {
      return PorcelainCard(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'This file cannot be imported',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: AppTheme.primary,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              previewError,
              style: TextStyle(
                fontSize: 14,
                height: 1.45,
                fontWeight: FontWeight.w600,
                color: theme.colorScheme.error,
              ),
            ),
            const SizedBox(height: 14),
            const Divider(height: 1, color: AppTheme.lightBorder),
            const SizedBox(height: 14),
            formatHelp(),
          ],
        ),
      );
    }

    return PorcelainCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CountsRow(
            counts: [
              (_previewItems.length, 'rows to import'),
              (_previewDuplicates, 'repeated IDs'),
              (_previewBlankRows, 'blank rows'),
            ],
          ),
          if (_previewItems.isNotEmpty) ...[
            const SizedBox(height: 16),
            const Divider(height: 1, color: AppTheme.lightBorder),
            for (final item in _previewItems.take(5))
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        item.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: AppTheme.primary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(
                      item.assetId,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            if (_previewItems.length > 5)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                  '\u2026and ${_previewItems.length - 5} more',
                  style: _muted.copyWith(fontSize: 13),
                ),
              ),
          ],
          const SizedBox(height: 14),
          Text(
            'Asset IDs already in the inventory are skipped during the '
            'import, so importing the same sheet twice is safe.',
            style: _muted.copyWith(fontSize: 13),
          ),
          if (_canImport && _previewItems.isNotEmpty) ...[
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerLeft,
              child: AdminPrimaryButton(
                label: 'Import ${_previewItems.length} '
                    '${_previewItems.length == 1 ? 'row' : 'rows'}',
                icon: Icons.upload_rounded,
                onPressed: _importFile,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildResultsCard() {
    final started = _isImporting || _status != null;
    if (!started) {
      return const PorcelainCard(
        padding: EdgeInsets.all(20),
        child: Text(
          'Imported, skipped and failed counts appear here once the import '
          'starts.',
          style: _muted,
        ),
      );
    }

    return PorcelainCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (_isImporting) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(3),
              child: const LinearProgressIndicator(
                minHeight: 6,
                color: AppTheme.primary,
                backgroundColor: AppTheme.lightSurfaceVariant,
              ),
            ),
            const SizedBox(height: 14),
          ],
          Text(
            _status ?? 'Ready',
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: AppTheme.primary,
            ),
          ),
          const SizedBox(height: 16),
          _CountsRow(
            counts: [
              (_importedCount, 'imported'),
              (_skippedCount, 'skipped'),
              (_errorCount, 'failed'),
            ],
          ),
          if (_skipped.isNotEmpty)
            _MessageList(
              title: 'Skipped rows (${_skipped.length})',
              messages: _skipped,
            ),
          if (_errors.isNotEmpty)
            _MessageList(
              title: 'Errors (${_errors.length})',
              messages: _errors,
            ),
        ],
      ),
    );
  }
}

/// Plain numbers side by side, each over a grey label.
class _CountsRow extends StatelessWidget {
  const _CountsRow({required this.counts});

  final List<(int, String)> counts;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final (value, label) in counts)
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$value',
                  style: const TextStyle(
                    fontSize: 28,
                    height: 1.1,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.8,
                    color: AppTheme.primary,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  label,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

/// Collapsible list of row messages (first ten shown).
class _MessageList extends StatelessWidget {
  const _MessageList({required this.title, required this.messages});

  final String title;
  final List<String> messages;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: AppTheme.lightBg,
          borderRadius: BorderRadius.circular(18),
        ),
        child: ExpansionTile(
          shape: const Border(),
          collapsedShape: const Border(),
          tilePadding: const EdgeInsets.symmetric(horizontal: 16),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          iconColor: AppTheme.primary,
          collapsedIconColor: AppTheme.lightTextSecondary,
          title: Text(
            title,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w800,
              color: AppTheme.primary,
            ),
          ),
          children: [
            for (final message in messages.take(10))
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  message,
                  style: const TextStyle(
                    fontSize: 13,
                    height: 1.4,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              ),
            if (messages.length > 10)
              Text(
                '\u2026and ${messages.length - 10} more',
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.lightTextSecondary,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Dashed rounded outline for the file drop area.
class _DashedRectPainter extends CustomPainter {
  const _DashedRectPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppTheme.lightBorderStrong
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;
    final path = Path()
      ..addRRect(RRect.fromRectAndRadius(
          Offset.zero & size, const Radius.circular(20)));
    const dash = 7.0;
    const gap = 5.0;
    for (final metric in path.computeMetrics()) {
      var distance = 0.0;
      while (distance < metric.length) {
        canvas.drawPath(
            metric.extractPath(distance, distance + dash), paint);
        distance += dash + gap;
      }
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
