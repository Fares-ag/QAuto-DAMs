import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

/// Full-screen camera scanner used on Android / iOS.
class QrScannerBody extends StatelessWidget {
  const QrScannerBody({super.key, required this.onCodeScanned});

  final Future<void> Function(String code) onCodeScanned;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: QrCameraView(onCodeScanned: onCodeScanned),
        ),
        Positioned(
          bottom: 32,
          left: 0,
          right: 0,
          child: Center(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
              decoration: BoxDecoration(
                color: Colors.black87,
                borderRadius: BorderRadius.circular(24),
              ),
              child: const Text(
                'Point camera at QR code',
                style: TextStyle(color: Colors.white, fontSize: 16),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Live camera preview that reports each scanned QR code once.
///
/// Shared by the mobile and web scanner bodies. [errorBuilder] replaces the
/// preview when the camera cannot be used (no permission, no camera,
/// unsupported browser).
class QrCameraView extends StatefulWidget {
  const QrCameraView({
    super.key,
    required this.onCodeScanned,
    this.errorBuilder,
  });

  final Future<void> Function(String code) onCodeScanned;
  final Widget Function(BuildContext context, MobileScannerException error)?
      errorBuilder;

  @override
  State<QrCameraView> createState() => _QrCameraViewState();
}

class _QrCameraViewState extends State<QrCameraView> {
  /// How long the same code is ignored after it was handled without
  /// navigating away. Stops a code that doesn't match any item (or a
  /// non-inventory QR such as a Wi-Fi code) from re-triggering the handler,
  /// and its error dialog, on every frame.
  static const Duration _sameCodeCooldown = Duration(seconds: 3);

  final MobileScannerController _controller = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );

  bool _isHandling = false;
  String? _lastScannedCode;
  Timer? _cooldownTimer;

  @override
  void dispose() {
    _cooldownTimer?.cancel();
    unawaited(_controller.dispose());
    super.dispose();
  }

  Future<void> _onDetect(BarcodeCapture capture) async {
    if (_isHandling) return;

    String? code;
    for (final barcode in capture.barcodes) {
      final value = barcode.rawValue;
      if (value != null && value.isNotEmpty) {
        code = value;
        break;
      }
    }
    if (code == null || code == _lastScannedCode) return;

    _isHandling = true;
    _lastScannedCode = code;
    _cooldownTimer?.cancel();

    // Pause the live camera session as soon as a code is captured, before
    // handing off to the caller (which usually navigates away). Otherwise the
    // camera keeps capturing and decoding frames throughout the route
    // transition and is only torn down when this widget is disposed.
    try {
      await _controller.pause();
    } catch (e) {
      debugPrint('QR scanner: failed to pause camera: $e');
    }

    try {
      await widget.onCodeScanned(code);
    } finally {
      _isHandling = false;
    }

    // Still here means the caller didn't navigate away (e.g. the code didn't
    // match an item) — resume scanning so the user can retry.
    if (!mounted) return;
    _cooldownTimer = Timer(_sameCodeCooldown, () => _lastScannedCode = null);
    try {
      await _controller.start();
    } catch (e) {
      debugPrint('QR scanner: failed to resume camera: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    return MobileScanner(
      controller: _controller,
      onDetect: _onDetect,
      errorBuilder: widget.errorBuilder ?? _defaultErrorBuilder,
      overlayBuilder: (context, constraints) =>
          _ScanFrame(shortestSide: constraints.biggest.shortestSide),
    );
  }

  static Widget _defaultErrorBuilder(
    BuildContext context,
    MobileScannerException error,
  ) {
    final denied =
        error.errorCode == MobileScannerErrorCode.permissionDenied;
    return ColoredBox(
      color: Colors.black,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.no_photography_outlined,
                  color: Colors.white, size: 56),
              const SizedBox(height: 16),
              Text(
                denied
                    ? 'Camera permission is required to scan QR codes. '
                        'Allow camera access in your device settings and '
                        'reopen the scanner.'
                    : 'The camera could not be started. Close the scanner '
                        'and try again.',
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white, fontSize: 16),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// White rounded square marking where to place the QR code.
class _ScanFrame extends StatelessWidget {
  const _ScanFrame({required this.shortestSide});

  final double shortestSide;

  @override
  Widget build(BuildContext context) {
    final size = shortestSide.isFinite
        ? (shortestSide * 0.7).clamp(120.0, 250.0)
        : 250.0;
    return Center(
      child: IgnorePointer(
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            border: Border.all(color: Colors.white, width: 4),
            borderRadius: BorderRadius.circular(16),
          ),
        ),
      ),
    );
  }
}
