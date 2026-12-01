import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/widgets/porcelain_form.dart';

Widget _page({required double width, VoidCallback? onSubmit}) {
  return MediaQuery(
    data: MediaQueryData(size: Size(width, 720)),
    child: MaterialApp(
      home: PorcelainPage(
        title: 'Add item',
        eyebrow: 'A very long item name that should be cut off cleanly',
        bottomBar: PorcelainSubmitBar(
          label: 'Create item',
          onPressed: onSubmit ?? () {},
        ),
        children: [
          PorcelainFormCard(
            title: 'Basics',
            children: [
              TextFormField(
                decoration: const InputDecoration(labelText: 'Item Name *'),
              ),
              const SizedBox(height: 16),
              PorcelainDateField(
                label: 'Purchase Date',
                value: DateTime(2026, 12, 5),
                onTap: () {},
                onClear: () {},
              ),
              PorcelainSwitchRow(
                label: 'Available',
                value: true,
                onChanged: (_) {},
              ),
            ],
          ),
          for (var i = 0; i < 12; i++)
            PorcelainFormCard(
              title: 'Section $i',
              children: [
                TextFormField(
                  decoration: InputDecoration(labelText: 'Field $i'),
                ),
              ],
            ),
        ],
      ),
    ),
  );
}

void main() {
  testWidgets('the pinned button leaves room for the form above it',
      (tester) async {
    tester.view.physicalSize = const Size(360, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    var submitted = 0;

    await tester.pumpWidget(_page(width: 360, onSubmit: () => submitted++));
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    // The title and first card are on screen, so the bottom bar has not
    // swallowed the page.
    expect(find.text('Add item'), findsOneWidget);
    expect(find.text('Basics'), findsOneWidget);
    final button = tester.getRect(find.byType(FilledButton));
    expect(button.height, 58);
    expect(button.bottom, lessThanOrEqualTo(720));
    expect(tester.getRect(find.text('Add item')).bottom, lessThan(button.top));

    await tester.tap(find.byType(FilledButton));
    expect(submitted, 1);
  });

  testWidgets('every field is built, even far below the fold',
      (tester) async {
    tester.view.physicalSize = const Size(360, 720);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(_page(width: 360));
    await tester.pumpAndSettle();

    // Validation only sees fields that exist; a lazy list would drop these.
    expect(find.text('Field 11', skipOffstage: false), findsOneWidget);
  });

  testWidgets('content is held to a readable width on a wide window',
      (tester) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(_page(width: 1400));
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    final button = tester.getRect(find.byType(FilledButton));
    expect(button.width, lessThanOrEqualTo(porcelainFormMaxWidth));
    // Centred, not pinned to the left edge.
    expect(button.center.dx, closeTo(700, 1));
  });

  testWidgets('a busy submit bar cannot be pressed twice', (tester) async {
    var submitted = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        bottomNavigationBar: PorcelainSubmitBar(
          label: 'Save changes',
          busy: true,
          onPressed: () => submitted++,
        ),
      ),
    ));

    expect(find.text('Saving\u2026'), findsOneWidget);
    await tester.tap(find.byType(FilledButton));
    expect(submitted, 0);
  });

  testWidgets('date field shows the date, clears and opens the picker',
      (tester) async {
    var taps = 0;
    var clears = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: PorcelainDateField(
          label: 'Warranty Expiry',
          value: DateTime(2026, 12, 5),
          onTap: () => taps++,
          onClear: () => clears++,
        ),
      ),
    ));

    expect(find.text('5 Dec 2026'), findsOneWidget);
    await tester.tap(find.text('5 Dec 2026'));
    await tester.tap(find.byTooltip('Clear Warranty Expiry'));
    expect(taps, 1);
    expect(clears, 1);
  });
}
