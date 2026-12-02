import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/screens/auth/login_screen.dart';

void main() {
  group('signInErrorMessage', () {
    test('a wrong password and an unknown email read exactly the same', () {
      const expected = 'Incorrect email or password.';
      for (final code in [
        'wrong-password',
        'user-not-found',
        // What current Firebase projects return for either mistake.
        'invalid-credential',
        'invalid-login-credentials',
        'INVALID_LOGIN_CREDENTIALS',
        'auth/invalid-credential',
      ]) {
        expect(signInErrorMessage(code), expected, reason: code);
      }
    });

    test('other known failures get their own plain message', () {
      expect(signInErrorMessage('user-disabled'),
          'This account has been disabled. Contact your administrator.');
      expect(signInErrorMessage('too-many-requests'),
          contains('try again'));
      expect(signInErrorMessage('too-many-requests'),
          contains('Too many attempts'));
      expect(signInErrorMessage('network-request-failed'),
          contains('Check your connection'));
      expect(signInErrorMessage('invalid-email'),
          'Enter a valid email address.');
    });

    test('anything else is a generic failure, never raw Firebase text', () {
      for (final code in ['internal-error', 'unknown', '', 'operation-not-allowed']) {
        expect(signInErrorMessage(code),
            'Could not sign in. Please try again.',
            reason: code);
      }
    });
  });

  group('password reset', () {
    test('does not reveal whether the address has an account', () {
      expect(passwordResetOutcomeFor('user-not-found'),
          PasswordResetOutcome.neutral);
      expect(passwordResetOutcomeFor('user-disabled'),
          PasswordResetOutcome.neutral);
      expect(
        passwordResetMessage(PasswordResetOutcome.neutral, 'a@example.com'),
        'If an account exists for a@example.com, a password reset link has '
        'been sent to it.',
      );
    });

    test('a request that was not sent is never reported as sent', () {
      final cases = {
        'network-request-failed': PasswordResetOutcome.noConnection,
        'too-many-requests': PasswordResetOutcome.tooManyRequests,
        'internal-error': PasswordResetOutcome.failed,
        'unknown': PasswordResetOutcome.failed,
      };
      cases.forEach((code, outcome) {
        expect(passwordResetOutcomeFor(code), outcome, reason: code);
        final message = passwordResetMessage(outcome, 'a@example.com');
        expect(message, contains('could not be sent'), reason: code);
        expect(message, isNot(contains('has been sent')), reason: code);
      });
      expect(
        passwordResetMessage(
            PasswordResetOutcome.noConnection, 'a@example.com'),
        contains('Check your connection'),
      );
      expect(
        passwordResetMessage(
            PasswordResetOutcome.tooManyRequests, 'a@example.com'),
        contains('too many attempts'),
      );
    });

    test('a malformed address is reported as such', () {
      expect(passwordResetOutcomeFor('invalid-email'),
          PasswordResetOutcome.invalidEmail);
      expect(
        passwordResetMessage(PasswordResetOutcome.invalidEmail, 'nope'),
        'Enter a valid email address.',
      );
    });
  });
}
