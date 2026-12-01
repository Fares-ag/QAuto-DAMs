import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/widgets/porcelain.dart';
import 'package:q_auto_inventory/widgets/porcelain_item_row.dart';

InventoryItem _item({
  String name = 'Torque wrench 1/2 in',
  String? status = 'active',
  String? assignedTo,
  String? checkedOutBy,
  String? checkedOutToName,
  DateTime? dueBackAt,
}) =>
    InventoryItem(
      id: 'i1',
      assetId: 'QA-0142',
      name: name,
      categoryId: 'tools',
      departmentId: 'workshop',
      status: status,
      assignedTo: assignedTo,
      checkedOutBy: checkedOutBy,
      checkedOutAt: checkedOutBy == null ? null : DateTime(2026, 12, 1, 8),
      checkedOutToName: checkedOutToName,
      dueBackAt: dueBackAt,
    );

void main() {
  final now = DateTime(2026, 12, 5, 10);

  group('ItemRowSummary', () {
    test('an active, unassigned item is the outlined "Available"', () {
      final s = ItemRowSummary.of(_item(), now: now, place: 'Workshop');
      expect(s.pillLabel, 'Available');
      expect(s.pillTone, PorcelainPillTone.outline);
      expect(s.secondLine, 'QA-0142 · Workshop');
      expect(s.overdue, isFalse);
    });

    test('an active item assigned to someone is not called available', () {
      final s = ItemRowSummary.of(_item(assignedTo: 'Mona'),
          now: now, place: 'Workshop');
      expect(s.pillLabel, 'Assigned');
      expect(s.pillTone, PorcelainPillTone.soft);
      expect(s.secondLine, 'QA-0142 · Assigned to Mona');
    });

    test('other statuses keep their own label in the soft tone', () {
      final s = ItemRowSummary.of(_item(status: 'maintenance'), now: now);
      expect(s.pillLabel, 'Maintenance');
      expect(s.pillTone, PorcelainPillTone.soft);
      expect(s.secondLine, 'QA-0142');

      expect(ItemRowSummary.of(_item(status: null), now: now).pillLabel,
          'Unknown');
    });

    test('a checked-out item says who has it and when it is due', () {
      final s = ItemRowSummary.of(
        _item(
          checkedOutBy: 'op1',
          checkedOutToName: 'Ahmed Ali',
          dueBackAt: DateTime(2026, 12, 5, 23, 59, 59),
        ),
        now: now,
        place: 'Workshop',
      );
      expect(s.pillLabel, 'Out');
      expect(s.pillTone, PorcelainPillTone.soft);
      expect(s.secondLine, 'Ahmed Ali · due today');
      expect(s.overdue, isFalse);
    });

    test('an overdue item is the emphasised row', () {
      final s = ItemRowSummary.of(
        _item(
          checkedOutBy: 'op1',
          checkedOutToName: 'Sara Noor',
          dueBackAt: DateTime(2026, 12, 3, 23, 59, 59),
        ),
        now: now,
      );
      expect(s.pillLabel, 'Overdue');
      expect(s.pillTone, PorcelainPillTone.inverse);
      expect(s.secondLine, 'Sara Noor · 2 days overdue');
      expect(s.overdue, isTrue);
    });

    test('a check-out with no recorded holder or due date still reads', () {
      final s = ItemRowSummary.of(_item(checkedOutBy: 'op1'), now: now);
      expect(s.pillLabel, 'Out');
      expect(s.secondLine, 'Checked out');
    });
  });

  test('porcelainCount groups thousands', () {
    expect(porcelainCount(0), '0');
    expect(porcelainCount(999), '999');
    expect(porcelainCount(1934), '1,934');
    expect(porcelainCount(1234567), '1,234,567');
  });

  group('PorcelainItemRow', () {
    Future<void> pump(WidgetTester tester, InventoryItem item,
        {double width = 360}) async {
      tester.view.physicalSize = Size(width, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.all(20),
              child: PorcelainItemRow(
                item: item,
                place: 'Workshop',
                now: now,
                onTap: () {},
              ),
            ),
          ),
        ),
      );
    }

    testWidgets('fits a narrow phone with a very long name and status',
        (tester) async {
      await pump(
        tester,
        _item(
          name: 'Hydraulic four-post vehicle lift with alignment kit, bay 3',
          status: 'Awaiting disposal approval from finance',
        ),
        width: 320,
      );

      expect(tester.takeException(), isNull);
      expect(find.textContaining('Hydraulic four-post'), findsOneWidget);
    });

    testWidgets('an overdue row is the black card with an Overdue pill',
        (tester) async {
      await pump(
        tester,
        _item(
          checkedOutBy: 'op1',
          checkedOutToName: 'Sara Noor',
          dueBackAt: DateTime(2026, 12, 3, 23, 59, 59),
        ),
      );

      expect(tester.takeException(), isNull);
      expect(find.text('Overdue'), findsOneWidget);
      final card = tester.widget<PorcelainCard>(find.byType(PorcelainCard));
      expect(card.ink, isTrue);
      final name = tester.widget<Text>(find.text('Torque wrench 1/2 in'));
      expect(name.style?.color, Colors.white);
    });

    testWidgets('an available row stays white and opens on tap',
        (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: PorcelainItemRow(
              item: _item(),
              place: 'Workshop',
              now: now,
              onTap: () => taps++,
            ),
          ),
        ),
      );

      final card = tester.widget<PorcelainCard>(find.byType(PorcelainCard));
      expect(card.ink, isFalse);
      expect(find.text('Available'), findsOneWidget);
      await tester.tap(find.text('Torque wrench 1/2 in'));
      expect(taps, 1);
    });
  });

  testWidgets('filter chips, search field and header fit a narrow phone',
      (tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final controller = TextEditingController(text: 'wrench');
    addTearDown(controller.dispose);
    var cleared = 0;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                PorcelainPageHeader(
                  eyebrow: '1,934 assets',
                  title: 'Items',
                  actions: [
                    PorcelainIconButton(
                        icon: Icons.more_horiz, tooltip: 'More', onPressed: () {}),
                    PorcelainInkButton(
                        icon: Icons.add, tooltip: 'Add item', onPressed: () {}),
                  ],
                ),
                PorcelainSearchField(
                  controller: controller,
                  trailing: PorcelainFieldButton(
                      icon: Icons.tune, tooltip: 'Filters', onPressed: () {}),
                ),
                PorcelainFilterChip(
                  label: 'Overdue',
                  count: 2,
                  selected: true,
                  onTap: () => cleared++,
                ),
              ],
            ),
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    expect(find.text('Items'), findsOneWidget);
    await tester.tap(find.text('Overdue'));
    expect(cleared, 1);
    // The field's own clear button empties the search.
    await tester.tap(find.byTooltip('Clear search'));
    expect(controller.text, isEmpty);
  });
}
