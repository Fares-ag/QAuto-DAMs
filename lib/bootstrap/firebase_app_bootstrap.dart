import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/foundation.dart';

import '../firebase_options.dart';
import '../services/firebase_services.dart';

/// Build with `--dart-define=USE_FIREBASE_EMULATORS=true` to point the app at
/// the local Firebase emulators (ports from firebase.json) instead of the
/// live project, for testing. Off unless set, so normal builds are unaffected.
/// On an Android emulator also pass `--dart-define=FIREBASE_EMULATOR_HOST=10.0.2.2`.
/// The `*_EMULATOR_PORT` defines override a port when the emulators run on
/// non-default ones.
const bool _useEmulators = bool.fromEnvironment('USE_FIREBASE_EMULATORS');
const String _emulatorHost = String.fromEnvironment(
  'FIREBASE_EMULATOR_HOST',
  defaultValue: '127.0.0.1',
);
const int _authPort =
    int.fromEnvironment('AUTH_EMULATOR_PORT', defaultValue: 9099);
const int _firestorePort =
    int.fromEnvironment('FIRESTORE_EMULATOR_PORT', defaultValue: 8080);
const int _storagePort =
    int.fromEnvironment('STORAGE_EMULATOR_PORT', defaultValue: 9199);
const int _functionsPort =
    int.fromEnvironment('FUNCTIONS_EMULATOR_PORT', defaultValue: 5001);

/// The emulators' project: the one the seed script and the portal use. A
/// "demo-" id is never sent to production by the Firebase SDKs.
const String _emulatorProjectId = 'demo-qa';

/// Shared Firebase initialization for all app entry points.
Future<FirebaseBootstrapper> initializeFirebaseApp({
  bool enableOfflinePersistence = true,
}) async {
  final options = DefaultFirebaseOptions.currentPlatform;
  await Firebase.initializeApp(
    options: _useEmulators
        ? options.copyWith(projectId: _emulatorProjectId)
        : options,
  );
  if (!_useEmulators) await _activateAppCheck();
  final bootstrapper = FirebaseBootstrapper();
  bootstrapper.configureOfflinePersistence(enabled: enableOfflinePersistence);
  // After the settings above: setting them later would drop the emulator host.
  if (_useEmulators) await _connectEmulators();
  return bootstrapper;
}

Future<void> _connectEmulators() async {
  debugPrint('Firebase: using the local emulators at $_emulatorHost.');
  await FirebaseAuth.instance.useAuthEmulator(_emulatorHost, _authPort);
  FirebaseFirestore.instance
      .useFirestoreEmulator(_emulatorHost, _firestorePort);
  await FirebaseStorage.instance
      .useStorageEmulator(_emulatorHost, _storagePort);
  FirebaseFunctions.instance
      .useFunctionsEmulator(_emulatorHost, _functionsPort);
}

Future<void> _activateAppCheck() async {
  try {
    if (kIsWeb) {
      // Register a reCAPTCHA v3 site in Firebase Console → App Check before
      // production web deploy. Debug builds skip enforcement when unconfigured.
      if (kDebugMode) {
        debugPrint(
          'App Check: web debug — configure ReCaptchaV3Provider for production.',
        );
        return;
      }
      const siteKey = String.fromEnvironment(
        'RECAPTCHA_SITE_KEY',
        defaultValue: '',
      );
      if (siteKey.isEmpty) {
        // Activating with an empty key makes every request fail once App
        // Check enforcement is on. Build with
        // --dart-define=RECAPTCHA_SITE_KEY=<key> to enable it.
        debugPrint(
          'App Check: RECAPTCHA_SITE_KEY not set — App Check is NOT active.',
        );
        return;
      }
      await FirebaseAppCheck.instance.activate(
        webProvider: ReCaptchaV3Provider(siteKey),
      );
      return;
    }

    await FirebaseAppCheck.instance.activate(
      androidProvider:
          kDebugMode ? AndroidProvider.debug : AndroidProvider.playIntegrity,
      appleProvider:
          kDebugMode ? AppleProvider.debug : AppleProvider.deviceCheck,
    );
  } catch (e) {
    debugPrint('App Check activation skipped: $e');
  }
}
