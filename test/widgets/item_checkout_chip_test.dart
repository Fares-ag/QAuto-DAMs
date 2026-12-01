import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/widgets/item_checkout_chip.dart';

InventoryItem _item({
  String? checkedOutBy,
  String? checkedOutToName,
  DateTime? dueBackAt,
}) =>
    InventoryItem(
      id: 'i1',
      assetId: 'A-1',
      name: 'Drill',
      categoryId: 'tools',
      departmentId: 'workshop',
      checkedOutBy: checkedOutBy,
      checkedOutAt: checkedOutBy == null ? null : DateTime(2026, 12, 1, 8),
      checkedOutToName: checkedOutToName,
      dueBackAt: dueBackAt,
    );

Future<void> _pump(WidgetTester tester, InventoryItem item, DateTime now) {
  return tester.pumpWidget(
    MaterialApp(
      home: Scaffold(body: ItemCheckoutChip(item: item, now: now)),
    ),
  );
}

void main() {
  final now = DateTime(2026, 12, 5, 10);

  test('holderLabel names the holder, or says checked out when unknown', () {
    expect(ItemCheckoutChip.holderLabel(_item()), isNull);
    expect(
      ItemCheckoutChip.holderLabel(_item(checkedOutBy: 'op1')),
      'Checked out',
    );
    expect(
      ItemCheckoutChip.holderLabel(
          _item(checkedOutBy: 'op1', checkedOutToName: ' Ahmed ')),
      'With Ahmed',
    );
  });

  test('dueLabel is Overdue after the due time and Due today on the day', () {
    InventoryItem due(DateTime at) =>
        _item(checkedOutBy: 'op1', dueBackAt: at);

    expect(ItemCheckoutChip.dueLabel(due(DateTime(2026, 12, 4, 23, 59)), now),
        'Overdue');
    expect(ItemCheckoutChip.dueLabel(due(DateTime(2026, 12, 5, 23, 59)), now),
        'Due today');
    expect(ItemCheckoutChip.dueLabel(due(DateTime(2026, 12, 9, 23, 59)), now),
        isNull);
    expect(ItemCheckoutChip.dueLabel(_item(checkedOutBy: 'op1'), now), isNull);
    // A due date left on an item that is not checked out means nothing.
    expect(
      ItemCheckoutChip.dueLabel(_item(dueBackAt: DateTime(2026, 12, 1)), now),
      isNull,
    );
  });

  testWidgets('shows nothing for an item that is not checked out',
      (tester) async {
    await _pump(tester, _item(), now);

    expect(find.byType(Text), findsNothing);
  });

  testWidgets('shows the holder and an Overdue pill when late', (tester) async {
    await _pump(
      tester,
      _item(
        checkedOutBy: 'op1',
        checkedOutToName: 'Ahmed',
        dueBackAt: DateTime(2026, 12, 3, 23, 59),
      ),
      now,
    );

    expect(find.text('With Ahmed'), findsOneWidget);
    expect(find.text('Overdue'), findsOneWidget);
  });

  testWidgets('shows only the holder when the item is not due yet',
      (tester) async {
    await _pump(
      tester,
      _item(
        checkedOutBy: 'op1',
        checkedOutToName: 'Ahmed',
        dueBackAt: DateTime(2026, 12, 20, 23, 59),
      ),
      now,
    );

    expect(find.text('With Ahmed'), findsOneWidget);
    expect(find.text('Overdue'), findsNothing);
    expect(find.text('Due today'), findsNothing);
  });
}
