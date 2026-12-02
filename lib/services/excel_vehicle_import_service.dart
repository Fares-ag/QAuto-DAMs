import 'dart:typed_data';

import 'package:excel/excel.dart';

import '../models/firestore_models.dart';
import '../models/item_status.dart';

/// Thrown when a workbook cannot be read as a vehicle list (unreadable file,
/// no sheet, no recognised header row). [message] is written for the person
/// importing and can be shown as it is.
class ExcelImportFormatException implements Exception {
  const ExcelImportFormatException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// One spreadsheet row that describes a vehicle.
///
/// Same shape as the admin portal's `ParsedVehicle`
/// (admin-portal/src/features/import/parse.ts). It does not say which
/// department or category the vehicle goes in: the person importing chooses
/// those, see [toItem].
class ParsedVehicle {
  const ParsedVehicle({
    required this.sheetRow,
    required this.assetId,
    required this.name,
    this.plate,
    this.model,
    this.assignedTo,
    this.currentValue,
  });

  /// Row number as the user sees it in the sheet (the header is row 1).
  final int sheetRow;

  /// The plate, or a "VEH-0003" placeholder when the row has none. The
  /// placeholder is provisional until [ExcelVehicleImportService.planImport]
  /// numbers it against the inventory.
  final String assetId;
  final String name;
  final String? plate;
  final String? model;
  final String? assignedTo;
  final double? currentValue;

  ParsedVehicle withAssetId(String newAssetId) => ParsedVehicle(
        sheetRow: sheetRow,
        assetId: newAssetId,
        name: name,
        plate: plate,
        model: model,
        assignedTo: assignedTo,
        currentValue: currentValue,
      );

  /// The item this row is saved as. [categoryId] and [departmentId] are
  /// document ids chosen by the person importing.
  InventoryItem toItem({
    required String categoryId,
    required String departmentId,
  }) {
    final value = currentValue;
    final plateTag = plate;
    return InventoryItem(
      // Replaced by the new document's id when the item is created.
      id: 'vehicle_$sheetRow',
      assetId: assetId,
      name: name,
      categoryId: categoryId,
      departmentId: departmentId,
      description: model,
      status: ItemStatus.active,
      assignedTo: assignedTo,
      // The sheet's "value" is what the vehicle is worth now, which is the
      // finance field customFields.currentValue, not the purchase price.
      customFields: value == null ? null : {'currentValue': value},
      tags: plateTag == null ? const [] : [plateTag],
      isAvailable: true,
      isTagged: false,
      isWrittenOff: false,
    );
  }
}

/// A row that is left out of the import, with the reason in words.
class SkippedVehicleRow {
  const SkippedVehicleRow({
    required this.sheetRow,
    required this.assetId,
    required this.message,
  });

  final int sheetRow;
  final String assetId;
  final String message;
}

/// Outcome of parsing a vehicle workbook.
class VehicleImportParseResult {
  const VehicleImportParseResult({
    required this.rows,
    required this.blankRowsSkipped,
    required this.duplicates,
    this.unreadValues = const [],
  });

  /// Rows ready to import, in sheet order.
  final List<ParsedVehicle> rows;

  /// Number of rows skipped because every recognised column was empty.
  final int blankRowsSkipped;

  /// Rows skipped because their asset ID repeats an earlier row.
  final List<SkippedVehicleRow> duplicates;

  /// One message per row whose Value cell has text that is not a number. The
  /// row is still imported, without a value.
  final List<String> unreadValues;

  /// One message per row skipped because its asset ID repeats an earlier row.
  List<String> get duplicateRows => [for (final d in duplicates) d.message];
}

/// What an import will do, worked out before anything is written.
class VehicleImportPlan {
  const VehicleImportPlan({
    required this.toImport,
    required this.skipped,
    required this.blankRowsSkipped,
  });

  /// Rows that will be written, in sheet order, with their final asset IDs.
  final List<ParsedVehicle> toImport;

  /// Rows left out (already in the inventory, or repeated within the file),
  /// in sheet order.
  final List<SkippedVehicleRow> skipped;
  final int blankRowsSkipped;
}

class ExcelVehicleImportService {
  /// Header names the importer recognises (lower-case), by column role.
  /// The first matching header wins.
  static const List<String> plateHeaders = ['plate', 'license plate'];
  static const List<String> nameHeaders = ['name', 'description'];
  static const List<String> modelHeaders = ['model'];
  static const List<String> assignedHeaders = ['assigned to', 'assigned'];
  static const List<String> valueHeaders = ['value', 'current value'];

  /// Shown when the file itself cannot be opened as a workbook. The `excel`
  /// package fails on some valid .xlsx files that were not saved by Excel;
  /// saving the file again from Excel fixes them.
  static const String unreadableFileMessage =
      'This file could not be read. Open it in Excel, save it again as '
      '.xlsx and try again.';

  /// Parses [bytes] and also reports the rows that were skipped.
  ///
  /// Throws [ExcelImportFormatException] when the file cannot be read, or
  /// when its header row has none of the identifying columns (plate, name or
  /// model).
  static VehicleImportParseResult parseBytes(Uint8List bytes) {
    return parseRows(_readFirstSheet(bytes));
  }

  /// The first sheet as trimmed cell text, row by row.
  static List<List<String>> _readFirstSheet(Uint8List bytes) {
    try {
      final excel = Excel.decodeBytes(bytes);
      if (excel.tables.values.isEmpty) return const [];
      final sheet = excel.tables.values.first;
      return [
        for (final row in sheet.rows)
          [for (final cell in row) (cell?.value?.toString() ?? '').trim()],
      ];
    } catch (_) {
      // The package throws errors as well as exceptions (a null check deep
      // in its parser, a bad zip): none of them mean anything to the user.
      throw const ExcelImportFormatException(unreadableFileMessage);
    }
  }

  /// Turns the first sheet's rows (row 0 is the header) into vehicles.
  ///
  /// Throws [ExcelImportFormatException] when the sheet is empty or its
  /// header row has none of the identifying columns (plate, name or model).
  static VehicleImportParseResult parseRows(List<List<String>> sheet) {
    if (sheet.isEmpty) {
      throw const ExcelImportFormatException(
          'The workbook has no sheet with data.');
    }

    final headers =
        sheet.first.map((cell) => cell.toLowerCase().trim()).toList();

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

    final List<ParsedVehicle> vehicles = [];
    final List<SkippedVehicleRow> duplicates = [];
    final List<String> unreadValues = [];
    final Set<String> seenAssetIds = <String>{};
    int blankRowsSkipped = 0;

    for (int r = 1; r < sheet.length; r++) {
      final row = sheet[r];
      String cell(int idx) =>
          idx >= 0 && idx < row.length ? row[idx].trim() : '';

      final plate = cell(plateIdx);
      final name = cell(nameIdx);
      final model = cell(modelIdx);
      final assignedTo = cell(assignedIdx);
      final rawValue = cell(valueIdx);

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
      final assetId = plate.isNotEmpty ? plate : _placeholderId(r);

      // Sheet row number as the user sees it (1-based, header is row 1).
      final sheetRow = r + 1;
      // Only a plate can repeat. A row without one has just a provisional
      // number, which must not clash with a plate that happens to read
      // "VEH-0004" (planImport gives it a free number).
      if (plate.isNotEmpty && !seenAssetIds.add(assetId.toLowerCase())) {
        duplicates.add(SkippedVehicleRow(
          sheetRow: sheetRow,
          assetId: assetId,
          message: 'Row $sheetRow: asset ID "$assetId" repeats an earlier row',
        ));
        continue;
      }

      final currentValue = parseAmount(rawValue);
      if (currentValue == null && rawValue.isNotEmpty) {
        unreadValues.add('Row $sheetRow: value "$rawValue" is not a number, '
            'so the row is imported without a value');
      }

      vehicles.add(ParsedVehicle(
        sheetRow: sheetRow,
        assetId: assetId,
        name: displayName,
        plate: plate.isEmpty ? null : plate,
        model: model.isEmpty ? null : model,
        assignedTo: assignedTo.isEmpty ? null : assignedTo,
        currentValue: currentValue,
      ));
    }

    return VehicleImportParseResult(
      rows: vehicles,
      blankRowsSkipped: blankRowsSkipped,
      duplicates: duplicates,
      unreadValues: unreadValues,
    );
  }

  // ── Amounts ───────────────────────────────────────────────────────────────

  /// Every kind of space people (and spreadsheets) put inside an amount.
  static final RegExp _anySpace = RegExp('[\\s    ]+');

  /// Currency text: a word in Latin or Arabic letters (dots allowed inside,
  /// as in "Q.R."), or one currency symbol.
  static const String _currencyWord =
      '[A-Za-zء-ي][A-Za-zء-ي.]*|[\$€£¥₹﷼]';

  /// An amount with optional currency text before or after it and an
  /// optional sign. Digits may be grouped in threes with commas or spaces.
  static final RegExp _amount = RegExp(
    '^([+-])? ?($_currencyWord)? ?([+-])? ?'
    r'((?:\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+|\d+)(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)'
    ' ?($_currencyWord)?\$',
  );

  /// Words after a number that scale it ("85k", "1.2 million"). Reading
  /// those as currency text would silently store a value a thousand times
  /// too small, so they are not read at all.
  static const Set<String> _multiplierWords = {
    'k',
    'm',
    'mn',
    'mil',
    'mio',
    'bn',
    'thousand',
    'million',
    'billion',
    'lakh',
    'crore',
  };

  /// Reads an amount the way people type it: "85000", "85,000", "85 000",
  /// "QAR 85,000.50", "85,000 QAR", "$1,200". Returns null when [text] is
  /// empty or is not an amount (for example "N/A", "85,5" or "85k").
  static double? parseAmount(String text) {
    final cleaned = text.replaceAll(_anySpace, ' ').trim();
    if (cleaned.isEmpty) return null;
    final match = _amount.firstMatch(cleaned);
    if (match == null) return null;

    for (final word in [match.group(2), match.group(5)]) {
      if (word == null) continue;
      if (_multiplierWords.contains(word.replaceAll('.', '').toLowerCase())) {
        return null;
      }
    }
    final signBefore = match.group(1);
    final signAfter = match.group(3);
    if (signBefore != null && signAfter != null) return null;

    final digits = match.group(4)!.replaceAll(RegExp('[ ,]'), '');
    final parsed = double.tryParse(digits);
    if (parsed == null || !parsed.isFinite) return null;
    return (signBefore ?? signAfter) == '-' ? -parsed : parsed;
  }

  // ── Planning ──────────────────────────────────────────────────────────────

  /// The asset ID a row without a plate is given: "VEH-0003".
  static final RegExp _placeholderPattern =
      RegExp(r'^VEH-(\d+)$', caseSensitive: false);

  static String _placeholderId(int number) =>
      'VEH-${number.toString().padLeft(4, '0')}';

  static int? _placeholderNumber(String assetId) {
    final match = _placeholderPattern.firstMatch(assetId.trim());
    return match == null ? null : int.tryParse(match.group(1)!);
  }

  /// Gives the rows without a plate their final asset IDs.
  ///
  /// The parser numbers them by sheet row ("VEH-0003" for the third row), so
  /// a second workbook would produce the same IDs as the first and its rows
  /// would be skipped as "already in the inventory". Here they are numbered
  /// in sheet order instead, starting after the highest VEH number the
  /// inventory already holds, and never reusing a number a plated row in
  /// this file uses. Port of the admin portal's `numberPlaceholderIds`.
  static List<ParsedVehicle> numberPlaceholderIds(
    List<ParsedVehicle> rows,
    Iterable<String> existingAssetIds,
  ) {
    bool isPlaceholder(ParsedVehicle row) =>
        row.plate == null && _placeholderNumber(row.assetId) != null;

    final taken = <int>{};
    var highest = 0;
    for (final assetId in existingAssetIds) {
      final number = _placeholderNumber(assetId);
      if (number != null) {
        taken.add(number);
        if (number > highest) highest = number;
      }
    }
    for (final row in rows) {
      final number = isPlaceholder(row) ? null : _placeholderNumber(row.assetId);
      if (number != null) taken.add(number);
    }

    var next = highest + 1;
    final numbered = <ParsedVehicle>[];
    for (final row in rows) {
      if (!isPlaceholder(row)) {
        numbered.add(row);
        continue;
      }
      while (taken.contains(next)) {
        next++;
      }
      numbered.add(row.withAssetId(_placeholderId(next)));
      next++;
    }
    return numbered;
  }

  /// Splits the parsed rows into those to import and those to skip.
  ///
  /// [existingAssetIds] are the asset IDs already in the inventory; matching
  /// ignores case. Rows without a plate get their asset IDs here (see
  /// [numberPlaceholderIds]). Port of the admin portal's `planImport`.
  static VehicleImportPlan planImport(
    VehicleImportParseResult parsed,
    Iterable<String> existingAssetIds,
  ) {
    final existingIds = existingAssetIds.toList();
    final existing = {for (final id in existingIds) id.trim().toLowerCase()};

    final toImport = <ParsedVehicle>[];
    final skipped = <SkippedVehicleRow>[...parsed.duplicates];

    for (final row in numberPlaceholderIds(parsed.rows, existingIds)) {
      if (existing.contains(row.assetId.trim().toLowerCase())) {
        skipped.add(SkippedVehicleRow(
          sheetRow: row.sheetRow,
          assetId: row.assetId,
          message: 'Row ${row.sheetRow}: asset ID "${row.assetId}" is already '
              'in the inventory',
        ));
      } else {
        toImport.add(row);
      }
    }

    skipped.sort((a, b) => a.sheetRow.compareTo(b.sheetRow));
    return VehicleImportPlan(
      toImport: toImport,
      skipped: skipped,
      blankRowsSkipped: parsed.blankRowsSkipped,
    );
  }

  /// The id whose name is [wanted] (ignoring case and outer spaces), or null.
  /// Used to preselect the "Fleet" department and the "Vehicles" category.
  static String? idForName(Map<String, String> namesById, String wanted) {
    final target = wanted.trim().toLowerCase();
    for (final entry in namesById.entries) {
      if (entry.value.trim().toLowerCase() == target) return entry.key;
    }
    return null;
  }

  static int _firstAvailable(List<String> headers, List<String> keys) {
    for (final key in keys) {
      final idx = headers.indexWhere((value) => value == key);
      if (idx != -1) return idx;
    }
    return -1;
  }
}
