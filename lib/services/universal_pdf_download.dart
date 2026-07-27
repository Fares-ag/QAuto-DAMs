// lib/services/universal_pdf_download.dart

import 'dart:js_interop';
import 'package:flutter/foundation.dart';
import 'package:web/web.dart' as web;
import 'package:share_plus/share_plus.dart' as share_plus;

class UniversalPdfDownload {
  static Future<void> downloadPdf(Uint8List bytes, String filename) async {
    if (kIsWeb) {
      await _downloadForWeb(bytes, filename);
    } else {
      await _downloadForMobile(bytes, filename);
    }
  }

  static Future<void> _downloadForWeb(Uint8List bytes, String filename) async {
    // Web implementation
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
    // Mobile implementation using share_plus
    await share_plus.Share.shareXFiles([
      share_plus.XFile.fromData(bytes, name: filename, mimeType: 'application/pdf')
    ]);
  }
}

 


