// lib/services/file_download_web.dart

import 'dart:async';
import 'dart:js_interop';
import 'dart:typed_data';

import 'package:web/web.dart' as web;

class FileDownload {
  /// Starts a browser download of [bytes] as [filename].
  static Future<void> saveBytes(
    Uint8List bytes,
    String filename, {
    required String mimeType,
    String? shareText,
  }) async {
    final blob = web.Blob(
      [bytes.toJS].toJS,
      web.BlobPropertyBag(type: mimeType),
    );
    final url = web.URL.createObjectURL(blob);
    final anchor = web.HTMLAnchorElement()
      ..href = url
      ..download = filename
      ..style.display = 'none';
    web.document.body?.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // Revoke later: revoking right after click() can cancel the download.
    Timer(const Duration(seconds: 30), () => web.URL.revokeObjectURL(url));
  }
}
