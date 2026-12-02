import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/models/stocktake.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_session_screen.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_start_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/services/stocktake_service.dart';

class _FakeStocktakeService implements StocktakeService {
  final List<String> calls = <String>[];

  /// What [cancel] returns; null completes at once.
  Future<void> Function()? onCancel;

  @override
  Future<void> cancel(String stocktakeId) {
    calls.add('cancel:$stocktakeId');
    return onCancel?.call() ?? Future<void>.value();
  }

  @override
  Future<void> recordFound(String stocktakeId, String itemId) async =>
      calls.add('found:$itemId');

  @override
  Future<void> recordUnexpected(String stocktakeId, String itemId) async =>
      calls.add('unexpected:$itemId');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// A catalog whose server can be switched off and on.
class _FlakyCatalogService implements CatalogService {
  _FlakyCatalogService(this.onServer);

  /// Items the server knows by asset id.
  final Map<String, InventoryItem> onServer;
  bool offline = false;
  int lookups = 0;

  @override
  Future<InventoryItem?> getItem(String id) async {
    lookups++;
    if (offline) {
      throw FirebaseException(plugin: 'cloud_firestore', code: 'unavailable');
    }
    return null;
  }

  @override
  Future<InventoryItem?> findItemByAssetId(String assetId) async {
    if (offline) {
      throw FirebaseException(plugin: 'cloud_firestore', code: 'unavailable');
    }
    return onServer[assetId];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

InventoryItem _item(String id, String name, {String? location}) =>
    InventoryItem(
      id: id,
      assetId: 'QA-$id',
      name: name,
      categoryId: 'cat',
      departmentId: 'dep-it',
      locationId: location,
    );

const _warehouse = StocktakeScope(
  type: StocktakeScopeType.location,
  id: 'loc-wh',
  name: 'Warehouse',
);

const _places = StocktakePlaceNames(
  locations: {'loc-wh': 'Warehouse', 'loc-office': 'Office'},
  departments: {'dep-it': 'IT'},
);

void main() {
  group('cancelSupersededStocktake', () {
    test('cancels the count that "Start again" replaces', () async {
      final service = _FakeStocktakeService();

      await cancelSupersededStocktake(service, 's1');

      expect(service.calls, ['cancel:s1']);
    });

    test('offline, the cancel is left queued and starting again goes ahead',
        () async {
      // While offline the Firestore write never completes.
      final service = _FakeStocktakeService()
        ..onCancel = () => Completer<void>().future;

      await cancelSupersededStocktake(service, 's1',
          wait: const Duration(milliseconds: 20));

      expect(service.calls, ['cancel:s1']);
    });

    test('a refusal is passed on, so a second count is not started',
        () async {
      final service = _FakeStocktakeService()
        ..onCancel = () => Future<void>.error(FirebaseException(
            plugin: 'cloud_firestore', code: 'permission-denied'));

      await expectLater(
        cancelSupersededStocktake(service, 's1'),
        throwsA(isA<FirebaseException>()),
      );
    });
  });

  group('StocktakeSessionScreen, unknown codes', () {
    final laptop = _item('a', 'Laptop', location: 'loc-wh');
    // Added to the inventory after the count was loaded.
    final scanner = _item('z', 'Scanner', location: 'loc-office');

    Future<_FakeStocktakeService> pumpSession(
      WidgetTester tester,
      _FlakyCatalogService catalogService,
    ) async {
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final stocktakes = _FakeStocktakeService();
      await tester.pumpWidget(MultiProvider(
        providers: [
          Provider<StocktakeService>.value(value: stocktakes),
          Provider<CatalogService>.value(value: catalogService),
        ],
        child: MaterialApp(
          home: StocktakeSessionScreen(
            stocktake: const Stocktake(
              id: 's1',
              scope: _warehouse,
              status: StocktakeStatus.inProgress,
              startedBy: 'op1',
              expectedItemIds: ['a'],
            ),
            catalog: [laptop],
            places: _places,
            cameraInitiallyOn: false,
          ),
        ),
      ));
      await tester.pump();
      return stocktakes;
    }

    Future<void> typeCode(WidgetTester tester, String code) async {
      await tester.enterText(find.byType(TextField), code);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      await tester.pump();
    }

    testWidgets(
        'a code whose lookup failed is looked up again once back online',
        (tester) async {
      final catalogService = _FlakyCatalogService({'QA-z': scanner})
        ..offline = true;
      final stocktakes = await pumpSession(tester, catalogService);

      await typeCode(tester, 'QA-z');

      // The lookup failed: that is not the same as "not in the inventory".
      expect(find.text('Could not check this code'), findsOneWidget);
      expect(find.text('Unknown code'), findsNothing);
      expect(find.textContaining('Check your connection'), findsOneWidget);
      expect(stocktakes.calls, isEmpty);
      expect(catalogService.lookups, 1);

      // Still offline: it keeps trying rather than remembering a verdict.
      await typeCode(tester, 'QA-z');
      expect(catalogService.lookups, 2);
      expect(find.text('Could not check this code'), findsOneWidget);

      catalogService.offline = false;
      await typeCode(tester, 'QA-z');

      expect(catalogService.lookups, 3);
      expect(find.text('Could not check this code'), findsNothing);
      expect(find.text('Not expected here'), findsOneWidget);
      expect(stocktakes.calls, ['unexpected:z']);

      // Let the result banner's timer run out.
      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('a code the server does not know is asked about only once',
        (tester) async {
      final catalogService = _FlakyCatalogService(const {});
      final stocktakes = await pumpSession(tester, catalogService);

      await typeCode(tester, 'NOT-OURS');
      expect(find.text('Unknown code'), findsOneWidget);
      expect(catalogService.lookups, 1);

      await typeCode(tester, 'NOT-OURS');
      expect(catalogService.lookups, 1);
      expect(find.text('Unknown code'), findsOneWidget);
      expect(stocktakes.calls, isEmpty);

      await tester.pump(const Duration(seconds: 6));
    });
  });
}
