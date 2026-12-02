import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/csv_export_service.dart';

void main() {
  group('CsvExportService.escapeCsvField', () {
    test('leaves plain text untouched', () {
      expect(CsvExportService.escapeCsvField('Laptop'), 'Laptop');
      expect(CsvExportService.escapeCsvField(''), '');
    });

    test('quotes commas, quotes and line breaks', () {
      expect(CsvExportService.escapeCsvField('a,b'), '"a,b"');
      expect(CsvExportService.escapeCsvField('say "hi"'), '"say ""hi"""');
      expect(CsvExportService.escapeCsvField('line1\nline2'), '"line1\nline2"');
      expect(CsvExportService.escapeCsvField('line1\rline2'), '"line1\rline2"');
    });

    test('neutralises formula injection', () {
      expect(CsvExportService.escapeCsvField('=SUM(A1:A9)'), "'=SUM(A1:A9)");
      expect(CsvExportService.escapeCsvField('+cmd'), "'+cmd");
      expect(CsvExportService.escapeCsvField('-cmd'), "'-cmd");
      expect(CsvExportService.escapeCsvField('@import'), "'@import");
      expect(CsvExportService.escapeCsvField('\tx'), "'\tx");
      // Needs both the apostrophe and quoting.
      expect(
        CsvExportService.escapeCsvField('=HYPERLINK("http://x","y")'),
        '"\'=HYPERLINK(""http://x"",""y"")"',
      );
    });

    test('does not mangle plain numbers', () {
      expect(CsvExportService.escapeCsvField('-5'), '-5');
      expect(CsvExportService.escapeCsvField('+3.5'), '+3.5');
    });
  });

  group('CsvExportService.buildCsv', () {
    const item = InventoryItem(
      id: 'doc1',
      assetId: 'QA-0001',
      name: 'سيارة, تويوتا',
      categoryId: 'cat1',
      departmentId: 'dep1',
      tags: ['=evil', 'fleet'],
    );

    test('starts with a UTF-8 BOM and uses CRLF rows', () {
      final csv = CsvExportService.buildCsv(const [item]);
      expect(csv.codeUnitAt(0), 0xFEFF);
      final lines = csv.substring(1).split('\r\n');
      expect(lines.first, startsWith('Asset ID,Name,Category,Department'));
      // header + 1 row + trailing empty string after final CRLF
      expect(lines.length, 3);
    });

    test('keeps Arabic text, quotes commas and escapes tags', () {
      final csv = CsvExportService.buildCsv(const [item]);
      expect(csv, contains('"سيارة, تويوتا"'));
      expect(csv, contains("'=evil;fleet"));
    });

    test('maps category and department ids to names', () {
      final csv = CsvExportService.buildCsv(
        const [item],
        categoryNames: const {'cat1': 'Vehicles'},
        departmentNames: const {'dep1': 'Fleet'},
      );
      expect(csv, contains('QA-0001,"سيارة, تويوتا",Vehicles,Fleet,'));
    });

    test('falls back to the raw id when no name is known', () {
      final csv = CsvExportService.buildCsv(const [item]);
      expect(csv, contains(',cat1,dep1,'));
    });

    test('prints location and assignee names, and dates without a time', () {
      final dated = InventoryItem(
        id: 'doc2',
        assetId: 'QA-0002',
        name: 'Laptop',
        categoryId: 'cat1',
        departmentId: 'dep1',
        status: 'active',
        quantity: 1,
        locationId: 'loc-b',
        assignedTo: 'staff-ahmed',
        purchaseDate: DateTime(2023, 2, 2, 3),
        warrantyExpiry: DateTime(2026, 12, 31, 23, 59, 59),
      );
      final csv = CsvExportService.buildCsv(
        [dated],
        locationNames: const {'loc-b': 'Building B'},
        assigneeNames: const {'staff-ahmed': 'Ahmed Ali'},
      );
      final row = csv.substring(1).split('\r\n')[1];
      expect(
        row,
        'QA-0002,Laptop,cat1,dep1,active,1,,Building B,Ahmed Ali,'
        '2023-02-02,2026-12-31,,',
      );
      expect(row, isNot(contains('loc-b')));
      expect(row, isNot(contains('staff-ahmed')));
      expect(row, isNot(contains('T03:00')));
    });

    test('keeps a typed name where an id belongs', () {
      const typed = InventoryItem(
        id: 'doc3',
        assetId: 'QA-0003',
        name: 'Van',
        categoryId: 'cat1',
        departmentId: 'dep1',
        locationId: 'Yard',
        assignedTo: 'Khalid',
      );
      final csv = CsvExportService.buildCsv(
        const [typed],
        locationNames: const {'loc-b': 'Building B'},
        assigneeNames: const {'staff-ahmed': 'Ahmed Ali'},
      );
      expect(csv, contains(',Yard,Khalid,'));
    });

    test('a name still gets the formula guard and quoting', () {
      const risky = InventoryItem(
        id: 'doc4',
        assetId: 'QA-0004',
        name: 'Van',
        categoryId: 'cat1',
        departmentId: 'dep1',
        locationId: 'loc-b',
        assignedTo: 'staff-x',
      );
      final csv = CsvExportService.buildCsv(
        const [risky],
        locationNames: const {'loc-b': 'Yard, north'},
        assigneeNames: const {'staff-x': '=cmd'},
      );
      expect(csv, contains(',"Yard, north",\'=cmd,'));
    });
  });

  group('CsvExportService.formatDate', () {
    test('is empty for no date', () {
      expect(CsvExportService.formatDate(null), '');
    });

    test('is the local calendar day, zero-padded', () {
      expect(CsvExportService.formatDate(DateTime(2023, 2, 2, 3)),
          '2023-02-02');
      expect(CsvExportService.formatDate(DateTime(2024, 11, 9)), '2024-11-09');
    });

    test('a UTC instant is written as its local day', () {
      final utc = DateTime.utc(2023, 2, 1, 21, 30);
      final local = utc.toLocal();
      expect(
        CsvExportService.formatDate(utc),
        '${local.year}-${local.month.toString().padLeft(2, '0')}-'
        '${local.day.toString().padLeft(2, '0')}',
      );
    });
  });
}
