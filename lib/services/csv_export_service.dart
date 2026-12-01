import 'dart:convert';
import 'dart:typed_data';

import '../models/firestore_models.dart';
import 'file_download.dart';

class CsvExportService {
  /// UTF-8 byte order mark. Without it Excel reads the file as ANSI and
  /// garbles Arabic (and any other non-Latin) text.
  static const String _utf8Bom = '﻿';

  static const List<String> _headers = [
    'Asset ID',
    'Name',
    'Category',
    'Department',
    'Status',
    'Quantity',
    'Description',
    'Location',
    'Assigned To',
    'Purchase Date',
    'Warranty Expiry',
    'Last Serviced',
    'Tags',
  ];

  /// Exports [items] as a CSV file: a browser download on web, the share
  /// sheet elsewhere.
  ///
  /// [categoryNames] and [departmentNames] map document IDs to display names;
  /// IDs with no entry are written as-is.
  static Future<void> exportItemsToCsv(
    List<InventoryItem> items,
    String filename, {
    Map<String, String> categoryNames = const {},
    Map<String, String> departmentNames = const {},
  }) async {
    if (items.isEmpty) {
      throw Exception('No items to export');
    }

    final csvContent = buildCsv(
      items,
      categoryNames: categoryNames,
      departmentNames: departmentNames,
    );
    final bytes = Uint8List.fromList(utf8.encode(csvContent));

    await FileDownload.saveBytes(
      bytes,
      filename,
      mimeType: 'text/csv',
      shareText: 'Inventory Export',
    );
  }

  /// Builds the CSV text (BOM + CRLF-separated rows) for [items].
  static String buildCsv(
    List<InventoryItem> items, {
    Map<String, String> categoryNames = const {},
    Map<String, String> departmentNames = const {},
  }) {
    final rows = <String>[_headers.map(escapeCsvField).join(',')];

    for (final item in items) {
      final row = [
        item.assetId,
        item.name,
        categoryNames[item.categoryId] ?? item.categoryId,
        departmentNames[item.departmentId] ?? item.departmentId,
        item.status ?? '',
        item.quantity?.toString() ?? '',
        item.description ?? '',
        item.locationId ?? '',
        item.assignedTo ?? '',
        item.purchaseDate?.toIso8601String() ?? '',
        item.warrantyExpiry?.toIso8601String() ?? '',
        item.lastServicedAt?.toIso8601String() ?? '',
        item.tags.join(';'),
      ];
      rows.add(row.map(escapeCsvField).join(','));
    }

    return '$_utf8Bom${rows.join('\r\n')}\r\n';
  }

  /// Makes [field] safe as one CSV cell.
  ///
  /// Text starting with `=`, `+`, `-`, `@`, tab or carriage return would be
  /// run as a formula by Excel/Sheets (CSV injection), so it gets a leading
  /// apostrophe (plain numbers are exempt). Fields containing a comma, quote
  /// or line break are quoted.
  static String escapeCsvField(String field) {
    var value = field;
    // Plain numbers such as "-5" are data, not formulas; leave them alone.
    if (value.isNotEmpty &&
        _formulaTriggers.contains(value[0]) &&
        num.tryParse(value) == null) {
      value = "'$value";
    }
    if (value.contains(',') ||
        value.contains('"') ||
        value.contains('\n') ||
        value.contains('\r')) {
      return '"${value.replaceAll('"', '""')}"';
    }
    return value;
  }

  static const Set<String> _formulaTriggers = {'=', '+', '-', '@', '\t', '\r'};
}
