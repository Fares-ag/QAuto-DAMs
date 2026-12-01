import 'dart:typed_data';

import 'package:excel/excel.dart';
import 'package:flutter/services.dart' show rootBundle;

import '../models/firestore_models.dart';

/// Thrown when a workbook cannot be read as a vehicle list (no sheet, no
/// recognised header row).
class ExcelImportFormatException implements Exception {
  const ExcelImportFormatException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Outcome of parsing a vehicle workbook.
class VehicleImportParseResult {
  const VehicleImportParseResult({
    required this.items,
    required this.blankRowsSkipped,
    required this.duplicateRows,
  });

  /// Rows ready to import, in sheet order.
  final List<InventoryItem> items;

  /// Number of rows skipped because every recognised column was empty.
  final int blankRowsSkipped;

  /// One message per row skipped because its asset ID repeats an earlier row.
  final List<String> duplicateRows;
}

class ExcelVehicleImportService {
  /// Header names the importer recognises (lower-case), by column role.
  /// The first matching header wins.
  static const List<String> plateHeaders = ['plate', 'license plate'];
  static const List<String> nameHeaders = ['name', 'description'];
  static const List<String> modelHeaders = ['model'];
  static const List<String> assignedHeaders = ['assigned to', 'assigned'];
  static const List<String> valueHeaders = ['value', 'current value'];

  static Future<List<InventoryItem>> loadVehiclesFromExcelAsset(
      {String assetPath = 'assets/company cars list.xlsx'}) async {
    try {
      final bytes = (await rootBundle.load(assetPath)).buffer.asUint8List();
      return _decodeVehicles(bytes).items;
    } on Exception {
      // Try fallback uppercase extension
      final bytes =
          (await rootBundle.load('assets/company cars list.XLSX'))
              .buffer
              .asUint8List();
      return _decodeVehicles(bytes).items;
    }
  }

  static Future<List<InventoryItem>> loadFromAssetPath(String assetPath) async {
    final bytes = (await rootBundle.load(assetPath)).buffer.asUint8List();
    return _decodeVehicles(bytes).items;
  }

  static List<InventoryItem> loadFromBytes(Uint8List bytes) {
    return _decodeVehicles(bytes).items;
  }

  /// Parses [bytes] and also reports the rows that were skipped.
  ///
  /// Throws [ExcelImportFormatException] when the header row has none of the
  /// identifying columns (plate, name or model).
  static VehicleImportParseResult parseBytes(Uint8List bytes) {
    return _decodeVehicles(bytes);
  }

  static VehicleImportParseResult _decodeVehicles(Uint8List bytes) {
    final excel = Excel.decodeBytes(bytes);
    final sheet = excel.tables.values.isNotEmpty
        ? excel.tables.values.first
        : null;
    if (sheet == null || sheet.rows.isEmpty) {
      throw const ExcelImportFormatException(
          'The workbook has no sheet with data.');
    }

    final headers = sheet.rows.first
        .map((cell) => (cell?.value?.toString() ?? '').toLowerCase().trim())
        .toList();

    final plateIdx = _firstAvailable(headers, plateHeaders);
    final nameIdx = _firstAvailable(headers, nameHeaders);
    final modelIdx = _firstAvailable(headers, modelHeaders);
    final assignedIdx = _firstAvailable(headers, assignedHeaders);
    final valueIdx = _firstAvailable(headers, valueHeaders);

    // Without a plate, name or model column nothing identifies a vehicle, and
    // every row would be imported as a placeholder "Vehicle N".
    if (plateIdx == -1 && nameIdx == -1 && modelIdx == -1) {
      final found = headers.where((h) => h.isNotEmpty).join(', ');
      throw ExcelImportFormatException(
        'Unrecognised header row. The first row must contain at least one of '
        'these column headers: Plate, Name, Model. '
        'Found: ${found.isEmpty ? '(empty row)' : found}.',
      );
    }

    final List<InventoryItem> vehicles = [];
    final List<String> duplicateRows = [];
    final Set<String> seenAssetIds = <String>{};
    int blankRowsSkipped = 0;

    for (int r = 1; r < sheet.rows.length; r++) {
      final row = sheet.rows[r];
      String cell(int idx) => idx >= 0 && idx < row.length
          ? (row[idx]?.value?.toString() ?? '').trim()
          : '';

      final plate = cell(plateIdx);
      final name = cell(nameIdx);
      final model = cell(modelIdx);
      final assignedTo = cell(assignedIdx);
      final rawValue = cell(valueIdx).replaceAll(',', '');
      final currentValue = double.tryParse(rawValue);

      // Trailing/blank rows used to become placeholder "Vehicle N" items.
      if (plate.isEmpty &&
          name.isEmpty &&
          model.isEmpty &&
          assignedTo.isEmpty &&
          rawValue.isEmpty) {
        blankRowsSkipped++;
        continue;
      }

      final displayName = name.isNotEmpty
          ? name
          : (model.isNotEmpty
              ? model
              : (plate.isNotEmpty ? plate : 'Vehicle $r'));
      final assetId =
          plate.isNotEmpty ? plate : 'VEH-${r.toString().padLeft(4, '0')}';

      // Sheet row number as the user sees it (1-based, header is row 1).
      final sheetRow = r + 1;
      if (!seenAssetIds.add(assetId.toLowerCase())) {
        duplicateRows.add(
            'Row $sheetRow: asset ID "$assetId" repeats an earlier row');
        continue;
      }

      vehicles.add(
        InventoryItem(
          id: 'vehicle_$r',
          assetId: assetId,
          name: displayName,
          categoryId: 'vehicles',
          departmentId: 'fleet',
          description: model.isNotEmpty ? model : null,
          status: 'In Use',
          assignedTo: assignedTo.isEmpty ? null : assignedTo,
          customFields: {
            if (currentValue != null) 'currentValue': currentValue,
          },
          tags: plate.isNotEmpty ? [plate] : const [],
        ),
      );
    }

    return VehicleImportParseResult(
      items: vehicles,
      blankRowsSkipped: blankRowsSkipped,
      duplicateRows: duplicateRows,
    );
  }

  static int _firstAvailable(List<String> headers, List<String> keys) {
    for (final key in keys) {
      final idx = headers.indexWhere((value) => value == key);
      if (idx != -1) return idx;
    }
    return -1;
  }
}
