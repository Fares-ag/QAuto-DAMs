import '../models/firestore_models.dart';
import '../services/firebase_services.dart';
import 'friendly_errors.dart';
import 'qr_payload.dart';

/// Whether [id] can be used as a Firestore document id. A scanned URL or an
/// asset id such as "IT/0042" cannot: a slash makes it a path, and asking
/// Firestore for it throws instead of returning "not found".
bool isUsableDocumentId(String id) {
  if (id.isEmpty || id.length > 200) return false;
  if (id.contains('/')) return false;
  if (id == '.' || id == '..') return false;
  if (id.length >= 4 && id.startsWith('__') && id.endsWith('__')) return false;
  return true;
}

/// Finds the item a scanned or typed code refers to: first as a document id
/// (when the code can be one), then as an asset id.
///
/// Returns null only when both lookups completed and found nothing. Throws
/// when the lookup could not be completed (offline, timed out, refused), so
/// callers can tell "not in the inventory" from "could not check".
Future<InventoryItem?> findItemForPayload(
  CatalogService catalog,
  QrPayload payload, {
  Duration? timeout,
}) async {
  Future<T> bounded<T>(Future<T> future) =>
      timeout == null ? future : future.timeout(timeout);

  Object? idError;
  StackTrace? idErrorStack;
  // A label envelope without an item id is not itself a document id.
  final id = payload.itemId ?? (payload.isEnvelope ? '' : payload.raw);
  if (isUsableDocumentId(id)) {
    try {
      final byId = await bounded(catalog.getItem(id));
      if (byId != null) return byId;
    } catch (error, stack) {
      // With no connection the asset-id lookup would only fail again.
      if (isConnectionError(error)) rethrow;
      idError = error;
      idErrorStack = stack;
    }
  }

  final assetId = payload.assetIdCandidate;
  if (assetId.isNotEmpty) {
    final byAssetId = await bounded(catalog.findItemByAssetId(assetId));
    if (byAssetId != null) return byAssetId;
  }
  if (idError != null) {
    Error.throwWithStackTrace(idError, idErrorStack ?? StackTrace.current);
  }
  return null;
}
