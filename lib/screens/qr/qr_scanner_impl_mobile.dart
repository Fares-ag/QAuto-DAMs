import 'dart:async';

import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../widgets/scanner_chrome.dart';

/// Camera scanner used on Android / iOS: the live camera on a dark stage,
/// with typed entry underneath for labels that will not scan.
class QrScannerBody extends StatelessWidget {
  const QrScannerBody({super.key, required this.onCodeScanned});

  final Future<void> Function(String code) onCodeScanned;

  @override
  Widget build(BuildContext context) {
    return ScannerStage(
      camera: QrCameraView(onCodeScanned: onCodeScanned),
      onCodeEntered: onCodeScanned,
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
    return ScannerCameraMessage(
      message: denied
          ? 'Camera permission is required to scan QR codes. '
              'Allow camera access in your device settings and '
              'reopen the scanner.'
          : 'The camera could not be started. Close the scanner '
              'and try again.',
    );
  }
}

/// Four rounded white corner brackets and a centre line marking where to
/// place the QR code.
class _ScanFrame extends StatelessWidget {
  const _ScanFrame({required this.shortestSide});

  final double shortestSide;

  @override
  Widget build(BuildContext context) {
    final size = shortestSide.isFinite
        ? (shortestSide * 0.7).clamp(120.0, 240.0)
        : 240.0;
    return Center(
      child: IgnorePointer(
        child: CustomPaint(
          size: Size.square(size),
          painter: const _ScanFramePainter(),
        ),
      ),
    );
  }
}

class _ScanFramePainter extends CustomPainter {
  const _ScanFramePainter();

  @override
  void paint(Canvas canvas, Size size) {
    final side = size.shortestSide;
    // Proportions of the 240px design frame, scaled for small strips.
    final arm = side * 0.2;
    final radius = side * 0.125;
    final stroke = (side / 60).clamp(2.5, 4.0);

    final corners = Paint()
      ..color = Colors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;

    // Top-left bracket; the other three are the same shape mirrored.
    final bracket = Path()
      ..moveTo(0, arm)
      ..lineTo(0, radius)
      ..arcToPoint(Offset(radius, 0), radius: Radius.circular(radius))
      ..lineTo(arm, 0);

    for (final flip in const [
      Offset(1, 1),
      Offset(-1, 1),
      Offset(1, -1),
      Offset(-1, -1),
    ]) {
      canvas.save();
      canvas.translate(
        flip.dx < 0 ? size.width : 0,
        flip.dy < 0 ? size.height : 0,
      );
      canvas.scale(flip.dx, flip.dy);
      canvas.drawPath(bracket, corners);
      canvas.restore();
    }

    final line = Paint()
      ..color = Colors.white.withValues(alpha: 0.9)
      ..strokeWidth = stroke * 0.75
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(side * 0.1, size.height / 2),
      Offset(size.width - side * 0.1, size.height / 2),
      line,
    );
  }

  @override
  bool shouldRepaint(_ScanFramePainter oldDelegate) => false;
}
