import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/custody/check_in_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';

class _FakeHistoryService implements HistoryService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _app({String? holder}) {
  final item = InventoryItem.fromJson('item1', {
    'assetId': 'QA-0001',
    'name': 'Torque wrench',
    'categoryId': 'tools',
    'departmentId': 'workshop',
    'checkedOutBy': 'operator-uid',
    if (holder != null) 'checkedOutToName': holder,
  });
  return MultiProvider(
    providers: [
      Provider<HistoryService>.value(value: _FakeHistoryService()),
    ],
    child: MaterialApp(home: CheckInScreen(item: item)),
  );
}

FilledButton _submitButton(WidgetTester tester) =>
    tester.widget<FilledButton>(find.byType(FilledButton));

void main() {
  testWidgets('"someone other than the holder" must be named before saving',
      (tester) async {
    await tester.pumpWidget(_app(holder: 'Ahmed Ali'));
    await tester.pumpAndSettle();

    // Returned by the holder: nothing more is needed.
    expect(find.text('Someone other than Ahmed Ali'), findsOneWidget);
    expect(_submitButton(tester).onPressed, isNotNull);

    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();

    // Switched on with no name: saving would record "Returned by Ahmed Ali".
    expect(find.text('Full name'), findsOneWidget);
    expect(find.textContaining('Enter the name of the person returning'),
        findsOneWidget);
    expect(_submitButton(tester).onPressed, isNull);

    await tester.enterText(
        find.widgetWithText(TextField, 'Full name'), '   ');
    await tester.pumpAndSettle();
    expect(_submitButton(tester).onPressed, isNull,
        reason: 'spaces are not a name');

    await tester.enterText(
        find.widgetWithText(TextField, 'Full name'), 'Sara Noor');
    await tester.pumpAndSettle();
    expect(find.textContaining('Enter the name of the person returning'),
        findsNothing);
    expect(_submitButton(tester).onPressed, isNotNull);

    // Switching it back off needs no name either.
    await tester.enterText(find.widgetWithText(TextField, 'Full name'), '');
    await tester.pumpAndSettle();
    expect(_submitButton(tester).onPressed, isNull);
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(_submitButton(tester).onPressed, isNotNull);
  });

  testWidgets('with no recorded holder the name stays optional',
      (tester) async {
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    expect(find.byType(Switch), findsNothing);
    expect(find.text('Name (optional)'), findsOneWidget);
    expect(_submitButton(tester).onPressed, isNotNull);
  });

  testWidgets('the form can be left while nothing is being saved',
      (tester) async {
    await tester.pumpWidget(_app(holder: 'Ahmed Ali'));
    await tester.pumpAndSettle();

    // The guard that blocks back while "Saving…" is in place and open.
    final scope = tester.widget<PopScope>(find.byType(PopScope));
    expect(scope.canPop, isTrue);
  });
}
