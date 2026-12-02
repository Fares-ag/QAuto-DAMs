import 'dart:convert';
import 'dart:typed_data';

import '../models/firestore_models.dart';
import 'file_download.dart';
import 'name_directory.dart';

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
  /// [categoryNames], [departmentNames], [locationNames] and [assigneeNames]
  /// map document IDs to display names; values with no entry are written
  /// as-is (older records store a name where an id belongs).
  static Future<void> exportItemsToCsv(
    List<InventoryItem> items,
    String filename, {
    Map<String, String> categoryNames = const {},
    Map<String, String> departmentNames = const {},
    Map<String, String> locationNames = const {},
    Map<String, String> assigneeNames = const {},
  }) async {
    if (items.isEmpty) {
      throw Exception('No items to export');
    }

    final csvContent = buildCsv(
      items,
      categoryNames: categoryNames,
      departmentNames: departmentNames,
      locationNames: locationNames,
      assigneeNames: assigneeNames,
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
    Map<String, String> locationNames = const {},
    Map<String, String> assigneeNames = const {},
  }) {
    final names = NameDirectory(
      categories: categoryNames,
      departments: departmentNames,
      locations: locationNames,
      staff: assigneeNames,
    );
    final rows = <String>[_headers.map(escapeCsvField).join(',')];

    for (final item in items) {
      final row = [
        item.assetId,
        item.name,
        names.category(item.categoryId),
        names.department(item.departmentId),
        item.status ?? '',
        item.quantity?.toString() ?? '',
        item.description ?? '',
        names.location(item.locationId),
        names.assignee(item.assignedTo),
        formatDate(item.purchaseDate),
        formatDate(item.warrantyExpiry),
        formatDate(item.lastServicedAt),
        item.tags.join(';'),
      ];
      rows.add(row.map(escapeCsvField).join(','));
    }

    return '$_utf8Bom${rows.join('\r\n')}\r\n';
  }

  /// [date] as its local calendar day, `yyyy-MM-dd`; empty when null.
  ///
  /// Written by hand rather than with a date formatter so the digits are
  /// always ASCII, whatever the device language.
  static String formatDate(DateTime? date) {
    if (date == null) return '';
    final local = date.toLocal();
    final year = local.year.toString().padLeft(4, '0');
    final month = local.month.toString().padLeft(2, '0');
    final day = local.day.toString().padLeft(2, '0');
    return '$year-$month-$day';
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
