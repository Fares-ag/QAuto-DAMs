import 'package:flutter/material.dart';

import '../../widgets/scanner_chrome.dart';
import 'qr_scanner_impl_mobile.dart' show QrCameraView;

/// Web scanner: live camera scanning when the browser allows it, with typed
/// code entry always available underneath.
class QrScannerBody extends StatelessWidget {
  const QrScannerBody({super.key, required this.onCodeScanned});

  final Future<void> Function(String code) onCodeScanned;

  @override
  Widget build(BuildContext context) {
    return ScannerStage(
      hint: 'Point at the QR label, or type the code below',
      camera: QrCameraView(
        onCodeScanned: onCodeScanned,
        errorBuilder: (context, error) => const ScannerCameraMessage(
          message: 'Camera scanning is not available in this browser. Allow '
              'camera access for this site, or type the code below.',
        ),
      ),
      onCodeEntered: onCodeScanned,
    );
  }
}
