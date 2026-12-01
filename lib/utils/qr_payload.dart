import 'dart:convert';

/// What a scanned (or typed) item code refers to.
///
/// Item labels encode a JSON envelope (`{"itemId":…,"assetId":…,"name":…}`).
/// Anything else is treated as a raw code that may be either a document id or
/// an asset id, which is how older labels and manual entry work.
class QrPayload {
  const QrPayload({required this.raw, this.itemId, this.assetId});

  factory QrPayload.parse(String code) {
    final raw = code.trim();
    try {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) {
        final itemId = decoded['itemId'];
        final assetId = decoded['assetId'];
        return QrPayload(
          raw: raw,
          itemId: itemId is String && itemId.trim().isNotEmpty
              ? itemId.trim()
              : null,
          assetId: assetId is String && assetId.trim().isNotEmpty
              ? assetId.trim()
              : null,
        );
      }
    } catch (_) {
      // Not JSON: a legacy raw code, handled below.
    }
    return QrPayload(raw: raw);
  }

  /// The scanned text, trimmed.
  final String raw;
  final String? itemId;
  final String? assetId;

  /// Whether the code came from an item label envelope.
  bool get isEnvelope => itemId != null || assetId != null;

  /// The value to try as a Firestore document id.
  String get idCandidate => itemId ?? raw;

  /// The value to try as an asset id.
  String get assetIdCandidate => assetId ?? raw;

  /// Short text to show the user for this code.
  String get displayCode => assetId ?? itemId ?? raw;
}
