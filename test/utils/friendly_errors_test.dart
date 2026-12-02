import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/utils/friendly_errors.dart';

FirebaseException _firestore(String code, [String? message]) =>
    FirebaseException(plugin: 'cloud_firestore', code: code, message: message);

void main() {
  test('offline, unavailable and timed-out failures are connection errors',
      () {
    expect(isConnectionError(_firestore('unavailable')), isTrue);
    expect(isConnectionError(_firestore('deadline-exceeded')), isTrue);
    expect(isConnectionError(_firestore('network-request-failed')), isTrue);
    expect(
      isConnectionError(_firestore('unknown',
          'Failed to get document because the client is offline.')),
      isTrue,
    );
    expect(isConnectionError(TimeoutException('no answer')), isTrue);
    expect(isConnectionError(Exception('SocketException: failed host lookup')),
        isTrue);
  });

  test('a refusal is not a connection error', () {
    expect(isConnectionError(_firestore('permission-denied')), isFalse);
    expect(isConnectionError(_firestore('not-found')), isFalse);
    expect(isConnectionError(_firestore('invalid-argument')), isFalse);
    expect(isConnectionError(ArgumentError('bad id')), isFalse);

    expect(isPermissionDeniedError(_firestore('permission-denied')), isTrue);
    expect(isPermissionDeniedError(_firestore('unavailable')), isFalse);
  });

  test('the message is plain words and never the exception text', () {
    final errors = <Object>[
      _firestore('unavailable', 'The service is currently unavailable.'),
      _firestore('permission-denied', 'Missing or insufficient permissions.'),
      ArgumentError('A document path must not contain "//"'),
      StateError('boom'),
    ];
    for (final error in errors) {
      final message = friendlyLoadError(error);
      expect(message, isNot(contains('Exception')));
      expect(message, isNot(contains('cloud_firestore')));
      expect(message, isNot(contains('//')));
      expect(message, isNot(contains('boom')));
      expect(message, endsWith('.'));
    }
    expect(friendlyLoadError(_firestore('unavailable')),
        'Check your connection and try again.');
    expect(friendlyLoadError(_firestore('permission-denied')),
        'Your account is not allowed to see this.');
    expect(friendlyLoadError(StateError('boom')),
        'Something went wrong. Please try again.');
  });
}
