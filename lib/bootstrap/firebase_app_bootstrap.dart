import 'package:firebase_app_check/firebase_app_check.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

import '../firebase_options.dart';
import '../services/firebase_services.dart';

/// Shared Firebase initialization for all app entry points.
Future<FirebaseBootstrapper> initializeFirebaseApp({
  bool enableOfflinePersistence = true,
}) async {
  await Firebase.initializeApp(
    options: DefaultFirebaseOptions.currentPlatform,
  );
  await _activateAppCheck();
  final bootstrapper = FirebaseBootstrapper();
  bootstrapper.configureOfflinePersistence(enabled: enableOfflinePersistence);
  return bootstrapper;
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
