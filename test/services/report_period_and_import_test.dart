import 'dart:typed_data';

import 'package:excel/excel.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/asset_report_service.dart';
import 'package:q_auto_inventory/services/excel_vehicle_import_service.dart';
import 'package:q_auto_inventory/services/quarterly_report_service.dart';

InventoryItem _item(String assetId, {DateTime? purchased, DateTime? created}) {
  return InventoryItem(
    id: assetId,
    assetId: assetId,
    name: 'Item $assetId',
    categoryId: 'cat',
    departmentId: 'dep',
    purchaseDate: purchased,
    createdAt: created,
  );
}

Uint8List _workbook(List<List<String>> rows) {
  final excel = Excel.createExcel();
  final sheet = excel[excel.getDefaultSheet()!];
  for (final row in rows) {
    sheet.appendRow(row);
  }
  return Uint8List.fromList(excel.encode()!);
}

void main() {
  group('QuarterlyReportService.itemsAsOfQuarterEnd', () {
    final items = [
      _item('Q1-LAST-DAY', purchased: DateTime(2026, 3, 31, 23, 59)),
      _item('Q2-FIRST-DAY', purchased: DateTime(2026, 4, 1)),
      _item('EARLIER-YEAR', purchased: DateTime(2024, 7, 15)),
      _item('CREATED-ONLY-Q4', created: DateTime(2026, 11, 2)),
      _item('NO-DATES'),
      // purchaseDate wins over createdAt
      _item('BOUGHT-Q1-ENTERED-Q3',
          purchased: DateTime(2026, 2, 1), created: DateTime(2026, 8, 1)),
    ];

    List<String> ids(int quarter, int year) => QuarterlyReportService
        .itemsAsOfQuarterEnd(items, quarter, year)
        .map((i) => i.assetId)
        .toList();

    test('Q1 includes the last day of March and excludes April', () {
      expect(ids(1, 2026), [
        'Q1-LAST-DAY',
        'EARLIER-YEAR',
        'NO-DATES',
        'BOUGHT-Q1-ENTERED-Q3',
      ]);
    });

    test('Q4 rolls over the year boundary correctly', () {
      expect(ids(4, 2026).length, items.length);
      expect(ids(4, 2025), ['EARLIER-YEAR', 'NO-DATES']);
    });

    test('falls back to createdAt when there is no purchase date', () {
      expect(ids(3, 2026), isNot(contains('CREATED-ONLY-Q4')));
      expect(ids(4, 2026), contains('CREATED-ONLY-Q4'));
    });
  });

  group('AssetReportService.buildSummaryReport', () {
    test('renders a register far longer than one page', () async {
      final items = [for (var i = 0; i < 1200; i++) _item('A-$i')];
      final bytes = await AssetReportService()
          .buildSummaryReport(items)
          .timeout(const Duration(seconds: 60));
      expect(bytes.length, greaterThan(10000));
    });
  });

  group('ExcelVehicleImportService.parseBytes', () {
    test('reads recognised columns, skips blank and duplicate rows', () {
      final result = ExcelVehicleImportService.parseBytes(_workbook([
        ['Plate', 'Name', 'Model', 'Assigned To', 'Value'],
        ['123456', 'Land Cruiser', 'GXR', 'Ahmed', '250,000'],
        ['', '', '', '', ''],
        ['123456', 'Duplicate plate', 'GXR', '', ''],
        ['777', '', 'Patrol', '', ''],
      ]));

      // Rows no longer carry a hard-coded department, category and status:
      // they become items only once the importer has chosen where they go.
      expect(result.rows.map((r) => r.assetId), ['123456', '777']);
      expect(result.rows.first.name, 'Land Cruiser');
      expect(result.rows.first.assignedTo, 'Ahmed');
      expect(result.rows.first.currentValue, 250000);
      final item = result.rows.first
          .toItem(categoryId: 'cat-vehicles', departmentId: 'dept-fleet');
      expect(item.customFields?['currentValue'], 250000);
      expect(result.rows.last.name, 'Patrol');
      expect(result.blankRowsSkipped, 1);
      expect(result.duplicateRows, hasLength(1));
      expect(result.duplicateRows.single, contains('Row 4'));
    });

    test('rejects a sheet without a recognised header row', () {
      expect(
        () => ExcelVehicleImportService.parseBytes(_workbook([
          ['Asset ID', 'Category', 'Quantity'],
          ['QA-1', 'Laptops', '3'],
        ])),
        throwsA(isA<ExcelImportFormatException>()),
      );
    });
  });
}
