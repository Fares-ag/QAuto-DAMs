// lib/services/simple_pdf_download_web.dart

import 'dart:js_interop';
import 'dart:typed_data';
import 'package:web/web.dart' as web;

class SimplePdfDownload {
  static Future<void> downloadPdf(Uint8List bytes, String filename) async {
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
}
