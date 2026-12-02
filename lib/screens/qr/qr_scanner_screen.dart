import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../navigation/app_router.dart';
import '../../services/firebase_services.dart';
import '../../utils/friendly_errors.dart';
import '../../utils/item_code_lookup.dart';
import '../../utils/qr_payload.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/scanner_chrome.dart';
import 'qr_scanner_impl_mobile.dart'
    if (dart.library.html) 'qr_scanner_impl_web.dart';

class QrScannerScreen extends StatefulWidget {
  const QrScannerScreen({super.key});

  @override
  State<QrScannerScreen> createState() => _QrScannerScreenState();
}

class _QrScannerScreenState extends State<QrScannerScreen> {
  bool _isHandling = false;

  Future<void> _handleScannedCode(String code) async {
    if (_isHandling) return;
    // Item QR codes encode a JSON envelope
    // ({"itemId":...,"assetId":...,"name":...}); anything else (an older
    // label, a typed code) is a raw document id or asset id. Parsing also
    // trims what was typed.
    final payload = QrPayload.parse(code);
    if (payload.raw.isEmpty) return;
    _isHandling = true;
    try {
      // Tries the code as a document id only when it can be one (a URL or
      // "IT/0042" cannot), then always as an asset id.
      final item = await findItemForPayload(
        context.read<CatalogService>(),
        payload,
      );
      if (!mounted) return;
      if (item != null) {
        Navigator.of(context).pushReplacementNamed(
          AppRouter.itemDetailsRoute,
          arguments: ItemDetailArgs(item: item),
        );
        return;
      }
      await _showErrorDialog(
        'Item not found',
        payload.itemId != null
            ? 'This label belongs to an item that no longer exists '
                '(${payload.displayCode}). It may have been deleted.'
            : 'No item found with code: ${_shorten(payload.displayCode)}',
      );
    } catch (e) {
      debugPrint('Scanner: could not look up "${payload.raw}": $e');
      if (mounted) {
        await _showErrorDialog(
          'Could not look up this code',
          isConnectionError(e)
              ? 'Check your connection and try again.'
              : 'Something went wrong. Please try again.',
        );
      }
    } finally {
      _isHandling = false;
    }
  }

  static String _shorten(String code) =>
      code.length <= 60 ? code : '${code.substring(0, 60)}…';

  Future<void> _showErrorDialog(String title, String message) {
    return showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // Dark stage with light status-bar icons; the close button and title
    // float over the top of the camera.
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: scannerGround,
        body: Stack(
          children: [
            Positioned.fill(
              child: QrScannerBody(onCodeScanned: _handleScannedCode),
            ),
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: SafeArea(
                bottom: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(18, 12, 18, 0),
                  child: Row(
                    children: [
                      PorcelainIconButton(
                        icon: Icons.close_rounded,
                        tooltip: 'Close scanner',
                        onPressed: () => Navigator.of(context).maybePop(),
                      ),
                      const Expanded(
                        child: Text(
                          'Scanning',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.1,
                            shadows: [
                              Shadow(color: Color(0x99000000), blurRadius: 8),
                            ],
                          ),
                        ),
                      ),
                      // Balances the close button so the title stays centred.
                      const SizedBox(width: 44),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

