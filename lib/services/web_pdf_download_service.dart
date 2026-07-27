// lib/services/web_pdf_download_service.dart

import 'dart:js_interop';
import 'package:flutter/foundation.dart';
// Web-specific imports (only available on web)
import 'package:web/web.dart' as web;
// Mobile-specific imports
import 'package:share_plus/share_plus.dart' as share_plus;

class WebPdfDownloadService {
  static Future<void> downloadPdf(Uint8List bytes, String filename) async {
    if (kIsWeb) {
      await _downloadForWeb(bytes, filename);
    } else {
      await _downloadForMobile(bytes, filename);
    }
  }

  static Future<void> _downloadForWeb(Uint8List bytes, String filename) async {
    final blob = web.Blob(
      [bytes.toJS].toJS,
      web.BlobPropertyBag(type: 'application/pdf'),
    );
    final url = web.URL.createObjectURL(blob);
    web.HTMLAnchorElement()
      ..href = url
      ..download = filename
      ..click();
    web.URL.revokeObjectURL(url);
  }

  static Future<void> _downloadForMobile(Uint8List bytes, String filename) async {
    await share_plus.Share.shareXFiles([
      share_plus.XFile.fromData(bytes, name: filename, mimeType: 'application/pdf')
    ]);
  }
}


