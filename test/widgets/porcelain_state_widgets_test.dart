import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/screens/auth/login_screen.dart';
import 'package:q_auto_inventory/widgets/confirmation_dialog.dart';
import 'package:q_auto_inventory/widgets/empty_state.dart';
import 'package:q_auto_inventory/widgets/error_retry_widget.dart';
import 'package:q_auto_inventory/widgets/network_error_widget.dart';
import 'package:q_auto_inventory/widgets/porcelain_layout.dart';

void main() {
  testWidgets('EmptyState shows its title, message and action', (tester) async {
    var tapped = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: EmptyState(
          icon: Icons.inbox_outlined,
          title: 'Nothing here',
          message: 'Items you add will appear here.',
          // A coloured iconColor is accepted but no longer tints the icon.
          iconColor: Colors.green,
          action: FilledButton(
            onPressed: () => tapped++,
            child: const Text('Add'),
          ),
        ),
      ),
    ));

    expect(find.text('Nothing here'), findsOneWidget);
    expect(find.text('Items you add will appear here.'), findsOneWidget);
    final icon = tester.widget<Icon>(find.byIcon(Icons.inbox_outlined));
    expect(icon.color, isNot(Colors.green));
    await tester.tap(find.text('Add'));
    expect(tapped, 1);
  });

  testWidgets('compact EmptyState fits inside a small card', (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(
        body: Center(
          child: SizedBox(
            width: 240,
            height: 220,
            child: EmptyState(
              icon: Icons.history,
              title: 'No history yet',
              message: 'Check-outs, returns and edits will appear here',
              compact: true,
            ),
          ),
        ),
      ),
    ));
    expect(tester.takeException(), isNull);
  });

  testWidgets('error and network widgets call onRetry', (tester) async {
    var retries = 0;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Column(
          children: [
            Expanded(
              child: ErrorRetryWidget(
                message: 'Could not load items',
                onRetry: () => retries++,
              ),
            ),
            Expanded(
              child: NetworkErrorWidget(
                message: 'No connection',
                onRetry: () => retries++,
              ),
            ),
          ],
        ),
      ),
    ));

    expect(find.text('Could not load items'), findsOneWidget);
    expect(find.text('Connection Error'), findsOneWidget);
    expect(find.text('No connection'), findsOneWidget);
    for (final button in find.text('Retry').evaluate().toList()) {
      await tester.tap(find.byWidget(button.widget));
    }
    expect(retries, 2);
  });

  testWidgets('ConfirmationDialog resolves true on confirm, false on cancel',
      (tester) async {
    final results = <bool>[];
    await tester.pumpWidget(MaterialApp(
      home: Builder(
        builder: (context) => Scaffold(
          body: Center(
            child: TextButton(
              onPressed: () async {
                results.add(await ConfirmationDialog.showDelete(context,
                    itemName: 'Torque wrench'));
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    ));

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    expect(find.text('Delete Item'), findsOneWidget);
    expect(find.textContaining('Torque wrench'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Delete'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();

    expect(results, [true, false]);
  });

  testWidgets('PorcelainPrimaryButton is disabled while loading',
      (tester) async {
    var taps = 0;
    Widget app({required bool loading}) => MaterialApp(
          home: Scaffold(
            body: PorcelainPrimaryButton(
              label: 'Save',
              loading: loading,
              onPressed: () => taps++,
            ),
          ),
        );

    await tester.pumpWidget(app(loading: false));
    await tester.tap(find.text('Save'));
    expect(taps, 1);

    await tester.pumpWidget(app(loading: true));
    expect(find.text('Save'), findsNothing);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
        isNull);
  });

  testWidgets('login fits a small phone without overflowing', (tester) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    await tester.pump();

    expect(tester.takeException(), isNull);
    expect(find.text('Forgot password?'), findsOneWidget);
    expect(find.text('Need an account? Contact your administrator.'),
        findsOneWidget);
  });

  testWidgets('page padding centres content on wide screens', (tester) async {
    late EdgeInsets narrow;
    late EdgeInsets wide;
    Widget probe(void Function(EdgeInsets) capture) => MaterialApp(
          home: Builder(builder: (context) {
            capture(porcelainPagePadding(context));
            return const SizedBox();
          }),
        );

    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    tester.view.physicalSize = const Size(390, 844);
    await tester.pumpWidget(probe((p) => narrow = p));
    tester.view.physicalSize = const Size(1400, 900);
    await tester.pumpWidget(probe((p) => wide = p));

    expect(narrow.left, 22);
    // 480-wide column in a 1400-wide window.
    expect(wide.left, (1400 - 480) / 2);
    expect(wide.right, wide.left);
  });
}
