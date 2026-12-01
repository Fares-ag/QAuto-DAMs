import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/models/stocktake.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_report_screen.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_session_screen.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_start_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/services/stocktake_service.dart';

class _FakeStocktakeService implements StocktakeService {
  final List<String> calls = <String>[];
  List<Stocktake> recent = const [];

  @override
  Stream<List<Stocktake>> watchRecent({int limit = 30}) =>
      Stream.value(recent);

  @override
  Future<void> recordFound(String stocktakeId, String itemId) async =>
      calls.add('found:$itemId');

  @override
  Future<void> removeFound(String stocktakeId, String itemId) async =>
      calls.add('unfound:$itemId');

  @override
  Future<void> recordUnexpected(String stocktakeId, String itemId) async =>
      calls.add('unexpected:$itemId');

  @override
  Future<void> removeUnexpected(String stocktakeId, String itemId) async =>
      calls.add('remove-unexpected:$itemId');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeCatalogService implements CatalogService {
  _FakeCatalogService(this.items, {this.locations = const []});

  final List<InventoryItem> items;
  final List<Location> locations;
  int serverLookups = 0;

  @override
  Future<List<InventoryItem>> listAllItems({
    String? departmentId,
    String? categoryId,
    int pageSize = 500,
  }) async =>
      items;

  @override
  Future<List<Location>> listLocations() async => locations;

  @override
  Future<InventoryItem?> getItem(String id) async {
    serverLookups++;
    return null;
  }

  @override
  Future<InventoryItem?> findItemByAssetId(String assetId) async => null;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeDepartmentService implements DepartmentService {
  @override
  Future<List<Department>> listDepartments(
          {bool includeInactive = true}) async =>
      const [Department(id: 'dep-it', name: 'IT')];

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
  final laptop = _item('a', 'Laptop', location: 'loc-wh');
  final drill = _item('b', 'Drill', location: 'loc-wh');
  final printer = _item('c', 'Printer', location: 'loc-office');
  final catalog = [laptop, drill, printer];

  // A small phone, where an overflowing layout would show up.
  void usePhone(WidgetTester tester) {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  Widget app({
    required Widget child,
    required _FakeStocktakeService stocktakes,
    required _FakeCatalogService catalogService,
  }) {
    return MultiProvider(
      providers: [
        Provider<StocktakeService>.value(value: stocktakes),
        Provider<CatalogService>.value(value: catalogService),
        Provider<DepartmentService>.value(value: _FakeDepartmentService()),
      ],
      child: MaterialApp(home: child),
    );
  }

  group('StocktakeSessionScreen', () {
    Future<_FakeStocktakeService> pumpSession(
      WidgetTester tester,
      _FakeCatalogService catalogService,
    ) async {
      usePhone(tester);
      final stocktakes = _FakeStocktakeService();
      await tester.pumpWidget(app(
        stocktakes: stocktakes,
        catalogService: catalogService,
        child: StocktakeSessionScreen(
          stocktake: const Stocktake(
            id: 's1',
            scope: _warehouse,
            status: StocktakeStatus.inProgress,
            startedBy: 'op1',
            expectedItemIds: ['a', 'b'],
          ),
          catalog: catalog,
          places: _places,
          cameraInitiallyOn: false,
        ),
      ));
      await tester.pump();
      return stocktakes;
    }

    Finder tab(String name) => find.byKey(ValueKey('stocktake-tab-$name'));

    void expectTabCount(String name, int count) => expect(
          find.descendant(of: tab(name), matching: find.text('$count')),
          findsOneWidget,
          reason: '$name tab should show $count',
        );

    Future<void> typeCode(WidgetTester tester, String code) async {
      await tester.enterText(find.byType(TextField), code);
      await tester.testTextInput.receiveAction(TextInputAction.done);
      await tester.pump();
      await tester.pump();
    }

    testWidgets('a typed code is counted and saved', (tester) async {
      final stocktakes = await pumpSession(tester, _FakeCatalogService(catalog));
      expect(find.text('0 of 2 found'), findsOneWidget);
      expectTabCount('toFind', 2);

      await typeCode(tester, 'QA-a');

      expect(find.text('Laptop · QA-a'), findsOneWidget,
          reason: 'result banner names the item');
      expect(find.text('1 of 2 found'), findsOneWidget);
      expectTabCount('toFind', 1);
      expectTabCount('found', 1);
      expect(stocktakes.calls, ['found:a']);

      await typeCode(tester, 'QA-a');
      expect(find.text('Already counted'), findsOneWidget);
      expect(stocktakes.calls, ['found:a'], reason: 'no double count');

      // Let the result banner's timer run out.
      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('an item from elsewhere is listed as unexpected',
        (tester) async {
      final stocktakes = await pumpSession(tester, _FakeCatalogService(catalog));

      await typeCode(tester, 'QA-c');

      expect(find.text('Not expected here'), findsOneWidget);
      expect(find.textContaining('Belongs to Office'), findsOneWidget);
      expectTabCount('unexpected', 1);
      expect(find.text('0 of 2 found'), findsOneWidget);
      expect(stocktakes.calls, ['unexpected:c']);

      await tester.tap(tab('unexpected'));
      await tester.pump();
      await tester.tap(find.byTooltip('Remove from this count'));
      await tester.pump();
      expectTabCount('unexpected', 0);
      expect(stocktakes.calls.last, 'remove-unexpected:c');

      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('an unknown code records nothing and is looked up once',
        (tester) async {
      final catalogService = _FakeCatalogService(catalog);
      final stocktakes = await pumpSession(tester, catalogService);

      await typeCode(tester, 'NOT-OURS');
      expect(find.text('Unknown code'), findsOneWidget);
      expect(stocktakes.calls, isEmpty);
      expect(catalogService.serverLookups, 1);

      await typeCode(tester, 'NOT-OURS');
      expect(catalogService.serverLookups, 1);

      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('an item can be marked found by hand and undone',
        (tester) async {
      final stocktakes = await pumpSession(tester, _FakeCatalogService(catalog));

      await tester.tap(find.text('Mark found').first);
      await tester.pump();
      expect(find.text('1 of 2 found'), findsOneWidget);
      expect(stocktakes.calls, ['found:b'], reason: 'Drill sorts first');

      await tester.tap(tab('found'));
      await tester.pump();
      await tester.tap(find.byTooltip('Not found after all'));
      await tester.pump();
      expect(find.text('0 of 2 found'), findsOneWidget);
      expect(stocktakes.calls.last, 'unfound:b');

      await tester.pump(const Duration(seconds: 6));
    });

    testWidgets('finishing asks first and says what will be missing',
        (tester) async {
      await pumpSession(tester, _FakeCatalogService(catalog));

      await tester.tap(find.text('Finish count'));
      await tester.pumpAndSettle();

      expect(find.text('Finish this count?'), findsOneWidget);
      expect(find.textContaining('2 items will be reported as missing'),
          findsOneWidget);
      await tester.tap(find.text('Keep counting'));
      await tester.pumpAndSettle();
      expect(find.text('0 of 2 found'), findsOneWidget);
    });
  });

  group('StocktakeStartScreen', () {
    testWidgets('lists places with item counts and counts in progress',
        (tester) async {
      usePhone(tester);
      final stocktakes = _FakeStocktakeService()
        ..recent = [
          Stocktake(
            id: 's1',
            scope: _warehouse,
            status: StocktakeStatus.inProgress,
            startedBy: 'op1',
            startedByName: 'Sam',
            startedAt: DateTime.now().subtract(const Duration(hours: 2)),
            expectedItemIds: const ['a', 'b'],
            foundItemIds: const ['a'],
          ),
        ];
      await tester.pumpWidget(app(
        stocktakes: stocktakes,
        catalogService: _FakeCatalogService(
          [...catalog, _item('d', 'Loose cable')],
          locations: const [
            Location(id: 'loc-wh', name: 'Warehouse'),
            Location(id: 'loc-office', name: 'Office'),
            Location(id: 'loc-empty', name: 'Annex'),
          ],
        ),
        child: const StocktakeStartScreen(),
      ));
      await tester.pump();
      await tester.pump();

      expect(find.text('In progress'), findsOneWidget);
      expect(find.textContaining('1 of 2 found'), findsOneWidget);
      expect(find.text('Resume'), findsOneWidget);

      await tester.scrollUntilVisible(find.text('Annex'), 200);
      expect(find.text('2 items'), findsOneWidget);
      expect(find.text('1 item'), findsOneWidget);
      expect(find.text('No items'), findsOneWidget);
      await tester.scrollUntilVisible(
          find.textContaining('no location set'), 200);
      expect(find.textContaining('1 item has no location set'), findsOneWidget);
    });

    testWidgets('earlier counts say in words how each one ended',
        (tester) async {
      usePhone(tester);
      final finishedAt = DateTime(2026, 11, 30, 16);
      final stocktakes = _FakeStocktakeService()
        ..recent = [
          Stocktake(
            id: 'clean',
            scope: _warehouse,
            status: StocktakeStatus.completed,
            startedBy: 'op1',
            completedAt: finishedAt,
            expectedItemIds: const ['a', 'b'],
            foundItemIds: const ['a', 'b'],
          ),
          Stocktake(
            id: 'short',
            scope: const StocktakeScope(
              type: StocktakeScopeType.location,
              id: 'loc-office',
              name: 'A very long location name that has to be cut short',
            ),
            status: StocktakeStatus.completed,
            startedBy: 'op1',
            completedAt: finishedAt,
            expectedItemIds: const ['a', 'b'],
            foundItemIds: const ['a'],
            unexpectedItemIds: const ['c'],
          ),
          Stocktake(
            id: 'dropped',
            scope: _warehouse,
            status: StocktakeStatus.cancelled,
            startedBy: 'op1',
            startedAt: finishedAt,
          ),
        ];
      await tester.pumpWidget(app(
        stocktakes: stocktakes,
        catalogService: _FakeCatalogService(
          catalog,
          locations: const [Location(id: 'loc-wh', name: 'Warehouse')],
        ),
        child: const StocktakeStartScreen(),
      ));
      await tester.pump();
      await tester.pump();

      expect(find.text('In progress'), findsNothing);
      await tester.scrollUntilVisible(find.text('Cancelled'), 200);
      // No colour is used: the outcome is the wording on the pill.
      expect(find.text('All found'), findsOneWidget);
      expect(find.text('1 missing'), findsOneWidget);
      expect(find.textContaining('1 unexpected'), findsOneWidget);
    });

    testWidgets('starting a place already being counted offers to resume',
        (tester) async {
      usePhone(tester);
      final stocktakes = _FakeStocktakeService()
        ..recent = const [
          Stocktake(
            id: 's1',
            scope: _warehouse,
            status: StocktakeStatus.inProgress,
            startedBy: 'op1',
            expectedItemIds: ['a', 'b'],
          ),
        ];
      await tester.pumpWidget(app(
        stocktakes: stocktakes,
        catalogService: _FakeCatalogService(
          catalog,
          locations: const [Location(id: 'loc-wh', name: 'Warehouse')],
        ),
        child: const StocktakeStartScreen(),
      ));
      await tester.pump();
      await tester.pump();

      await tester.scrollUntilVisible(find.text('2 items'), 200);
      await tester.tap(find.text('2 items'));
      await tester.pumpAndSettle();

      expect(find.text('Count Warehouse?'), findsOneWidget);
      expect(find.textContaining('already in progress'), findsOneWidget);
      expect(find.text('Start again'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.widgetWithText(FilledButton, 'Resume'),
        ),
        findsOneWidget,
      );
    });
  });

  testWidgets('StocktakeReportScreen shows the three results', (tester) async {
    usePhone(tester);
    await tester.pumpWidget(MaterialApp(
      home: StocktakeReportScreen(
        report: StocktakeReport(
          scope: _warehouse,
          completedAt: DateTime(2026, 12, 1, 17),
          found: const [
            StocktakeLine(itemId: 'a', assetId: 'QA-a', name: 'Laptop'),
          ],
          missing: const [
            StocktakeLine(itemId: 'b', assetId: 'QA-b', name: 'Drill'),
          ],
          unexpected: const [
            StocktakeLine(
                itemId: 'c', assetId: 'QA-c', name: 'Printer', place: 'Office'),
          ],
        ),
        countedBy: 'Sam',
        notice: 'No connection.',
      ),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Warehouse'), findsOneWidget);
    expect(find.text('1 of 2 expected items were found.'), findsOneWidget);
    expect(find.text('No connection.'), findsOneWidget);
    expect(find.text('Missing (1)'), findsOneWidget);
    expect(find.text('Drill'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Found (1)'), 200);
    expect(find.text('QA-c · belongs to Office'), findsOneWidget);
    expect(find.text('Laptop'), findsNothing, reason: 'found starts collapsed');
  });
}
