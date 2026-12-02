import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/widgets/portal_access_gate.dart';

FirebaseException _firestore(String code, [String? message]) =>
    FirebaseException(plugin: 'cloud_firestore', code: code, message: message);

void main() {
  test('a failed check because of the network is not a refusal', () {
    expect(portalAccessForFailure(_firestore('unavailable')),
        PortalAccess.unreachable);
    expect(
      portalAccessForFailure(_firestore('unknown',
          'Failed to get document because the client is offline.')),
      PortalAccess.unreachable,
    );
    expect(portalAccessForFailure(TimeoutException('no answer')),
        PortalAccess.unreachable);
  });

  test('the rules refusing the profile read is a refusal', () {
    // What a disabled account gets when it reads its own users/{uid}.
    expect(portalAccessForFailure(_firestore('permission-denied')),
        PortalAccess.denied);
    expect(portalAccessForFailure(StateError('boom')), PortalAccess.denied);
  });

  test('the no-access wording is also true for a disabled account', () {
    final message = portalNoAccessMessage('sam@example.com');
    expect(message, startsWith('sam@example.com is not set up for this '));
    expect(message, contains('or has been disabled'));
    expect(portalNoAccessMessage(null), startsWith('This account is not '));
  });
}
