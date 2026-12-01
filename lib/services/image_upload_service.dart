import 'dart:typed_data';

import 'package:firebase_storage/firebase_storage.dart';

/// Uploads images to Firebase Storage.
///
/// Everything goes through [uploadBytes] so the same code works on web and
/// mobile (no `dart:io` files), and every upload carries an explicit content
/// type, which the Storage rules require.
class ImageUploadService {
  ImageUploadService({FirebaseStorage? storage})
      : _storage = storage ?? FirebaseStorage.instance;

  final FirebaseStorage _storage;

  static const String pngContentType = 'image/png';
  static const String jpegContentType = 'image/jpeg';

  /// Best-effort content type for a picked image, from its MIME type or name.
  /// Falls back to JPEG, which is what the image picker re-encodes to.
  static String contentTypeFor({String? mimeType, String? fileName}) {
    const allowed = {'image/png', 'image/jpeg', 'image/webp'};
    if (mimeType != null && allowed.contains(mimeType.toLowerCase())) {
      return mimeType.toLowerCase();
    }
    final name = (fileName ?? '').toLowerCase();
    if (name.endsWith('.png')) return pngContentType;
    if (name.endsWith('.webp')) return 'image/webp';
    return jpegContentType;
  }

  static String _extensionFor(String contentType) {
    switch (contentType) {
      case 'image/png':
        return 'png';
      case 'image/webp':
        return 'webp';
      default:
        return 'jpg';
    }
  }

  /// Uploads an item photo and returns its download URL.
  Future<String> uploadItemImage(
    String itemId,
    Uint8List bytes, {
    String contentType = jpegContentType,
  }) {
    final fileName = 'items/$itemId/'
        '${DateTime.now().millisecondsSinceEpoch}.${_extensionFor(contentType)}';
    return uploadBytes(fileName, bytes, contentType: contentType);
  }

  /// Uploads [bytes] to [path] in Firebase Storage and returns the download
  /// URL.
  Future<String> uploadBytes(
    String path,
    Uint8List bytes, {
    required String contentType,
  }) async {
    try {
      final ref = _storage.ref().child(path);
      await ref.putData(bytes, SettableMetadata(contentType: contentType));
      return await ref.getDownloadURL();
    } catch (e) {
      throw Exception('Failed to upload file: $e');
    }
  }

  Future<void> deleteItemImage(String imageUrl) async {
    try {
      final ref = _storage.refFromURL(imageUrl);
      await ref.delete();
    } catch (e) {
      // Ignore errors when deleting
    }
  }
}
