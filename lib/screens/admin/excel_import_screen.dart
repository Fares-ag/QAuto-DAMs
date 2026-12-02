import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:file_picker/file_picker.dart';
import 'package:provider/provider.dart';
import '../../models/firestore_models.dart';
import '../../services/excel_vehicle_import_service.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../utils/network_utils.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_sections.dart';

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
  List<ParsedVehicle> _previewItems = const [];
  int _previewDuplicates = 0;
  int _previewBlankRows = 0;
  List<String> _previewUnreadValues = const [];
  String? _previewError;

  // Where the vehicles go. Chosen from the real lists, so every imported row
  // carries document ids the rest of the app can match.
  List<Department> _departments = const [];
  List<Category> _categories = const [];
  bool _loadingLists = true;
  bool _listsFailed = false;
  String? _departmentId;
  String? _categoryId;

  bool get _hasFile => _selectedBytes != null;

  bool get _mappingChosen => _departmentId != null && _categoryId != null;

  /// A file is chosen and it can be imported (it has readable rows).
  bool get _canImport =>
      _hasFile && !_isImporting && _previewError == null;

  @override
  void initState() {
    super.initState();
    _loadLists();
  }

  /// Loads the active departments and categories and preselects "Fleet" and
  /// "Vehicles" when they exist.
  Future<void> _loadLists() async {
    final departmentService = context.read<DepartmentService>();
    final catalog = context.read<CatalogService>();
    try {
      final departments =
          await departmentService.listDepartments(includeInactive: false);
      final categories = await catalog.listCategories(includeInactive: false);
      if (!mounted) return;
      int byName(String a, String b) =>
          a.toLowerCase().compareTo(b.toLowerCase());
      setState(() {
        _departments = List.of(departments)
          ..sort((a, b) => byName(a.name, b.name));
        _categories = List.of(categories)
          ..sort((a, b) => byName(a.name, b.name));
        _loadingLists = false;
        _listsFailed = false;
        _departmentId ??= ExcelVehicleImportService.idForName(
            {for (final d in _departments) d.id: d.name}, 'Fleet');
        _categoryId ??= ExcelVehicleImportService.idForName(
            {for (final c in _categories) c.id: c.name}, 'Vehicles');
      });
    } catch (e) {
      debugPrint('Excel import: could not load departments/categories: $e');
      if (!mounted) return;
      setState(() {
        _loadingLists = false;
        _listsFailed = true;
      });
    }
  }

  void _readPreview(Uint8List bytes) {
    try {
      final parsed = ExcelVehicleImportService.parseBytes(bytes);
      _previewItems = parsed.rows;
      _previewDuplicates = parsed.duplicateRows.length;
      _previewBlankRows = parsed.blankRowsSkipped;
      _previewUnreadValues = parsed.unreadValues;
      _previewError = null;
    } catch (e) {
      _previewItems = const [];
      _previewDuplicates = 0;
      _previewBlankRows = 0;
      _previewUnreadValues = const [];
      _previewError = _fileProblem(e);
    }
  }

  /// What is wrong with the file, in words meant for the person importing.
  /// Anything that is not one of the importer's own messages (a failure
  /// inside the spreadsheet reader, say) becomes the plain "could not be
  /// read" message instead of raw error text.
  static String _fileProblem(Object error) {
    return error is ExcelImportFormatException
        ? error.message
        : ExcelVehicleImportService.unreadableFileMessage;
  }

  void _removeFile() {
    setState(() {
      _selectedBytes = null;
      _selectedFileName = null;
      _status = null;
      _previewItems = const [];
      _previewDuplicates = 0;
      _previewBlankRows = 0;
      _previewUnreadValues = const [];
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

    final departmentId = _departmentId;
    final categoryId = _categoryId;
    if (departmentId == null || categoryId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text('Choose a department and a category first')),
      );
      return;
    }

    final catalog = context.read<CatalogService>();
    final messenger = ScaffoldMessenger.of(context);

    setState(() {
      _isImporting = true;
      _status = 'Checking the connection...';
      _importedCount = 0;
      _skippedCount = 0;
      _errorCount = 0;
      _errors = [];
      _skipped = [];
    });

    // Offline, a write is only held in memory and would be counted as
    // imported although nothing reached the inventory. Refuse instead.
    if (!await NetworkUtils.hasInternetConnection()) {
      if (!mounted) return;
      setState(() {
        _isImporting = false;
        _status = 'Nothing was imported: this device is offline. Connect to '
            'the internet and try again.';
      });
      messenger.showSnackBar(
        const SnackBar(
          content: Text('You are offline. Connect to the internet and try '
              'again. Nothing was imported.'),
        ),
      );
      return;
    }

    // Counted locally so the import keeps accurate totals (and keeps going)
    // even if this screen is closed part-way through.
    int imported = 0;
    final List<String> errors = [];
    final List<String> skipped = [];

    try {
      if (mounted) setState(() => _status = 'Reading the file...');
      final parsed = ExcelVehicleImportService.parseBytes(bytes);

      // Rows whose asset ID is already in the inventory are skipped, so
      // importing the same sheet twice does not duplicate plated vehicles.
      // Rows without a plate are numbered after the highest VEH number the
      // inventory holds.
      if (mounted) {
        setState(() => _status = 'Checking existing inventory...');
      }
      final existingAssetIds = (await catalog.listAllItems(pageSize: 1000))
          .map((item) => item.assetId)
          .toList();
      final plan = ExcelVehicleImportService.planImport(parsed, existingAssetIds);
      skipped.addAll(plan.skipped.map((row) => row.message));
      final rows = plan.toImport;

      if (rows.isEmpty) {
        if (!mounted) return;
        setState(() {
          _isImporting = false;
          _skipped = skipped;
          _skippedCount = skipped.length;
          _status = skipped.isEmpty
              ? 'No vehicles found in the file'
              : 'Nothing to import: every row was skipped';
        });
        return;
      }

      if (mounted) {
        setState(() {
          _skipped = List.of(skipped);
          _skippedCount = skipped.length;
          _status = 'Importing ${rows.length} '
              '${rows.length == 1 ? 'row' : 'rows'}...';
        });
      }

      // Sheet row at which the connection was found to be gone, if it was.
      int? stoppedAtRow;
      for (int i = 0; i < rows.length; i++) {
        final row = rows[i];
        // Checked before every row, not only at the start: a row written
        // after the connection drops would be queued and counted as done.
        if (!await NetworkUtils.hasInternetConnection()) {
          stoppedAtRow = row.sheetRow;
          break;
        }
        try {
          await catalog.createItem(row.toItem(
            categoryId: categoryId,
            departmentId: departmentId,
          ));
          imported++;
        } catch (e) {
          debugPrint('Excel import failed for ${row.assetId}: $e');
          errors.add('Row ${row.sheetRow} (${row.assetId}): '
              '${_rowFailureReason(e)}');
        }
        if (mounted) {
          setState(() {
            _importedCount = imported;
            _errorCount = errors.length;
            _errors = List.of(errors);
            _status = 'Processed ${i + 1}/${rows.length} rows...';
          });
        }
      }

      final String status;
      if (stoppedAtRow != null) {
        status = 'Stopped: the connection was lost. $imported of '
            '${rows.length} rows were imported; sheet row $stoppedAtRow and '
            'the rows after it were not. Reconnect and import the file '
            'again. Rows with a plate that are already in the inventory are '
            'skipped; rows without a plate that were already imported must '
            'be removed from the sheet first, or they will be added twice.';
      } else if (errors.isEmpty) {
        status = 'Import complete';
      } else {
        status = 'Import finished with ${errors.length} '
            '${errors.length == 1 ? 'row' : 'rows'} that failed';
      }

      if (mounted) {
        setState(() {
          _isImporting = false;
          _importedCount = imported;
          _status = status;
        });

        final summary = StringBuffer(stoppedAtRow != null
            ? 'Connection lost. Imported $imported of ${rows.length} rows'
            : 'Imported $imported ${imported == 1 ? 'row' : 'rows'}');
        if (skipped.isNotEmpty) summary.write(', ${skipped.length} skipped');
        if (errors.isNotEmpty) summary.write(', ${errors.length} failed');
        messenger.showSnackBar(
          SnackBar(
            content: Text(summary.toString()),
            duration: const Duration(seconds: 3),
          ),
        );
      }
    } catch (e) {
      debugPrint('Excel import failed: $e');
      if (mounted) {
        final reason = e is ExcelImportFormatException
            ? e.message
            : NetworkUtils.isNetworkError(e)
                ? 'The inventory could not be reached. Check your internet '
                    'connection and try again.'
                : 'Something went wrong. Please try again.';
        setState(() {
          _isImporting = false;
          _importedCount = imported;
          _status = imported == 0
              ? 'Nothing was imported. $reason'
              : 'Import stopped after $imported '
                  '${imported == 1 ? 'row' : 'rows'}. $reason';
        });

        messenger.showSnackBar(
          SnackBar(content: Text('The import did not finish. $reason')),
        );
      }
    }
  }

  /// Why one row was not saved, in plain words.
  static String _rowFailureReason(Object error) {
    // The service's own message, for example "Asset ID "X" is already in
    // use."
    if (error is ItemStateException) return error.toString();
    final text = error.toString().toLowerCase();
    if (text.contains('permission')) {
      return 'you do not have permission to add items';
    }
    if (NetworkUtils.isNetworkError(error)) {
      return 'the inventory could not be reached';
    }
    return 'could not be saved';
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
            _stepTitle('2', 'Choose where the vehicles go'),
            _buildMappingCard(),
            const SizedBox(height: 26),
            _stepTitle('3', 'Check what will be imported'),
            _buildCheckCard(),
            const SizedBox(height: 26),
            _stepTitle('4', 'Results'),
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

  /// The department and category every imported row is given.
  Widget _buildMappingCard() {
    if (_loadingLists) {
      return const PorcelainCard(
        padding: EdgeInsets.all(20),
        child: Text('Loading departments and categories...', style: _muted),
      );
    }
    if (_listsFailed) {
      return PorcelainCard(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'The departments and categories could not be loaded, so the '
              'import cannot start. Check your internet connection and try '
              'again.',
              style: _muted,
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              onPressed: () {
                setState(() {
                  _loadingLists = true;
                  _listsFailed = false;
                });
                _loadLists();
              },
              icon: const Icon(Icons.refresh_rounded, size: 18),
              label: const Text('Try again'),
            ),
          ],
        ),
      );
    }

    final missing = [
      if (_departments.isEmpty) 'department',
      if (_categories.isEmpty) 'category',
    ];

    return PorcelainCard(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Every imported row is given this department and this category.',
            style: _muted,
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Department',
            child: PorcelainPillDropdown<String>(
              value: _departmentId,
              hint: 'Choose a department',
              items: [
                for (final d in _departments)
                  DropdownMenuItem<String>(
                    value: d.id,
                    child: Text(d.name,
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
              ],
              onChanged: _isImporting
                  ? null
                  : (value) => setState(() => _departmentId = value),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Category',
            child: PorcelainPillDropdown<String>(
              value: _categoryId,
              hint: 'Choose a category',
              items: [
                for (final c in _categories)
                  DropdownMenuItem<String>(
                    value: c.id,
                    child: Text(c.name,
                        maxLines: 1, overflow: TextOverflow.ellipsis),
                  ),
              ],
              onChanged: _isImporting
                  ? null
                  : (value) => setState(() => _categoryId = value),
            ),
          ),
          if (missing.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              'There is no active ${missing.join(' or ')} yet. Add one '
              'before importing.',
              style: _muted.copyWith(fontSize: 13),
            ),
          ],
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
            'Every row is imported as an active item in the department and '
            'category chosen in step 2. The Value is saved as the item\'s '
            'current value; amounts such as "85,000" or "QAR 85,000" are '
            'read as numbers. Other columns are ignored. A row without a '
            'plate is given the next free VEH number. Blank rows, rows that '
            'repeat a plate, and plates already in the inventory are '
            'skipped.',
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
                      // A row without a plate gets its VEH number when the
                      // import runs, once the inventory has been read.
                      item.plate == null ? 'New VEH number' : item.assetId,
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
          if (_previewUnreadValues.isNotEmpty)
            _MessageList(
              title: 'Values that are not numbers '
                  '(${_previewUnreadValues.length})',
              messages: _previewUnreadValues,
            ),
          const SizedBox(height: 14),
          Text(
            'Plates already in the inventory are skipped during the import, '
            'so importing the same sheet twice does not duplicate them. '
            'Rows without a plate cannot be recognised again: they are '
            'added as new items every time the sheet is imported.',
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
                // Blocked until both a department and a category are chosen.
                onPressed: _mappingChosen ? _importFile : null,
              ),
            ),
            if (!_mappingChosen) ...[
              const SizedBox(height: 8),
              Text(
                'Choose a department and a category in step 2 first.',
                style: _muted.copyWith(fontSize: 13),
              ),
            ],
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
