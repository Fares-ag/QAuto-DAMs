import 'dart:async';

import 'package:firebase_core/firebase_core.dart';

import 'network_utils.dart';

/// Plain-language handling of load failures, so screens never print a raw
/// exception at the user.

/// Whether [error] means the server could not be reached (offline, timed
/// out, service unavailable) rather than the request being refused.
bool isConnectionError(Object error) {
  if (error is TimeoutException) return true;
  if (error is FirebaseException) {
    switch (error.code) {
      case 'unavailable':
      case 'deadline-exceeded':
      case 'network-request-failed':
        return true;
      case 'permission-denied':
      case 'unauthenticated':
      case 'not-found':
      case 'invalid-argument':
        return false;
    }
    final message = (error.message ?? '').toLowerCase();
    if (message.contains('offline')) return true;
  }
  return NetworkUtils.isNetworkError(error);
}

/// Whether the server refused the request for lack of access.
bool isPermissionDeniedError(Object error) =>
    error is FirebaseException &&
    (error.code == 'permission-denied' || error.code == 'unauthenticated');

/// One short sentence saying what to do about a failed load.
String friendlyLoadError(Object error) {
  if (isPermissionDeniedError(error)) {
    return 'Your account is not allowed to see this.';
  }
  if (isConnectionError(error)) {
    return 'Check your connection and try again.';
  }
  return 'Something went wrong. Please try again.';
}
