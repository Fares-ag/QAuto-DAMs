import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/models/stocktake.dart';
import 'package:q_auto_inventory/utils/qr_payload.dart';

InventoryItem _item(
  String id, {
  String? assetId,
  String? name,
  String? location,
  String department = 'IT',
}) =>
    InventoryItem(
      id: id,
      assetId: assetId ?? 'QA-$id',
      name: name ?? 'Item $id',
      categoryId: 'cat',
      departmentId: department,
      locationId: location,
    );

String _label(InventoryItem item) => jsonEncode(
    {'itemId': item.id, 'assetId': item.assetId, 'name': item.name});

const _warehouse = StocktakeScope(
  type: StocktakeScopeType.location,
  id: 'loc-wh',
  name: 'Warehouse',
);

void main() {
  final laptop = _item('a', name: 'Laptop', location: 'loc-wh');
  final drill = _item('b', name: 'Drill', location: 'loc-wh');
  final printer = _item('c', name: 'Printer', location: 'loc-office');
  final catalog = [laptop, drill, printer];

  StocktakeTally newTally({
    List<String> found = const [],
    List<String> unexpected = const [],
  }) =>
      StocktakeTally(
        scope: _warehouse,
        expectedItemIds: const ['a', 'b'],
        catalog: catalog,
        foundItemIds: found,
        unexpectedItemIds: unexpected,
      );

  group('QrPayload', () {
    test('reads the label envelope', () {
      final payload = QrPayload.parse(_label(laptop));
      expect(payload.itemId, 'a');
      expect(payload.assetId, 'QA-a');
      expect(payload.isEnvelope, isTrue);
      expect(payload.displayCode, 'QA-a');
    });

    test('treats anything else as a raw code for both lookups', () {
      final payload = QrPayload.parse('  QA-0042 ');
      expect(payload.isEnvelope, isFalse);
      expect(payload.idCandidate, 'QA-0042');
      expect(payload.assetIdCandidate, 'QA-0042');
    });

    test('JSON that is not an item label is still a raw code', () {
      final payload = QrPayload.parse('["x"]');
      expect(payload.isEnvelope, isFalse);
      expect(payload.raw, '["x"]');
    });
  });

  group('StocktakeScope.matches', () {
    test('accepts the document id or the name, in any case', () {
      expect(_warehouse.matches(_item('1', location: 'loc-wh')), isTrue);
      expect(_warehouse.matches(_item('2', location: ' WAREHOUSE ')), isTrue);
      expect(_warehouse.matches(_item('3', location: 'loc-office')), isFalse);
      expect(_warehouse.matches(_item('4')), isFalse);
    });

    test('department scopes compare the department value', () {
      const scope = StocktakeScope(
        type: StocktakeScopeType.department,
        id: 'dep-1',
        name: 'Workshop',
      );
      expect(scope.matches(_item('1', department: 'workshop')), isTrue);
      expect(scope.matches(_item('2', department: 'dep-1')), isTrue);
      expect(scope.matches(_item('3', department: 'IT')), isFalse);
    });
  });

  group('buildStocktakeScopeOptions', () {
    test('groups items under known places by id or name', () {
      final options = buildStocktakeScopeOptions(
        type: StocktakeScopeType.location,
        items: [
          _item('1', location: 'loc-wh'),
          _item('2', location: 'warehouse'),
          _item('3', location: 'loc-office'),
          _item('4'),
        ],
        namesById: const {'loc-wh': 'Warehouse', 'loc-office': 'Office'},
      );
      expect(options.map((o) => o.scope.name), ['Office', 'Warehouse']);
      expect(options.map((o) => o.itemCount), [1, 2]);
    });

    test('legacy values with no document get their own option', () {
      final options = buildStocktakeScopeOptions(
        type: StocktakeScopeType.department,
        items: [
          _item('1', department: 'Fleet'),
          _item('2', department: 'fleet'),
          _item('3', department: 'dep-1'),
        ],
        namesById: const {'dep-1': 'Workshop'},
      );
      expect(options.map((o) => o.scope.name), ['Fleet', 'Workshop']);
      expect(options.first.itemCount, 2);
      expect(options.first.scope.id, 'Fleet');
    });

    test('keeps empty places so they can be shown as empty', () {
      final options = buildStocktakeScopeOptions(
        type: StocktakeScopeType.location,
        items: const [],
        namesById: const {'loc-wh': 'Warehouse'},
      );
      expect(options.single.itemCount, 0);
    });
  });

  group('StocktakeTally.scan', () {
    test('an expected item is found once, then already counted', () {
      final tally = newTally();

      final first = tally.scan(_label(laptop));
      expect(first.outcome, ScanOutcome.found);
      expect(first.item?.id, 'a');
      expect(first.changedTally, isTrue);

      final second = tally.scan(_label(laptop));
      expect(second.outcome, ScanOutcome.alreadyCounted);
      expect(second.changedTally, isFalse);
      expect(tally.foundCount, 1);
    });

    test('an item from somewhere else is unexpected, recorded once', () {
      final tally = newTally();

      expect(tally.scan(_label(printer)).outcome, ScanOutcome.unexpected);
      expect(tally.scan(_label(printer)).outcome,
          ScanOutcome.alreadyUnexpected);
      expect(tally.unexpectedCount, 1);
      expect(tally.foundCount, 0);
    });

    test('an unknown code records nothing', () {
      final tally = newTally();

      final result = tally.scan('WIFI:S:guest;;');
      expect(result.outcome, ScanOutcome.unknown);
      expect(result.item, isNull);
      expect(tally.foundCount, 0);
      expect(tally.unexpectedCount, 0);
    });

    test('a typed asset id matches without regard to case', () {
      final tally = newTally();
      expect(tally.scan('qa-b').outcome, ScanOutcome.found);
      expect(tally.isFound('b'), isTrue);
    });

    test('a raw document id also matches (old labels)', () {
      final tally = newTally();
      expect(tally.scan('a').outcome, ScanOutcome.found);
    });

    test('an item registered later is recognised', () {
      final tally = newTally();
      final added = _item('z', name: 'New arrival', location: 'loc-office');
      expect(tally.scan(_label(added)).outcome, ScanOutcome.unknown);

      tally.register(added);
      expect(tally.scan(_label(added)).outcome, ScanOutcome.unexpected);
    });
  });

  group('StocktakeTally counts', () {
    test('progress, missing and manual marks', () {
      final tally = newTally();
      expect(tally.expectedCount, 2);
      expect(tally.missingCount, 2);
      expect(tally.progress, 0);

      expect(tally.markFound('b'), isTrue);
      expect(tally.markFound('b'), isFalse, reason: 'already counted');
      expect(tally.markFound('c'), isFalse, reason: 'not expected here');
      expect(tally.foundCount, 1);
      expect(tally.missing.map((i) => i.id), ['a']);
      expect(tally.progress, 0.5);

      expect(tally.unmarkFound('b'), isTrue);
      expect(tally.unmarkFound('b'), isFalse);
      expect(tally.missingCount, 2);
    });

    test('an unexpected scan can be removed', () {
      final tally = newTally()..scan(_label(printer));
      expect(tally.removeUnexpected('c'), isTrue);
      expect(tally.unexpectedCount, 0);
    });

    test('resuming restores saved progress and ignores stray ids', () {
      final tally = newTally(found: ['a', 'c', 'nope'], unexpected: ['c', 'b']);
      expect(tally.foundItemIds, ['a']);
      expect(tally.unexpectedItemIds, ['c']);
      expect(tally.missing.map((i) => i.id), ['b']);
    });

    test('an expected item deleted since the start is reported missing', () {
      final tally = StocktakeTally(
        scope: _warehouse,
        expectedItemIds: const ['a', 'gone'],
        catalog: catalog,
      );
      expect(tally.expectedCount, 2);
      expect(tally.isRemoved('gone'), isTrue);
      expect(tally.missing.map((i) => i.id), containsAll(['a', 'gone']));
    });

    test('an empty scope counts as complete', () {
      final tally = StocktakeTally(
        scope: _warehouse,
        expectedItemIds: const [],
        catalog: catalog,
      );
      expect(tally.progress, 1);
    });
  });

  group('StocktakeReport', () {
    const places = StocktakePlaceNames(
      locations: {'loc-wh': 'Warehouse', 'loc-office': 'Office'},
    );

    test('lists found, missing and unexpected with where they belong', () {
      final tally = newTally()
        ..scan(_label(laptop))
        ..scan(_label(printer));
      final report = tally.toReport(places: places);

      expect(report.found.map((l) => l.name), ['Laptop']);
      expect(report.missing.map((l) => l.name), ['Drill']);
      expect(report.unexpected.single.name, 'Printer');
      expect(report.unexpected.single.place, 'Office');
      expect(report.missing.single.place, 'Warehouse');
      expect(report.expectedCount, 2);
    });

    test('says so when an unexpected item has no location', () {
      final loose = _item('d', name: 'Loose tool');
      final tally = StocktakeTally(
        scope: _warehouse,
        expectedItemIds: const [],
        catalog: [loose],
      )..scan(_label(loose));
      expect(tally.toReport(places: places).unexpected.single.place,
          'No location set');
    });

    test('a completed count keeps its saved snapshot', () {
      final completed = Stocktake(
        id: 's1',
        scope: _warehouse,
        status: StocktakeStatus.completed,
        startedBy: 'op1',
        completedAt: DateTime(2026, 12, 1),
        expectedItemIds: const ['a', 'b'],
        foundItemIds: const ['a'],
        unexpectedItemIds: const ['c'],
        missingItems: const [
          StocktakeLine(
              itemId: 'b', assetId: 'QA-b', name: 'Drill (old name)'),
        ],
        unexpectedItems: const [
          StocktakeLine(
              itemId: 'c', assetId: 'QA-c', name: 'Printer', place: 'Office'),
        ],
      );
      final report = StocktakeReport.forStocktake(
        completed,
        catalog: catalog,
        places: places,
      );
      expect(report.missing.single.name, 'Drill (old name)');
      expect(report.unexpected.single.place, 'Office');
      expect(report.found.single.name, 'Laptop');
    });
  });

  group('Stocktake document', () {
    test('round-trips through its Firestore shape', () {
      final created = Stocktake(
        id: 's1',
        scope: _warehouse,
        status: StocktakeStatus.inProgress,
        startedBy: 'op1',
        startedByName: 'Operator One',
        startedAt: DateTime(2026, 12, 1, 9),
        expectedItemIds: const ['a', 'b'],
      );
      final json = created.toCreateJson();
      expect(json['startedBy'], 'op1');
      expect(json['expectedCount'], 2);
      expect(json['scopeType'], 'location');

      final read = Stocktake.fromJson('s1', {
        ...json,
        'foundItemIds': ['a', 'a', 'x'],
        'unexpectedItemIds': ['c'],
      });
      expect(read.scope, _warehouse);
      expect(read.isInProgress, isTrue);
      expect(read.startedAt, DateTime(2026, 12, 1, 9));
      expect(read.foundCount, 1, reason: 'duplicates and stray ids ignored');
      expect(read.missingCount, 1);
      expect(read.unexpectedCount, 1);
    });

    test('tolerates a sparse document', () {
      final read = Stocktake.fromJson('s2', const {'scopeId': 'Fleet'});
      expect(read.scope.name, 'Fleet');
      expect(read.status, StocktakeStatus.inProgress);
      expect(read.expectedCount, 0);
    });
  });
}
