// Stocktake (physical count) models and the pure counting logic behind the
// stocktake screens. Nothing in this file talks to Firebase except for the
// Timestamp type used when (de)serialising documents.

import 'dart:collection';

import 'package:cloud_firestore/cloud_firestore.dart';

import '../utils/qr_payload.dart';
import 'firestore_models.dart';

String _norm(String? value) => (value ?? '').trim().toLowerCase();

DateTime? _dateFrom(dynamic value) {
  if (value is Timestamp) return value.toDate();
  if (value is DateTime) return value;
  if (value is String) return DateTime.tryParse(value);
  if (value is int) return DateTime.fromMillisecondsSinceEpoch(value);
  return null;
}

List<String> _stringList(dynamic value) {
  if (value is! List) return <String>[];
  return value
      .map((e) => e?.toString() ?? '')
      .where((e) => e.isNotEmpty)
      .toList();
}

/// What a stocktake counts: everything in one location, or everything that
/// belongs to one department.
enum StocktakeScopeType {
  location('location', 'Location'),
  department('department', 'Department');

  const StocktakeScopeType(this.wireName, this.label);

  /// Value stored in Firestore.
  final String wireName;
  final String label;

  static StocktakeScopeType fromWire(String? value) =>
      value == department.wireName ? department : location;
}

class StocktakeScope {
  const StocktakeScope({
    required this.type,
    required this.id,
    required this.name,
  });

  final StocktakeScopeType type;

  /// The location/department document id, or the raw value stored on items
  /// when older items name a place that has no document.
  final String id;
  final String name;

  /// "Location: Main warehouse".
  String get label => '${type.label}: $name';

  /// The value on [item] that this kind of scope is compared against.
  String? valueOf(InventoryItem item) =>
      type == StocktakeScopeType.location ? item.locationId : item.departmentId;

  /// Items store either the document id (new items) or the name (imported
  /// and older items), in any letter case, so both are accepted.
  bool matches(InventoryItem item) {
    final value = _norm(valueOf(item));
    if (value.isEmpty) return false;
    return value == _norm(id) || value == _norm(name);
  }

  @override
  bool operator ==(Object other) =>
      other is StocktakeScope &&
      other.type == type &&
      other.id == id &&
      other.name == name;

  @override
  int get hashCode => Object.hash(type, id, name);
}

/// A scope the operator can choose, with how many items it currently holds.
class StocktakeScopeOption {
  const StocktakeScopeOption({required this.scope, required this.items});

  final StocktakeScope scope;
  final List<InventoryItem> items;

  int get itemCount => items.length;
}

/// Builds the list of scopes to choose from for [type].
///
/// [namesById] are the known location or department documents. Items that
/// name a place with no document (legacy data) get an option of their own, so
/// nothing is left uncountable. Items with no value at all are not included
/// in any option. Sorted by name.
List<StocktakeScopeOption> buildStocktakeScopeOptions({
  required StocktakeScopeType type,
  required Iterable<InventoryItem> items,
  required Map<String, String> namesById,
}) {
  final scopes = <StocktakeScope>[];
  final buckets = <StocktakeScope, List<InventoryItem>>{};
  final byKey = <String, StocktakeScope>{};

  void addScope(StocktakeScope scope) {
    scopes.add(scope);
    buckets[scope] = <InventoryItem>[];
    byKey.putIfAbsent(_norm(scope.id), () => scope);
    byKey.putIfAbsent(_norm(scope.name), () => scope);
  }

  namesById.forEach((id, name) {
    final trimmedName = name.trim();
    addScope(StocktakeScope(
      type: type,
      id: id,
      name: trimmedName.isEmpty ? id : trimmedName,
    ));
  });

  for (final item in items) {
    final raw = (type == StocktakeScopeType.location
                ? item.locationId
                : item.departmentId)
            ?.trim() ??
        '';
    if (raw.isEmpty) continue;
    var scope = byKey[_norm(raw)];
    if (scope == null) {
      scope = StocktakeScope(type: type, id: raw, name: raw);
      addScope(scope);
    }
    buckets[scope]!.add(item);
  }

  final options = [
    for (final scope in scopes)
      StocktakeScopeOption(scope: scope, items: buckets[scope]!),
  ];
  options.sort((a, b) =>
      a.scope.name.toLowerCase().compareTo(b.scope.name.toLowerCase()));
  return options;
}

/// Display names used to say where an item belongs.
class StocktakePlaceNames {
  const StocktakePlaceNames({
    this.locations = const {},
    this.departments = const {},
  });

  final Map<String, String> locations;
  final Map<String, String> departments;

  /// Where [item] belongs, in the terms of a [type] stocktake.
  String placeOf(StocktakeScopeType type, InventoryItem item) {
    if (type == StocktakeScopeType.location) {
      final value = item.locationId?.trim() ?? '';
      if (value.isEmpty) return 'No location set';
      return locations[value] ?? value;
    }
    final value = item.departmentId.trim();
    if (value.isEmpty) return 'No department set';
    return departments[value] ?? value;
  }
}

abstract final class StocktakeStatus {
  static const String inProgress = 'in_progress';
  static const String completed = 'completed';
  static const String cancelled = 'cancelled';
}

/// One row of a stocktake report. Stored on the document at completion for
/// missing and unexpected items, so the report still reads correctly after
/// the items themselves are moved, renamed or deleted.
class StocktakeLine {
  const StocktakeLine({
    required this.itemId,
    required this.assetId,
    required this.name,
    this.place,
  });

  factory StocktakeLine.fromItem(InventoryItem item, {String? place}) =>
      StocktakeLine(
        itemId: item.id,
        assetId: item.assetId,
        name: item.name,
        place: place,
      );

  factory StocktakeLine.fromJson(Map<String, dynamic> json) => StocktakeLine(
        itemId: json['itemId']?.toString() ?? '',
        assetId: json['assetId']?.toString() ?? '',
        name: json['name']?.toString() ?? '',
        place: json['place']?.toString(),
      );

  final String itemId;
  final String assetId;
  final String name;

  /// Where the item belongs (the stocktake's own scope for found and missing
  /// items, the item's home for unexpected ones).
  final String? place;

  Map<String, dynamic> toJson() => {
        'itemId': itemId,
        'assetId': assetId,
        'name': name,
        if (place != null) 'place': place,
      };
}

class Stocktake {
  const Stocktake({
    required this.id,
    required this.scope,
    required this.status,
    required this.startedBy,
    this.startedByName,
    this.startedAt,
    this.updatedAt,
    this.completedAt,
    this.completedBy,
    this.expectedItemIds = const [],
    this.foundItemIds = const [],
    this.unexpectedItemIds = const [],
    this.missingItems = const [],
    this.unexpectedItems = const [],
  });

  factory Stocktake.fromJson(String id, Map<String, dynamic> json) {
    List<StocktakeLine> lines(dynamic value) {
      if (value is! List) return const [];
      return value
          .whereType<Map>()
          .map((m) => StocktakeLine.fromJson(Map<String, dynamic>.from(m)))
          .toList();
    }

    final scopeId = json['scopeId']?.toString() ?? '';
    final scopeName = json['scopeName']?.toString() ?? '';
    return Stocktake(
      id: id,
      scope: StocktakeScope(
        type: StocktakeScopeType.fromWire(json['scopeType']?.toString()),
        id: scopeId,
        name: scopeName.isEmpty ? scopeId : scopeName,
      ),
      status: json['status']?.toString() ?? StocktakeStatus.inProgress,
      startedBy: json['startedBy']?.toString() ?? '',
      startedByName: json['startedByName']?.toString(),
      startedAt: _dateFrom(json['startedAt']),
      updatedAt: _dateFrom(json['updatedAt']),
      completedAt: _dateFrom(json['completedAt']),
      completedBy: json['completedBy']?.toString(),
      expectedItemIds: _stringList(json['expectedItemIds']),
      foundItemIds: _stringList(json['foundItemIds']),
      unexpectedItemIds: _stringList(json['unexpectedItemIds']),
      missingItems: lines(json['missingItems']),
      unexpectedItems: lines(json['unexpectedItems']),
    );
  }

  final String id;
  final StocktakeScope scope;
  final String status;

  /// Uid of the operator who started the count.
  final String startedBy;
  final String? startedByName;
  final DateTime? startedAt;
  final DateTime? updatedAt;
  final DateTime? completedAt;
  final String? completedBy;

  /// The items that were in scope when the count started.
  final List<String> expectedItemIds;
  final List<String> foundItemIds;
  final List<String> unexpectedItemIds;

  /// Snapshots written when the count is completed.
  final List<StocktakeLine> missingItems;
  final List<StocktakeLine> unexpectedItems;

  bool get isInProgress => status == StocktakeStatus.inProgress;
  bool get isCompleted => status == StocktakeStatus.completed;

  int get expectedCount => expectedItemIds.length;

  /// Found items that were actually expected (guards against stray ids).
  int get foundCount {
    final expected = expectedItemIds.toSet();
    return foundItemIds.toSet().where(expected.contains).length;
  }

  int get missingCount => expectedCount - foundCount;
  int get unexpectedCount => unexpectedItemIds.toSet().length;

  /// The document written when a count starts.
  Map<String, dynamic> toCreateJson() => {
        'status': status,
        'scopeType': scope.type.wireName,
        'scopeId': scope.id,
        'scopeName': scope.name,
        'startedBy': startedBy,
        if (startedByName != null) 'startedByName': startedByName,
        if (startedAt != null) 'startedAt': Timestamp.fromDate(startedAt!),
        if (startedAt != null) 'updatedAt': Timestamp.fromDate(startedAt!),
        'expectedItemIds': expectedItemIds,
        'expectedCount': expectedItemIds.length,
        'foundItemIds': foundItemIds,
        'unexpectedItemIds': unexpectedItemIds,
      };
}

/// What happened when a code was scanned during a count.
enum ScanOutcome {
  /// Expected here and counted just now.
  found,

  /// Expected here and already counted earlier.
  alreadyCounted,

  /// A real item that belongs somewhere else; recorded as unexpected.
  unexpected,

  /// Belongs somewhere else and was already recorded as unexpected.
  alreadyUnexpected,

  /// Not an item the app knows. Nothing is recorded.
  unknown,
}

class ScanResult {
  const ScanResult({required this.outcome, required this.payload, this.item});

  final ScanOutcome outcome;
  final QrPayload payload;

  /// The matched item, null for [ScanOutcome.unknown].
  final InventoryItem? item;

  /// Whether this scan changed the tally (and so needs saving).
  bool get changedTally =>
      outcome == ScanOutcome.found || outcome == ScanOutcome.unexpected;
}

/// The running state of one count: what is expected, what has been found and
/// what turned up that should not be here. Pure and synchronous, so every
/// scan is classified instantly, with or without a connection.
class StocktakeTally {
  StocktakeTally({
    required this.scope,
    required Iterable<String> expectedItemIds,
    required Iterable<InventoryItem> catalog,
    Iterable<String> foundItemIds = const [],
    Iterable<String> unexpectedItemIds = const [],
  }) {
    for (final item in catalog) {
      register(item);
    }
    final expected = <InventoryItem>[];
    for (final id in expectedItemIds.toSet()) {
      final item = _byId[id];
      if (item != null) {
        expected.add(item);
      } else {
        // Deleted since the count started: keep it so it is reported missing.
        _removedIds.add(id);
        expected.add(InventoryItem(
          id: id,
          assetId: id,
          name: 'Item removed from inventory',
          categoryId: '',
          departmentId: '',
        ));
      }
    }
    expected.sort(_byName);
    for (final item in expected) {
      _expected[item.id] = item;
    }
    _found.addAll(foundItemIds.where(_expected.containsKey));
    _unexpected
        .addAll(unexpectedItemIds.where((id) => !_expected.containsKey(id)));
  }

  final StocktakeScope scope;

  final Map<String, InventoryItem> _byId = {};
  final Map<String, InventoryItem> _byAssetId = {};
  final LinkedHashMap<String, InventoryItem> _expected =
      LinkedHashMap<String, InventoryItem>();
  final Set<String> _removedIds = {};
  final Set<String> _found = {};
  final Set<String> _unexpected = <String>{};

  static int _byName(InventoryItem a, InventoryItem b) {
    final byName = a.name.toLowerCase().compareTo(b.name.toLowerCase());
    return byName != 0 ? byName : a.assetId.compareTo(b.assetId);
  }

  /// Makes [item] known to the tally (used for items fetched after the count
  /// started, for example one created minutes ago on another device).
  void register(InventoryItem item) {
    _byId[item.id] = item;
    final assetId = _norm(item.assetId);
    if (assetId.isNotEmpty) _byAssetId.putIfAbsent(assetId, () => item);
  }

  /// The item a scanned code refers to, or null when it is not known.
  InventoryItem? lookup(QrPayload payload) {
    return _byId[payload.idCandidate] ??
        _byAssetId[_norm(payload.assetIdCandidate)];
  }

  /// Classifies a scanned (or typed) code and records the result.
  ScanResult scan(String code) {
    final payload = QrPayload.parse(code);
    final item = lookup(payload);
    if (item == null) {
      return ScanResult(outcome: ScanOutcome.unknown, payload: payload);
    }
    if (_expected.containsKey(item.id)) {
      final isNew = _found.add(item.id);
      return ScanResult(
        outcome: isNew ? ScanOutcome.found : ScanOutcome.alreadyCounted,
        payload: payload,
        item: item,
      );
    }
    final isNew = _unexpected.add(item.id);
    return ScanResult(
      outcome: isNew ? ScanOutcome.unexpected : ScanOutcome.alreadyUnexpected,
      payload: payload,
      item: item,
    );
  }

  /// Marks an expected item found without scanning it (damaged label).
  /// Returns false when the item is not expected or is already counted.
  bool markFound(String itemId) =>
      _expected.containsKey(itemId) && _found.add(itemId);

  /// Undoes a found mark. Returns false when it was not counted.
  bool unmarkFound(String itemId) => _found.remove(itemId);

  /// Removes an item from the unexpected list (scanned by mistake).
  bool removeUnexpected(String itemId) => _unexpected.remove(itemId);

  bool isExpected(String itemId) => _expected.containsKey(itemId);
  bool isFound(String itemId) => _found.contains(itemId);

  /// Whether [itemId] was expected but no longer exists in the inventory.
  bool isRemoved(String itemId) => _removedIds.contains(itemId);

  List<InventoryItem> get expected => _expected.values.toList();

  List<InventoryItem> get found =>
      _expected.values.where((i) => _found.contains(i.id)).toList();

  List<InventoryItem> get missing =>
      _expected.values.where((i) => !_found.contains(i.id)).toList();

  /// Unexpected items, most recently scanned first.
  List<InventoryItem> get unexpected => _unexpected
      .toList()
      .reversed
      .map((id) =>
          _byId[id] ??
          InventoryItem(
            id: id,
            assetId: id,
            name: 'Item removed from inventory',
            categoryId: '',
            departmentId: '',
          ))
      .toList();

  int get expectedCount => _expected.length;
  int get foundCount => _found.length;
  int get missingCount => _expected.length - _found.length;
  int get unexpectedCount => _unexpected.length;

  /// 0.0–1.0; an empty scope counts as complete.
  double get progress =>
      _expected.isEmpty ? 1.0 : _found.length / _expected.length;

  List<String> get foundItemIds => _found.toList();
  List<String> get unexpectedItemIds => _unexpected.toList();

  /// The report for the tally as it stands now.
  StocktakeReport toReport({
    required StocktakePlaceNames places,
    DateTime? startedAt,
    DateTime? completedAt,
  }) {
    return StocktakeReport(
      scope: scope,
      startedAt: startedAt,
      completedAt: completedAt,
      found: [
        for (final item in found)
          StocktakeLine.fromItem(item, place: scope.name),
      ],
      missing: [
        for (final item in missing)
          StocktakeLine.fromItem(item, place: scope.name),
      ],
      unexpected: [
        for (final item in unexpected)
          StocktakeLine.fromItem(
            item,
            place: _byId.containsKey(item.id)
                ? places.placeOf(scope.type, item)
                : null,
          ),
      ],
    );
  }
}

/// The outcome of a count, ready to show or export.
class StocktakeReport {
  const StocktakeReport({
    required this.scope,
    required this.found,
    required this.missing,
    required this.unexpected,
    this.startedAt,
    this.completedAt,
  });

  /// Rebuilds the report for a stored [stocktake].
  ///
  /// A completed count uses the missing/unexpected snapshots saved with it;
  /// found items (and anything still in progress) are resolved against the
  /// current [catalog].
  factory StocktakeReport.forStocktake(
    Stocktake stocktake, {
    required Iterable<InventoryItem> catalog,
    required StocktakePlaceNames places,
  }) {
    final live = StocktakeTally(
      scope: stocktake.scope,
      expectedItemIds: stocktake.expectedItemIds,
      catalog: catalog,
      foundItemIds: stocktake.foundItemIds,
      unexpectedItemIds: stocktake.unexpectedItemIds,
    ).toReport(
      places: places,
      startedAt: stocktake.startedAt,
      completedAt: stocktake.completedAt,
    );
    if (!stocktake.isCompleted) return live;
    return StocktakeReport(
      scope: stocktake.scope,
      startedAt: stocktake.startedAt,
      completedAt: stocktake.completedAt,
      found: live.found,
      missing: stocktake.missingItems.length == live.missing.length
          ? stocktake.missingItems
          : live.missing,
      unexpected: stocktake.unexpectedItems.length == live.unexpected.length
          ? stocktake.unexpectedItems
          : live.unexpected,
    );
  }

  final StocktakeScope scope;
  final DateTime? startedAt;
  final DateTime? completedAt;
  final List<StocktakeLine> found;
  final List<StocktakeLine> missing;
  final List<StocktakeLine> unexpected;

  int get expectedCount => found.length + missing.length;
}
