import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/foundation.dart';

import '../models/firestore_models.dart';

/// A set of item changes to fold into a list that is already on screen.
class ItemChangeBatch {
  const ItemChangeBatch({
    this.upserts = const <InventoryItem>[],
    this.removedIds = const <String>[],
  });

  /// Items that were added or modified.
  final List<InventoryItem> upserts;

  /// Ids of items that no longer exist.
  final List<String> removedIds;

  bool get isEmpty => upserts.isEmpty && removedIds.isEmpty;
}

/// Pure helpers for keeping an in-memory item list in step with Firestore
/// without re-reading the whole collection.
class ItemListSync {
  const ItemListSync._();

  /// How far behind "now" the change listener starts, to absorb a device
  /// clock that runs ahead of the server.
  static const Duration defaultSkewMargin = Duration(minutes: 5);

  /// The furthest back a listener is allowed to start.
  static const Duration defaultMaxLookback = Duration(hours: 24);

  /// Whether [candidate] should replace [current] for the same item.
  ///
  /// A missing `updatedAt` on the candidate means either a local write whose
  /// server timestamp is still pending (the newest possible state) or an item
  /// that has never been stamped, so it wins. Otherwise the later stamp wins,
  /// and a tie goes to the candidate.
  static bool isAtLeastAsFresh(InventoryItem candidate, InventoryItem current) {
    final candidateStamp = candidate.updatedAt;
    final currentStamp = current.updatedAt;
    if (candidateStamp == null || currentStamp == null) return true;
    return !candidateStamp.isBefore(currentStamp);
  }

  /// Whether [candidate] is known to be newer than [current]: both carry an
  /// `updatedAt` and the candidate's is later.
  static bool isStrictlyNewer(InventoryItem candidate, InventoryItem current) {
    final candidateStamp = candidate.updatedAt;
    final currentStamp = current.updatedAt;
    if (candidateStamp == null || currentStamp == null) return false;
    return candidateStamp.isAfter(currentStamp);
  }

  /// Returns [base] with [incoming] folded in by id and [removedIds] dropped.
  ///
  /// The order of [base] is kept. An incoming item replaces the entry with
  /// the same id unless the existing one is strictly newer. Items that are
  /// not in [base] are appended in the order given when [appendNew] is true
  /// and ignored otherwise (use false when [base] is a filtered subset).
  ///
  /// With [incomingMustBeNewer] an incoming item only replaces an existing
  /// one when it is provably newer ([isStrictlyNewer]). Use it when [base] is
  /// a fresh server copy and [incoming] is the list it replaces.
  static List<InventoryItem> merge(
    List<InventoryItem> base,
    Iterable<InventoryItem> incoming, {
    Iterable<String> removedIds = const <String>[],
    bool appendNew = true,
    bool incomingMustBeNewer = false,
  }) {
    final removed = removedIds is Set<String> ? removedIds : removedIds.toSet();
    final result = <InventoryItem>[];
    final indexById = <String, int>{};
    for (final item in base) {
      if (removed.contains(item.id)) continue;
      final existing = indexById[item.id];
      if (existing != null) {
        // Defensive: collapse a duplicate id already present in [base].
        if (isAtLeastAsFresh(item, result[existing])) result[existing] = item;
        continue;
      }
      indexById[item.id] = result.length;
      result.add(item);
    }
    for (final item in incoming) {
      if (removed.contains(item.id)) continue;
      final existing = indexById[item.id];
      if (existing != null) {
        final replace = incomingMustBeNewer
            ? isStrictlyNewer(item, result[existing])
            : isAtLeastAsFresh(item, result[existing]);
        if (replace) result[existing] = item;
      } else if (appendNew) {
        indexById[item.id] = result.length;
        result.add(item);
      }
    }
    return result;
  }

  /// Applies a live [batch] to [current]. Returns the same list instance when
  /// the batch is empty so callers can skip a rebuild.
  static List<InventoryItem> applyBatch(
    List<InventoryItem> current,
    ItemChangeBatch batch, {
    bool appendNew = true,
  }) {
    if (batch.isEmpty) return current;
    return merge(
      current,
      batch.upserts,
      removedIds: batch.removedIds,
      appendNew: appendNew,
    );
  }

  /// The most recent server stamp (`updatedAt`, else `createdAt`) in [items].
  static DateTime? latestStamp(Iterable<InventoryItem> items) {
    DateTime? latest;
    for (final item in items) {
      for (final stamp in [item.updatedAt, item.createdAt]) {
        if (stamp != null && (latest == null || stamp.isAfter(latest))) {
          latest = stamp;
        }
      }
    }
    return latest;
  }

  /// Where a change listener should start for a list holding [items].
  ///
  /// Prefers the newest stamp already in the list (a server time, so a wrong
  /// device clock does not matter), never later than [now], never further
  /// back than [maxLookback], and then steps back by [margin].
  static DateTime listenFrom(
    Iterable<InventoryItem> items, {
    required DateTime now,
    Duration margin = defaultSkewMargin,
    Duration maxLookback = defaultMaxLookback,
  }) {
    var since = latestStamp(items) ?? now;
    if (since.isAfter(now)) since = now;
    final earliest = now.subtract(maxLookback);
    if (since.isBefore(earliest)) since = earliest;
    return since.subtract(margin);
  }
}

/// Listens for items created or updated after a point in time and reports
/// them as [ItemChangeBatch]es.
///
/// Two small queries are watched (`updatedAt > since` and `createdAt > since`)
/// because a newly created item only carries `createdAt`. Reads are billed per
/// changed item, not per item in the collection.
///
/// Limits: an item deleted on another device is only reported if it had been
/// created or edited after the starting point; anything older disappears on
/// the next full refresh.
class ItemChangeFeed {
  ItemChangeFeed({FirebaseFirestore? firestore})
      : _firestore = firestore ?? FirebaseFirestore.instance;

  final FirebaseFirestore _firestore;
  final List<StreamSubscription<QuerySnapshot<Map<String, dynamic>>>> _subs =
      [];
  int _epoch = 0;

  static const List<String> _stampFields = <String>['updatedAt', 'createdAt'];

  CollectionReference<Map<String, dynamic>> get _items =>
      _firestore.collection('items');

  bool get isRunning => _subs.isNotEmpty;

  /// Starts (or restarts) listening for changes stamped after [since].
  ///
  /// [onError] is called once if a listener fails; the feed is stopped and
  /// the caller should fall back to manual refresh until it calls [start]
  /// again.
  void start({
    required DateTime since,
    required void Function(ItemChangeBatch batch) onChanges,
    void Function(Object error)? onError,
  }) {
    stop();
    final epoch = _epoch;
    final cutoff = Timestamp.fromDate(since);
    for (final field in _stampFields) {
      _subs.add(
        _items.where(field, isGreaterThan: cutoff).snapshots().listen(
          (snapshot) => _handleSnapshot(snapshot, epoch, onChanges),
          onError: (Object error, StackTrace stack) {
            if (epoch != _epoch) return;
            debugPrint('Item change feed ($field) failed: $error');
            stop();
            onError?.call(error);
          },
        ),
      );
    }
  }

  void _handleSnapshot(
    QuerySnapshot<Map<String, dynamic>> snapshot,
    int epoch,
    void Function(ItemChangeBatch batch) onChanges,
  ) {
    if (epoch != _epoch) return;
    final upserts = <InventoryItem>[];
    final leftQuery = <String>[];
    for (final change in snapshot.docChanges) {
      final data = change.doc.data();
      if (change.type == DocumentChangeType.removed || data == null) {
        leftQuery.add(change.doc.id);
      } else {
        upserts.add(InventoryItem.fromJson(change.doc.id, data));
      }
    }
    if (upserts.isNotEmpty) onChanges(ItemChangeBatch(upserts: upserts));
    // A document can drop out of the query without being deleted (its stamp
    // was rewritten), so confirm before telling the list to remove it.
    for (final id in leftQuery) {
      unawaited(_confirmRemoval(id, epoch, onChanges));
    }
  }

  Future<void> _confirmRemoval(
    String id,
    int epoch,
    void Function(ItemChangeBatch batch) onChanges,
  ) async {
    final batch = await refetch(id);
    if (batch == null || epoch != _epoch) return;
    onChanges(batch);
  }

  /// Looks one item up again and reports it as a batch: an upsert if it still
  /// exists, a removal if it does not. Returns null if the lookup failed (for
  /// example offline with nothing cached), in which case nothing is known.
  ///
  /// With [preferCache] the local cache is asked first, which costs no read
  /// and already reflects a delete made on this device.
  Future<ItemChangeBatch?> refetch(String id, {bool preferCache = false}) async {
    final ref = _items.doc(id);
    DocumentSnapshot<Map<String, dynamic>>? snapshot;
    if (preferCache) {
      try {
        snapshot = await ref.get(const GetOptions(source: Source.cache));
      } catch (_) {
        // Not in the local cache (normal on web); ask the server instead.
        snapshot = null;
      }
    }
    try {
      snapshot ??= await ref.get();
    } catch (e) {
      debugPrint('Item lookup for $id failed: $e');
      return null;
    }
    final data = snapshot.data();
    if (!snapshot.exists || data == null) {
      return ItemChangeBatch(removedIds: <String>[id]);
    }
    return ItemChangeBatch(
      upserts: <InventoryItem>[InventoryItem.fromJson(snapshot.id, data)],
    );
  }

  /// Stops listening. Safe to call more than once.
  void stop() {
    _epoch++;
    for (final sub in _subs) {
      unawaited(sub.cancel());
    }
    _subs.clear();
  }
}
