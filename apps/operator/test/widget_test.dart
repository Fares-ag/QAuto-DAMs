import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:q_auto_inventory/screens/auth/login_screen.dart';

// LoginScreen is what every app shell (operator/finance/super_admin) shows
// before authentication, and its build() never touches Firebase — only the
// sign-in button handler does — so it can be pumped directly without mocks.
void main() {
  testWidgets('LoginScreen renders title and sign-in form', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));

    expect(find.text('Sign In'), findsNWidgets(2)); // heading + button
    expect(find.text('Enter your email and password to sign in!'),
        findsOneWidget);
    expect(find.text('Enter your email'), findsOneWidget);
    expect(find.text('Enter Password'), findsOneWidget);
  });

  testWidgets('LoginScreen validates empty fields on submit', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));

    // The form scrolls on short screens, so bring the button into view first.
    final signInButton = find.widgetWithText(FilledButton, 'Sign In');
    await tester.ensureVisible(signInButton);
    await tester.pumpAndSettle();
    await tester.tap(signInButton);
    await tester.pump();

    expect(find.text('Please enter your email'), findsOneWidget);
    expect(find.text('Please enter your password'), findsOneWidget);
  });
}
