// lib/services/file_download_io.dart

import 'dart:io';
import 'dart:typed_data';

import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

class FileDownload {
  /// Writes [bytes] to a temp file named [filename] and opens the share sheet.
  static Future<void> saveBytes(
    Uint8List bytes,
    String filename, {
    required String mimeType,
    String? shareText,
  }) async {
    final tempDir = await getTemporaryDirectory();
    final file = File('${tempDir.path}${Platform.pathSeparator}$filename');
    await file.writeAsBytes(bytes, flush: true);
    await Share.shareXFiles(
      [XFile(file.path, mimeType: mimeType, name: filename)],
      text: shareText,
    );
  }
}
