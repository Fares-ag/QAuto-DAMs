import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/item_status.dart';
import 'package:q_auto_inventory/services/excel_vehicle_import_service.dart';

const _header = ['Plate', 'Name', 'Model', 'Assigned To', 'Value'];

VehicleImportParseResult _parse(List<List<String>> dataRows) =>
    ExcelVehicleImportService.parseRows([_header, ...dataRows]);

void main() {
  group('unreadable files', () {
    test('a workbook the excel package cannot parse gets a plain message',
        () {
      // Written by openpyxl, not saved by Excel: the package throws
      // "Unexpected null value" / a null-check error on it.
      final bytes =
          File('test/fixtures/openpyxl_vehicles.xlsx').readAsBytesSync();
      expect(
        () => ExcelVehicleImportService.parseBytes(bytes),
        throwsA(isA<ExcelImportFormatException>().having(
          (e) => e.toString(),
          'text shown to the user',
          ExcelVehicleImportService.unreadableFileMessage,
        )),
      );
    });

    test('bytes that are not a workbook get the same plain message', () {
      expect(
        () => ExcelVehicleImportService.parseBytes(
            Uint8List.fromList(List<int>.filled(64, 7))),
        throwsA(isA<ExcelImportFormatException>().having(
          (e) => e.message,
          'message',
          ExcelVehicleImportService.unreadableFileMessage,
        )),
      );
      expect(ExcelVehicleImportService.unreadableFileMessage,
          isNot(contains('null')));
    });

    test('a header problem keeps its own specific message', () {
      expect(
        () => ExcelVehicleImportService.parseRows([
          ['Asset ID', 'Category'],
          ['QA-1', 'Laptops'],
        ]),
        throwsA(isA<ExcelImportFormatException>().having(
          (e) => e.message,
          'message',
          allOf(contains('Unrecognised header row'),
              contains('asset id, category')),
        )),
      );
      expect(
        () => ExcelVehicleImportService.parseRows(const []),
        throwsA(isA<ExcelImportFormatException>().having(
            (e) => e.message, 'message', contains('no sheet with data'))),
      );
    });
  });

  group('parseAmount', () {
    double? amount(String text) => ExcelVehicleImportService.parseAmount(text);

    test('plain numbers', () {
      expect(amount('85000'), 85000);
      expect(amount('85000.0'), 85000);
      expect(amount('85000.50'), 85000.5);
      expect(amount('.5'), 0.5);
      expect(amount('85.'), 85);
      expect(amount('-120'), -120);
      expect(amount('1e3'), 1000);
    });

    test('thousands separators, spaces and currency text', () {
      expect(amount('85,000'), 85000);
      expect(amount('1,250,000.75'), 1250000.75);
      expect(amount('85 000'), 85000);
      expect(amount('85 000'), 85000);
      expect(amount('QAR 85,000'), 85000);
      expect(amount('QAR85,000'), 85000);
      expect(amount('85,000 QAR'), 85000);
      expect(amount('  qr 85,000.00  '), 85000);
      expect(amount('Q.R. 1,200'), 1200);
      expect(amount('\$1,200'), 1200);
      expect(amount('85,000 ر.ق'), 85000);
      expect(amount('-QAR 500'), -500);
      expect(amount('QAR -500'), -500);
    });

    test('text that is not an amount is not guessed at', () {
      expect(amount(''), isNull);
      expect(amount('   '), isNull);
      expect(amount('N/A'), isNull);
      expect(amount('QAR'), isNull);
      expect(amount('abc 12 def 3'), isNull);
      // A comma that is not a thousands separator (decimal comma).
      expect(amount('85,5'), isNull);
      expect(amount('85000,00'), isNull);
      // Multipliers would be stored a thousand times too small.
      expect(amount('85k'), isNull);
      expect(amount('1.2 million'), isNull);
      expect(amount('--5'), isNull);
    });
  });

  group('parseRows', () {
    test('a value with currency text is kept, not dropped', () {
      final result = _parse([
        ['123456', 'Land Cruiser', 'GXR', 'Ahmed', 'QAR 85,000'],
        ['777', 'Patrol', '', '', '85,000'],
        ['888', 'Hilux', '', '', 'ask finance'],
        ['999', 'Sunny', '', '', ''],
      ]);
      expect(result.rows.map((r) => r.currentValue),
          [85000, 85000, isNull, isNull]);
      // Only the cell that had text which is not a number is reported.
      expect(result.unreadValues, hasLength(1));
      expect(result.unreadValues.single,
          allOf(contains('Row 4'), contains('ask finance')));
    });

    test('rows without a plate get a provisional VEH id from their row', () {
      final result = _parse([
        ['', 'Patrol', '', '', ''],
        ['123', 'Hilux', '', '', ''],
      ]);
      expect(result.rows.first.plate, isNull);
      expect(result.rows.first.assetId, 'VEH-0001');
      expect(result.rows.first.sheetRow, 2);
      expect(result.rows.last.plate, '123');
    });
  });

  group('toItem', () {
    test('writes the chosen ids and a real status', () {
      final row = _parse([
        ['123456', 'Land Cruiser', 'GXR', 'Ahmed', 'QAR 85,000'],
      ]).rows.single;
      final item =
          row.toItem(categoryId: 'cat-vehicles', departmentId: 'dept-fleet');

      expect(item.categoryId, 'cat-vehicles');
      expect(item.departmentId, 'dept-fleet');
      expect(item.status, ItemStatus.active);
      expect(ItemStatus.all, contains(item.status));
      expect(item.assetId, '123456');
      expect(item.description, 'GXR');
      expect(item.assignedTo, 'Ahmed');
      expect(item.tags, ['123456']);
      expect(item.customFields, {'currentValue': 85000.0});
      expect(item.purchasePrice, isNull);

      final json = item.toJson();
      expect(json['status'], 'active');
      expect(json['categoryId'], 'cat-vehicles');
      expect(json['departmentId'], 'dept-fleet');
    });

    test('a row without a value or plate writes neither', () {
      final row = _parse([
        ['', 'Patrol', '', '', ''],
      ]).rows.single;
      final json = row.toItem(categoryId: 'c', departmentId: 'd').toJson();
      expect(json.containsKey('customFields'), isFalse);
      expect(json.containsKey('tags'), isFalse);
      expect(json.containsKey('assignedTo'), isFalse);
    });
  });

  group('numberPlaceholderIds', () {
    List<String> ids(
      List<List<String>> dataRows,
      List<String> existing,
    ) =>
        ExcelVehicleImportService.numberPlaceholderIds(
                _parse(dataRows).rows, existing)
            .map((r) => r.assetId)
            .toList();

    test('numbers in sheet order from 1 in an empty inventory', () {
      expect(
        ids([
          ['111', 'A', '', '', ''],
          ['', 'B', '', '', ''],
          ['', '', '', '', ''],
          ['', 'C', '', '', ''],
        ], const []),
        ['111', 'VEH-0001', 'VEH-0002'],
      );
    });

    test('starts after the highest VEH number already in the inventory', () {
      // A second file: its sheet rows would have produced VEH-0001/0002
      // again, which the first import already used.
      expect(
        ids([
          ['', 'B', '', '', ''],
          ['', 'C', '', '', ''],
        ], const ['VEH-0001', 'veh-0006', 'QA-2025-0001', 'VEH-12X']),
        ['VEH-0007', 'VEH-0008'],
      );
    });

    test('never reuses a number a plated row in this file uses', () {
      expect(
        ids([
          ['', 'B', '', '', ''],
          ['VEH-0004', 'Plated with a VEH plate', '', '', ''],
          ['', 'C', '', '', ''],
          ['', 'D', '', '', ''],
        ], const ['VEH-0002']),
        ['VEH-0003', 'VEH-0004', 'VEH-0005', 'VEH-0006'],
      );
    });
  });

  group('planImport', () {
    test('a second file is imported, not reported as already there', () {
      final first = _parse([
        ['', 'Patrol', '', '', ''],
        ['', 'Hilux', '', '', ''],
      ]);
      final firstPlan = ExcelVehicleImportService.planImport(first, const []);
      expect(firstPlan.toImport.map((r) => r.assetId),
          ['VEH-0001', 'VEH-0002']);

      final second = _parse([
        ['', 'Sunny', '', '', ''],
        ['', 'Altima', '', '', ''],
      ]);
      final secondPlan = ExcelVehicleImportService.planImport(
          second, firstPlan.toImport.map((r) => r.assetId));
      expect(secondPlan.skipped, isEmpty);
      expect(secondPlan.toImport.map((r) => r.assetId),
          ['VEH-0003', 'VEH-0004']);
    });

    test('skips plates already in the inventory and repeats, in row order',
        () {
      final parsed = _parse([
        ['ABC-1', 'In inventory', '', '', ''],
        ['NEW-1', 'New', '', '', ''],
        ['new-1', 'Repeats row 3', '', '', ''],
        ['', '', '', '', ''],
        ['', 'No plate', '', '', ''],
      ]);
      final plan =
          ExcelVehicleImportService.planImport(parsed, const [' abc-1 ']);

      expect(plan.toImport.map((r) => r.assetId), ['NEW-1', 'VEH-0001']);
      expect(plan.skipped.map((s) => s.sheetRow), [2, 4]);
      expect(plan.skipped.first.message,
          'Row 2: asset ID "ABC-1" is already in the inventory');
      expect(plan.skipped.last.message, contains('repeats an earlier row'));
      expect(plan.blankRowsSkipped, 1);
    });
  });

  group('idForName', () {
    const departments = {
      'dept-workshop': 'Workshop',
      'dept-fleet': ' fleet ',
    };

    test('finds the id whatever the case of the name', () {
      expect(ExcelVehicleImportService.idForName(departments, 'Fleet'),
          'dept-fleet');
    });

    test('is null when no entry has that name', () {
      expect(
          ExcelVehicleImportService.idForName(departments, 'Vehicles'), isNull);
      // An id is not a name.
      expect(ExcelVehicleImportService.idForName(departments, 'dept-fleet'),
          isNull);
    });
  });
}
