import 'dart:async';

import 'package:flutter/foundation.dart';

/// Disposes [notifiers] (text controllers, value notifiers) once a dialog or
/// sheet that used them has finished closing.
///
/// `showDialog` returns as soon as the route is popped, while its fields keep
/// building for the length of the closing animation. Disposing a controller
/// straight away makes those last frames throw "used after being disposed".
void disposeAfterClosing(Iterable<ChangeNotifier> notifiers) {
  final pending = notifiers.toList();
  Timer(const Duration(milliseconds: 600), () {
    for (final notifier in pending) {
      notifier.dispose();
    }
  });
}
