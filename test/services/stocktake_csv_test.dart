import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/stocktake.dart';
import 'package:q_auto_inventory/services/stocktake_service.dart';

const _scope = StocktakeScope(
  type: StocktakeScopeType.location,
  id: 'loc-wh',
  name: 'Main Warehouse / Bay 2',
);

StocktakeReport _report({
  List<StocktakeLine> found = const [],
  List<StocktakeLine> missing = const [],
  List<StocktakeLine> unexpected = const [],
}) =>
    StocktakeReport(
      scope: _scope,
      found: found,
      missing: missing,
      unexpected: unexpected,
      startedAt: DateTime(2026, 11, 30, 8),
      completedAt: DateTime(2026, 12, 1, 17, 30),
    );

void main() {
  group('StocktakeCsv', () {
    test('rows put missing first, then unexpected, then found', () {
      final rows = StocktakeCsv.rows(_report(
        found: const [
          StocktakeLine(
              itemId: 'a', assetId: 'QA-1', name: 'Laptop', place: 'Bay 2'),
        ],
        missing: const [
          StocktakeLine(
              itemId: 'b', assetId: 'QA-2', name: 'Drill', place: 'Bay 2'),
        ],
        unexpected: const [
          StocktakeLine(
              itemId: 'c', assetId: 'QA-3', name: 'Printer', place: 'Office'),
        ],
      ));

      expect(rows.map((r) => r.first), ['Missing', 'Unexpected', 'Found']);
      expect(rows[1], [
        'Unexpected',
        'QA-3',
        'Printer',
        'Office',
        'Location: Main Warehouse / Bay 2',
        '2026-12-01',
      ]);
    });

    test('builds a BOM-prefixed CRLF file with a header row', () {
      final csv = StocktakeCsv.build(_report(missing: const [
        StocktakeLine(itemId: 'b', assetId: 'QA-2', name: 'Drill, cordless'),
      ]));

      expect(csv.startsWith('﻿'), isTrue);
      final lines = csv.substring(1).split('\r\n');
      expect(lines.first, StocktakeCsv.headers.join(','));
      expect(lines[1], startsWith('Missing,QA-2,"Drill, cordless",,'));
      expect(lines.last, isEmpty, reason: 'file ends with a line break');
    });

    test('neutralises spreadsheet formulas in item names', () {
      final csv = StocktakeCsv.build(_report(unexpected: const [
        StocktakeLine(
            itemId: 'x', assetId: '=1+1', name: '@SUM(A1)', place: '+cmd'),
      ]));
      expect(csv, contains("Unexpected,'=1+1,'@SUM(A1),'+cmd,"));
    });

    test('filename carries the scope and date', () {
      expect(StocktakeCsv.filename(_report()),
          'stocktake_main-warehouse-bay-2_2026-12-01.csv');
    });
  });

  group('StocktakeService.completionUpdate', () {
    test('stores counts and the missing/unexpected snapshots', () {
      final update = StocktakeService.completionUpdate(
        _report(
          found: const [
            StocktakeLine(itemId: 'a', assetId: 'QA-1', name: 'Laptop'),
          ],
          missing: const [
            StocktakeLine(
                itemId: 'b', assetId: 'QA-2', name: 'Drill', place: 'Bay 2'),
          ],
        ),
        completedBy: 'op1',
        at: Timestamp(0, 0),
      );

      expect(update['status'], StocktakeStatus.completed);
      expect(update['completedBy'], 'op1');
      expect(update['foundCount'], 1);
      expect(update['missingCount'], 1);
      expect(update['unexpectedCount'], 0);
      expect(update['missingItems'], [
        {'itemId': 'b', 'assetId': 'QA-2', 'name': 'Drill', 'place': 'Bay 2'},
      ]);
      expect(update, isNot(contains('startedBy')),
          reason: 'the rules freeze startedBy');
    });

    test('skips snapshots too large for one document', () {
      final many = List.generate(
        StocktakeService.maxSnapshotLines + 1,
        (i) => StocktakeLine(itemId: '$i', assetId: 'QA-$i', name: 'Item $i'),
      );
      final update = StocktakeService.completionUpdate(
        _report(missing: many),
        completedBy: 'op1',
        at: Timestamp(0, 0),
      );
      expect(update['missingCount'], many.length);
      expect(update['missingItems'], isEmpty);
    });
  });

  test('StocktakeTooLargeException explains the limit', () {
    expect(const StocktakeTooLargeException(20000).toString(),
        contains('20000 items'));
  });
}
