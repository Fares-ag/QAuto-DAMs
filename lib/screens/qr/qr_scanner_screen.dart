import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../navigation/app_router.dart';
import '../../services/firebase_services.dart';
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
    _isHandling = true;
    try {
      final catalog = context.read<CatalogService>();

      // Item QR codes encode a JSON envelope
      // ({"itemId":...,"assetId":...,"name":...}), not a bare ID — decode
      // it first, falling back to treating the whole scanned string as a
      // legacy raw ID/search term if it isn't JSON.
      String? itemId;
      String? assetId;
      try {
        final decoded = jsonDecode(code);
        if (decoded is Map<String, dynamic>) {
          itemId = decoded['itemId'] as String?;
          assetId = decoded['assetId'] as String?;
        }
      } catch (_) {
        // Not JSON — fall through to legacy raw-code handling below.
      }

      final item = await catalog.getItem(itemId ?? code);

      if (item != null && mounted) {
        Navigator.of(context).pushReplacementNamed(
          AppRouter.itemDetailsRoute,
          arguments: ItemDetailArgs(item: item),
        );
        return;
      }

      final items = await catalog.listItems(
          searchQuery: assetId ?? code, limit: 10);
      if (items.isNotEmpty && mounted) {
        Navigator.of(context).pushReplacementNamed(
          AppRouter.itemDetailsRoute,
          arguments: ItemDetailArgs(item: items.first),
        );
      } else if (mounted) {
        _showErrorDialog('Item not found', 'No item found with code: $code');
      }
    } catch (e) {
      if (mounted) {
        _showErrorDialog('Error', 'Failed to load item: $e');
      }
    } finally {
      _isHandling = false;
    }
  }

  void _showErrorDialog(String title, String message) {
    showDialog(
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
    return Scaffold(
      appBar: AppBar(
        title: const Text('Scan QR Code'),
      ),
      body: QrScannerBody(onCodeScanned: _handleScannedCode),
    );
  }
}

