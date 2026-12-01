import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/widgets/custody_card.dart';

InventoryItem _item({bool out = true, String? holder = 'Ahmed Ali', DateTime? due}) {
  return InventoryItem.fromJson('i1', {
    'assetId': 'QA-0001',
    'name': 'Torque wrench',
    'categoryId': 'tools',
    'departmentId': 'workshop',
    if (out) 'checkedOutBy': 'operator-uid',
    if (out) 'checkedOutAt': Timestamp.fromDate(DateTime(2026, 12, 1, 8)),
    if (out && holder != null) 'checkedOutToName': holder,
    if (due != null) 'dueBackAt': Timestamp.fromDate(due),
  });
}

Future<void> _pump(WidgetTester tester, InventoryItem item, DateTime now) {
  return tester.pumpWidget(MaterialApp(
    home: Scaffold(body: CustodyCard(item: item, now: now)),
  ));
}

void main() {
  final now = DateTime(2026, 12, 3, 8);

  test('elapsedFraction measures the loan between check-out and due date', () {
    // Out 1 Dec 08:00, due 5 Dec 08:00, now 3 Dec 08:00: half way.
    final half = _item(due: DateTime(2026, 12, 5, 8));
    expect(CustodyCard.elapsedFraction(half, now), closeTo(0.5, 0.001));

    // Past the due date it is capped at full.
    final late = _item(due: DateTime(2026, 12, 2, 8));
    expect(CustodyCard.elapsedFraction(late, now), 1);

    // Nothing to measure without a due date.
    expect(CustodyCard.elapsedFraction(_item(), now), isNull);
  });

  testWidgets('an available item says so and shows no progress bar',
      (tester) async {
    await _pump(tester, _item(out: false), now);

    expect(find.text('Available'), findsOneWidget);
    expect(find.text('Not checked out'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsNothing);
  });

  testWidgets('a checked-out item names the holder, due date and progress',
      (tester) async {
    await _pump(tester, _item(due: DateTime(2026, 12, 5, 23, 59, 59)), now);

    expect(find.text('With Ahmed Ali'), findsOneWidget);
    expect(find.text('Back by 5 Dec 2026'), findsOneWidget);
    expect(find.text('Due in 2 days'), findsOneWidget);
    expect(find.byType(LinearProgressIndicator), findsOneWidget);
    // The action lives in the page's bottom bar, not in the card.
    expect(find.byType(FilledButton), findsNothing);
  });

  testWidgets('an overdue item says how late it is', (tester) async {
    await _pump(tester, _item(due: DateTime(2026, 12, 2, 23, 59, 59)), now);

    expect(find.text('With Ahmed Ali'), findsOneWidget);
    expect(find.text('1 day overdue'), findsOneWidget);
  });

  testWidgets('a legacy check-out without a holder still reads sensibly',
      (tester) async {
    await _pump(tester, _item(holder: null), now);

    expect(find.text('Checked out'), findsOneWidget);
    expect(find.textContaining('no due date'), findsOneWidget);
  });
}
