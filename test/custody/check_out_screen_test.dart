import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/custody/check_out_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';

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

Widget _app(List<StaffMember> staff) {
  final item = InventoryItem.fromJson('item1', {
    'assetId': 'QA-0001',
    'name': 'Torque wrench',
    'categoryId': 'tools',
    'departmentId': 'workshop',
  });
  return MultiProvider(
    providers: [
      Provider<StaffService>.value(value: _FakeStaffService(staff)),
      Provider<HistoryService>.value(value: _FakeHistoryService()),
    ],
    child: MaterialApp(home: CheckOutScreen(item: item)),
  );
}

FilledButton _submitButton(WidgetTester tester) =>
    tester.widget<FilledButton>(find.byType(FilledButton));

void main() {
  const ahmed = StaffMember(
      id: 's1', displayName: 'Ahmed Ali', email: 'ahmed@example.com');
  const sara =
      StaffMember(id: 's2', displayName: 'Sara Noor', email: 'sara@example.com');

  testWidgets('cannot check out before a person and a signature are given',
      (tester) async {
    await tester.pumpWidget(_app(const [ahmed, sara]));
    await tester.pumpAndSettle();

    expect(find.text('Torque wrench'), findsOneWidget);
    expect(_submitButton(tester).onPressed, isNull);

    await tester.tap(find.text('Ahmed Ali'));
    await tester.pumpAndSettle();

    // The button names the recipient but stays disabled until they sign.
    expect(find.text('Check out to Ahmed Ali'), findsOneWidget);
    expect(find.text('Get Ahmed Ali’s signature'), findsOneWidget);
    expect(_submitButton(tester).onPressed, isNull);
  });

  testWidgets('search narrows the staff list', (tester) async {
    await tester.pumpWidget(_app(const [ahmed, sara]));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, 'sar');
    await tester.pumpAndSettle();

    expect(find.text('Sara Noor'), findsOneWidget);
    expect(find.text('Ahmed Ali'), findsNothing);
  });

  testWidgets('someone not in the list can be named instead', (tester) async {
    await tester.pumpWidget(_app(const []));
    await tester.pumpAndSettle();

    expect(find.textContaining('No staff have been added yet'), findsOneWidget);
    await tester.tap(find.text('Someone not in the list'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'Visiting Tech');
    await tester.pumpAndSettle();

    expect(find.text('Check out to Visiting Tech'), findsOneWidget);
    expect(find.text('Get Visiting Tech’s signature'), findsOneWidget);
  });
}
