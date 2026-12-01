import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/custody/check_in_screen.dart';
import 'package:q_auto_inventory/screens/custody/check_out_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/widgets/handover_widgets.dart';

class _FakeStaffService implements StaffService {
  _FakeStaffService(this.staff);

  final List<StaffMember> staff;

  @override
  Future<List<StaffMember>> listStaff({bool activeOnly = true}) async => staff;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeHistoryService implements HistoryService {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _host(Widget screen, {List<StaffMember> staff = const []}) {
  return MultiProvider(
    providers: [
      Provider<StaffService>.value(value: _FakeStaffService(staff)),
      Provider<HistoryService>.value(value: _FakeHistoryService()),
    ],
    child: MaterialApp(home: screen),
  );
}

/// A small phone, so any row that cannot shrink shows up as an overflow
/// error (which fails the test).
void _usePhone(WidgetTester tester) {
  tester.view.physicalSize = const Size(360, 740);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

List<bool> _steps(WidgetTester tester) =>
    tester.widget<HandoverSteps>(find.byType(HandoverSteps)).steps;

void main() {
  const longName = StaffMember(
    id: 's1',
    displayName: 'Abdulrahman Al-Mansouri Al-Kuwari',
    email: 'abdulrahman.almansouri.alkuwari@example-company.com',
  );

  testWidgets('check-out fits a small phone and tracks progress',
      (tester) async {
    _usePhone(tester);
    final item = InventoryItem.fromJson('item1', {
      'assetId': 'QA-V-0021-LONG-ASSET-IDENTIFIER',
      'name': 'Pool SUV with a very long descriptive name for the fleet',
      'categoryId': 'fleet',
      'departmentId': 'ops',
    });

    await tester.pumpWidget(
        _host(CheckOutScreen(item: item), staff: const [longName]));
    await tester.pumpAndSettle();

    expect(find.text('Who is taking it?'), findsOneWidget);
    expect(find.text('Hand-over · step 1 of 3'), findsOneWidget);
    expect(_steps(tester), [false, false, false]);

    await tester.tap(find.text(longName.displayName));
    await tester.pumpAndSettle();

    expect(find.text('Hand the phone to ${longName.displayName}'),
        findsOneWidget);
    expect(find.text('Hand-over · step 2 of 3'), findsOneWidget);
    expect(_steps(tester), [true, false, false]);

    await tester.ensureVisible(find.text('Tomorrow'));
    await tester.tap(find.text('Tomorrow'));
    await tester.pumpAndSettle();

    // The due date is settled; only the signature is left.
    expect(find.text('Hand-over · step 3 of 3'), findsOneWidget);
    expect(_steps(tester), [true, true, false]);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull);
  });

  testWidgets('check-in names the holder and flags a late return',
      (tester) async {
    _usePhone(tester);
    final item = InventoryItem.fromJson('item2', {
      'assetId': 'QA-0311',
      'name': 'Laptop Dell Latitude 5440 with docking station and charger',
      'categoryId': 'it',
      'departmentId': 'ops',
      'checkedOutBy': 'operator-uid',
      'checkedOutAt': Timestamp.fromDate(DateTime(2026, 1, 5, 9)),
      'checkedOutToName': longName.displayName,
      'checkedOutToId': longName.id,
      'dueBackAt': Timestamp.fromDate(DateTime(2026, 1, 6, 23, 59, 59)),
    });

    await tester.pumpWidget(_host(CheckInScreen(item: item)));
    await tester.pumpAndSettle();

    expect(find.text('Check in from ${longName.displayName}'), findsOneWidget);
    expect(find.textContaining('overdue'), findsOneWidget);
    // Signing is optional on a return, so the button is ready straight away.
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNotNull);

    // Someone else returning it asks for their name.
    await tester.tap(find.byType(Switch));
    await tester.pumpAndSettle();
    expect(find.byType(TextField), findsNWidgets(2));
  });

  testWidgets('check-in copes with a check-out that recorded no holder',
      (tester) async {
    _usePhone(tester);
    final item = InventoryItem.fromJson('item3', {
      'assetId': 'QA-0877',
      'name': 'Aluminium ladder 3 m',
      'categoryId': 'tools',
      'departmentId': 'ops',
      'checkedOutBy': 'operator-uid',
    });

    await tester.pumpWidget(_host(CheckInScreen(item: item)));
    await tester.pumpAndSettle();

    expect(find.text('Check this item in'), findsOneWidget);
    expect(find.text('Holder not recorded'), findsOneWidget);
    // No holder to default to, so the name field is offered at once.
    expect(find.byType(Switch), findsNothing);
    expect(find.byType(TextField), findsNWidgets(2));
  });
}
