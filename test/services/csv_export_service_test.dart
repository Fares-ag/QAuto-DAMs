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
  });
}
