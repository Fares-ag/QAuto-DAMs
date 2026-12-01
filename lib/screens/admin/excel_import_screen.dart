import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:provider/provider.dart';
import '../../widgets/permission_guard.dart';

import '../../services/excel_vehicle_import_service.dart';
import '../../services/firebase_services.dart';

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

  bool get _hasFile => _selectedBytes != null;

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
    return Scaffold(
      appBar: AppBar(
        title: const Text('Import from Excel'),
        actions: [
          ItemManagementOnly(
            child: (_hasFile && !_isImporting)
                ? IconButton(
                    icon: const Icon(Icons.upload),
                    tooltip: 'Import',
                    onPressed: _importFile,
                  )
                : const SizedBox.shrink(),
          ),
        ],
      ),
      body: ItemManagementOnly(
        showError: true,
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Import Vehicles from Excel',
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Select an Excel file (.xlsx) with the vehicle list to import into the inventory.',
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                      const SizedBox(height: 16),
                      OutlinedButton.icon(
                        onPressed: _isImporting ? null : _pickFile,
                        icon: const Icon(Icons.folder_open),
                        label: const Text('Select Excel File'),
                      ),
                      if (_hasFile) ...[
                        const SizedBox(height: 16),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: Theme.of(context).colorScheme.surfaceContainerHighest,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: Theme.of(context).colorScheme.outline),
                          ),
                          child: Row(
                            children: [
                              Icon(Icons.check_circle, color: Theme.of(context).colorScheme.primary),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'File selected',
                                      style: Theme.of(context).textTheme.titleSmall,
                                    ),
                                    Text(
                                      _selectedFileName ?? 'Excel file',
                                      style: Theme.of(context).textTheme.bodySmall,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close),
                                tooltip: 'Remove file',
                                onPressed: _isImporting
                                    ? null
                                    : () {
                                        setState(() {
                                          _selectedBytes = null;
                                          _selectedFileName = null;
                                          _status = null;
                                        });
                                      },
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              if (_isImporting || _status != null) ...[
                const SizedBox(height: 16),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (_isImporting) ...[
                          const LinearProgressIndicator(),
                          const SizedBox(height: 12),
                        ],
                        Text(
                          _status ?? 'Ready',
                          style: Theme.of(context).textTheme.bodyLarge,
                        ),
                        if (_importedCount > 0 ||
                            _skippedCount > 0 ||
                            _errorCount > 0) ...[
                          const SizedBox(height: 12),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (_importedCount > 0)
                                Chip(
                                  label: Text('✓ $_importedCount imported'),
                                  backgroundColor: Theme.of(context).colorScheme.primaryContainer,
                                ),
                              if (_skippedCount > 0)
                                Chip(
                                  label: Text('$_skippedCount skipped'),
                                  backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
                                ),
                              if (_errorCount > 0)
                                Chip(
                                  label: Text('✗ $_errorCount errors'),
                                  backgroundColor: Theme.of(context).colorScheme.errorContainer,
                                ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
              if (_skipped.isNotEmpty) ...[
                const SizedBox(height: 16),
                Card(
                  child: ExpansionTile(
                    title: Text('Skipped rows (${_skipped.length})'),
                    leading: const Icon(Icons.info_outline),
                    children: [
                      Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            for (final message in _skipped.take(10))
                              Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: Text(
                                  message,
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ),
                            if (_skipped.length > 10)
                              Text(
                                '…and ${_skipped.length - 10} more',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              if (_errors.isNotEmpty) ...[
                const SizedBox(height: 16),
                Card(
                  color: Theme.of(context).colorScheme.errorContainer,
                  child: ExpansionTile(
                    title: Text('Errors (${_errors.length})'),
                    leading: Icon(Icons.error_outline, color: Theme.of(context).colorScheme.error),
                    children: [
                      Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: _errors.take(10).map((error) {
                            return Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: Text(
                                error,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 24),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Excel File Format',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'The first row of the first sheet must be a header row. '
                        'At least one of Plate, Name or Model is required. '
                        'These column headers are read:',
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                      const SizedBox(height: 8),
                      ...const [
                        'Plate (or License Plate): used as the Asset ID',
                        'Name (or Description): item name',
                        'Model: item description',
                        'Assigned To (or Assigned)',
                        'Value (or Current Value)',
                      ].map((col) => Padding(
                            padding: const EdgeInsets.only(left: 16, bottom: 4),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Icon(Icons.check, size: 16, color: Theme.of(context).colorScheme.primary),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(col, style: Theme.of(context).textTheme.bodySmall),
                                ),
                              ],
                            ),
                          )),
                      const SizedBox(height: 8),
                      Text(
                        'Every row is imported as a vehicle: category "vehicles", '
                        'department "fleet", status "In Use". Other columns are ignored. '
                        'Blank rows, rows that repeat an asset ID, and asset IDs '
                        'already in the inventory are skipped.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

