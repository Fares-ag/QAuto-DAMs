import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/widgets/admin_porcelain.dart';
import 'package:q_auto_inventory/widgets/porcelain.dart';
import 'package:q_auto_inventory/widgets/porcelain_item_row.dart';

Future<void> _pumpAt(WidgetTester tester, Size size, Widget child) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(home: child));
  await tester.pumpAndSettle();
}

Widget _longRow({VoidCallback? onTap}) {
  return AdminRow(
    leading: const PorcelainAvatar(name: 'Abdulrahman Al-Something'),
    title: 'Abdulrahman Al-Something With A Very Long Family Name Indeed',
    lines: const [
      'a.very.long.email.address.for.testing@a-very-long-company-name.example',
      'Operations and Logistics Department · Senior Operator',
      '',
    ],
    status: const AdminStatusPill(active: false, inactiveLabel: 'Disabled'),
    trailing: [
      Switch(value: true, onChanged: (_) {}),
      AdminRowButton(
          icon: Icons.edit_outlined, tooltip: 'Edit', onPressed: () {}),
      AdminRowButton(
          icon: Icons.delete_outline, tooltip: 'Delete', onPressed: () {}),
    ],
    onTap: onTap,
  );
}

void main() {
  test('adminCountLabel handles singular, plural and thousands', () {
    expect(adminCountLabel(1, 'user'), '1 user');
    expect(adminCountLabel(24, 'user'), '24 users');
    expect(adminCountLabel(0, 'category', 'categories'), '0 categories');
    expect(adminCountLabel(1934, 'item'), '1,934 items');
  });

  testWidgets('a row with long text and three controls fits a narrow phone',
      (tester) async {
    await _pumpAt(
      tester,
      const Size(320, 640),
      Scaffold(
        body: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            AdminListCard(children: [_longRow(), _longRow()]),
          ],
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    // On a narrow screen the status pill sits under the text, so it is
    // still there but no longer competes with the controls for width.
    expect(find.text('Disabled'), findsNWidgets(2));
    expect(find.byType(Switch), findsNWidgets(2));
  });

  testWidgets('on a wide screen the status pill sits beside the controls',
      (tester) async {
    await _pumpAt(
      tester,
      const Size(1280, 800),
      Scaffold(body: AdminListCard(children: [_longRow()])),
    );

    expect(tester.takeException(), isNull);
    final pill = tester.getCenter(find.text('Disabled'));
    final title = tester.getCenter(find.textContaining('Abdulrahman').first);
    final toggle = tester.getCenter(find.byType(Switch));
    expect(pill.dx, greaterThan(title.dx));
    expect(pill.dx, lessThan(toggle.dx));
  });

  testWidgets('rows are tappable and empty grey lines are skipped',
      (tester) async {
    var taps = 0;
    await _pumpAt(
      tester,
      const Size(800, 600),
      Scaffold(body: AdminListCard(children: [_longRow(onTap: () => taps++)])),
    );

    await tester.tap(find.textContaining('a.very.long.email'));
    expect(taps, 1);
    // Title + two non-empty lines + the status label.
    expect(
        find.descendant(
            of: find.byType(AdminRow), matching: find.byType(Text)),
        findsNWidgets(5)); // includes the avatar initials
  });

  testWidgets('the page centres content and only shows Back when it can pop',
      (tester) async {
    await _pumpAt(
      tester,
      const Size(1600, 900),
      Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: FilledButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => AdminPage(
                    title: 'Departments',
                    eyebrow: '12 departments',
                    actions: [
                      AdminAddButton(label: 'Add department', onPressed: () {}),
                    ],
                    body: ListView(
                      children: const [
                        AdminListCard(children: [
                          AdminRow(
                            leading: AdminIconTile(Icons.apartment_rounded),
                            title: 'Workshop',
                          ),
                        ]),
                      ],
                    ),
                  ),
                ),
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    expect(find.text('Departments'), findsOneWidget);
    expect(find.text('12 departments'), findsOneWidget);
    // Wide screen: the add action is a labelled pill.
    expect(find.text('Add department'), findsOneWidget);
    // Content is held to the admin width instead of spanning the monitor.
    expect(tester.getSize(find.byType(AdminListCard)).width,
        lessThanOrEqualTo(adminMaxContentWidth));

    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    expect(find.text('Departments'), findsNothing);
  });

  testWidgets('on a phone the add action is a round button and nothing '
      'overflows', (tester) async {
    await _pumpAt(
      tester,
      const Size(360, 640),
      AdminPage(
        title: 'Departments',
        eyebrow: '12 departments',
        actions: [AdminAddButton(label: 'Add department', onPressed: () {})],
        body: const AdminMessage(
          icon: Icons.apartment_rounded,
          title: 'No departments found',
          message: 'Add a department to group items and people.',
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    expect(find.byType(PorcelainInkButton), findsOneWidget);
    expect(find.text('Add department'), findsNothing);
    // Root route: there is nowhere to go back to.
    expect(find.byTooltip('Back'), findsNothing);
  });

  testWidgets('confirm resolves true on confirm and false on cancel or '
      'dismiss', (tester) async {
    bool? result;
    await _pumpAt(
      tester,
      const Size(800, 600),
      Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: FilledButton(
              onPressed: () async {
                result = await showAdminConfirm(
                  context: context,
                  title: 'Delete category',
                  message: 'Are you sure you want to delete "Tools"?',
                  confirmLabel: 'Delete',
                  destructive: true,
                );
              },
              child: const Text('ask'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('ask'));
    await tester.pumpAndSettle();
    expect(find.text('Are you sure you want to delete "Tools"?'),
        findsOneWidget);
    await tester.tap(find.text('Delete'));
    await tester.pumpAndSettle();
    expect(result, isTrue);

    await tester.tap(find.text('ask'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(result, isFalse);

    await tester.tap(find.text('ask'));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(5, 5)); // the barrier
    await tester.pumpAndSettle();
    expect(result, isFalse);
  });

  testWidgets('a form dialog fits a narrow phone and returns its result',
      (tester) async {
    bool? result;
    final controller = TextEditingController();
    addTearDown(controller.dispose);
    await _pumpAt(
      tester,
      const Size(320, 568),
      Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: FilledButton(
              onPressed: () async {
                result = await showAdminDialog<bool>(
                  context: context,
                  title: 'Add location',
                  builder: (dialogContext) => Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      AdminField(
                        label: 'Name',
                        child: TextField(
                          controller: controller,
                          decoration: adminFieldDecoration(hintText: 'Yard B'),
                        ),
                      ),
                      const SizedBox(height: 14),
                      AdminField(
                        label: 'Department',
                        child: DropdownButtonFormField<String>(
                          isExpanded: true,
                          decoration: adminFieldDecoration(pill: true),
                          items: const [
                            DropdownMenuItem(
                                value: 'a',
                                child: Text(
                                    'A department with a very long name')),
                          ],
                          onChanged: (_) {},
                        ),
                      ),
                      const SizedBox(height: 14),
                      AdminSwitchRow(
                        label: 'Primary location',
                        hint: 'Shown first when choosing a location',
                        value: true,
                        onChanged: (_) {},
                      ),
                    ],
                  ),
                  actions: (dialogContext) => [
                    TextButton(
                      onPressed: () => Navigator.pop(dialogContext, false),
                      child: const Text('Cancel'),
                    ),
                    AdminPrimaryButton(
                      label: 'Save',
                      onPressed: () => Navigator.pop(dialogContext, true),
                    ),
                  ],
                );
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Add location'), findsOneWidget);
    expect(find.text('Name'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'Yard B');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(result, isTrue);
    expect(controller.text, 'Yard B');
  });
}
