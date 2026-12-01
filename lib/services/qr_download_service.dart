import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';

import 'file_download.dart';

class QrDownloadService {
  static Future<void> downloadQrCode(String data, String assetId) async {
    try {
      final qrCode = QrPainter(
        data: data,
        version: QrVersions.auto,
        eyeStyle: const QrEyeStyle(color: Colors.black),
        dataModuleStyle: const QrDataModuleStyle(color: Colors.black),
      );

      const size = 512.0;
      final picRecorder = ui.PictureRecorder();
      final canvas = Canvas(picRecorder);
      canvas.drawRect(
        const Rect.fromLTWH(0, 0, size, size),
        Paint()..color = Colors.white,
      );
      qrCode.paint(canvas, const Size(size, size));
      final picture = picRecorder.endRecording();
      final image = await picture.toImage(size.toInt(), size.toInt());
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      final pngBytes = byteData!.buffer.asUint8List();

      // Browser download on web, share sheet on mobile/desktop.
      final safeName = assetId.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
      await FileDownload.saveBytes(
        pngBytes,
        'qr_$safeName.png',
        mimeType: 'image/png',
        shareText: 'QR Code for $assetId',
      );
    } catch (e) {
      throw Exception('Failed to generate QR code image: $e');
    }
  }
}
