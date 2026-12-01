import 'dart:convert';
import 'dart:typed_data';

import 'package:cloud_firestore/cloud_firestore.dart';

import '../models/stocktake.dart';
import 'csv_export_service.dart';
import 'file_download.dart';

/// Thrown when a scope holds more items than one stocktake can track.
/// [toString] is the user-facing message.
class StocktakeTooLargeException implements Exception {
  const StocktakeTooLargeException(this.itemCount);

  final int itemCount;

  @override
  String toString() =>
      'This scope has $itemCount items, more than one stocktake can hold '
      '(${StocktakeService.maxExpectedItems}). Count it by location or in '
      'smaller departments instead.';
}

/// A stocktake that has just been started locally.
class StartedStocktake {
  const StartedStocktake({required this.stocktake, required this.saved});

  final Stocktake stocktake;

  /// Completes when the server has accepted the new document. While offline
  /// this stays pending (Firestore keeps the write and sends it later); it
  /// fails if the write is refused, for example for lack of permission.
  final Future<void> saved;
}

/// Reads and writes `stocktakes/{id}`.
///
/// Document shape:
/// ```
/// status            'in_progress' | 'completed' | 'cancelled'
/// scopeType         'location' | 'department'
/// scopeId, scopeName
/// startedBy         uid (must be the caller; frozen by the rules)
/// startedByName     display name, for lists
/// startedAt, updatedAt, completedAt, completedBy
/// expectedItemIds   item ids in scope when the count started
/// expectedCount
/// foundItemIds      grows with each scan (arrayUnion)
/// unexpectedItemIds items scanned here that belong elsewhere
/// -- written on completion --
/// foundCount, missingCount, unexpectedCount
/// missingItems      [{itemId, assetId, name, place}]
/// unexpectedItems   [{itemId, assetId, name, place}]
/// ```
///
/// Every write method returns the Firestore future as-is. While the device is
/// offline those futures do not complete until it reconnects, so screens
/// should not block on them: update local state first, then listen for an
/// error.
class StocktakeService {
  StocktakeService(this._firestore);

  /// Item ids are stored on the document, which Firestore caps at 1 MiB.
  static const int maxExpectedItems = 10000;

  /// Above this many lines the missing/unexpected snapshots are not stored
  /// (the report is then rebuilt from the item list instead).
  static const int maxSnapshotLines = 1500;

  final FirebaseFirestore _firestore;

  CollectionReference<Map<String, dynamic>> get _stocktakes =>
      _firestore.collection('stocktakes');

  /// Most recently started counts first, in any status.
  Stream<List<Stocktake>> watchRecent({int limit = 30}) {
    return _stocktakes
        .orderBy('startedAt', descending: true)
        .limit(limit)
        .snapshots()
        .map((snapshot) => snapshot.docs
            .map((doc) => Stocktake.fromJson(doc.id, doc.data()))
            .toList());
  }

  Future<Stocktake?> get(String id) async {
    final doc = await _stocktakes.doc(id).get();
    final data = doc.data();
    if (!doc.exists || data == null) return null;
    return Stocktake.fromJson(doc.id, data);
  }

  /// Starts a count. The returned stocktake is usable immediately; see
  /// [StartedStocktake.saved] for the write itself.
  StartedStocktake start({
    required StocktakeScope scope,
    required List<String> expectedItemIds,
    required String startedBy,
    String? startedByName,
  }) {
    if (expectedItemIds.length > maxExpectedItems) {
      throw StocktakeTooLargeException(expectedItemIds.length);
    }
    final doc = _stocktakes.doc();
    final stocktake = Stocktake(
      id: doc.id,
      scope: scope,
      status: StocktakeStatus.inProgress,
      startedBy: startedBy,
      startedByName: startedByName,
      // Device time rather than a server timestamp, so a count started
      // offline sorts and displays correctly straight away.
      startedAt: DateTime.now(),
      expectedItemIds: List.unmodifiable(expectedItemIds),
    );
    return StartedStocktake(
      stocktake: stocktake,
      saved: doc.set(stocktake.toCreateJson()),
    );
  }

  Future<void> recordFound(String stocktakeId, String itemId) =>
      _stocktakes.doc(stocktakeId).update({
        'foundItemIds': FieldValue.arrayUnion([itemId]),
        'updatedAt': Timestamp.now(),
      });

  Future<void> removeFound(String stocktakeId, String itemId) =>
      _stocktakes.doc(stocktakeId).update({
        'foundItemIds': FieldValue.arrayRemove([itemId]),
        'updatedAt': Timestamp.now(),
      });

  Future<void> recordUnexpected(String stocktakeId, String itemId) =>
      _stocktakes.doc(stocktakeId).update({
        'unexpectedItemIds': FieldValue.arrayUnion([itemId]),
        'updatedAt': Timestamp.now(),
      });

  Future<void> removeUnexpected(String stocktakeId, String itemId) =>
      _stocktakes.doc(stocktakeId).update({
        'unexpectedItemIds': FieldValue.arrayRemove([itemId]),
        'updatedAt': Timestamp.now(),
      });

  /// Writes the whole count again (creating the document if the first save
  /// never arrived). Used to recover after a failed write.
  Future<void> saveSnapshot(
    Stocktake stocktake, {
    required List<String> foundItemIds,
    required List<String> unexpectedItemIds,
  }) =>
      _stocktakes.doc(stocktake.id).set(
        {
          ...stocktake.toCreateJson(),
          'foundItemIds': foundItemIds,
          'unexpectedItemIds': unexpectedItemIds,
          'updatedAt': Timestamp.now(),
        },
        SetOptions(merge: true),
      );

  /// Closes a count and stores its result. After this the rules only let an
  /// admin change the document.
  Future<void> complete(
    String stocktakeId, {
    required String completedBy,
    required StocktakeReport report,
  }) {
    final now = Timestamp.now();
    return _stocktakes.doc(stocktakeId).update(
          completionUpdate(report, completedBy: completedBy, at: now),
        );
  }

  /// The fields written by [complete]. Exposed for tests.
  static Map<String, dynamic> completionUpdate(
    StocktakeReport report, {
    required String completedBy,
    required Timestamp at,
  }) {
    List<Map<String, dynamic>> snapshot(List<StocktakeLine> lines) =>
        lines.length > maxSnapshotLines
            ? const []
            : lines.map((l) => l.toJson()).toList();

    return {
      'status': StocktakeStatus.completed,
      'completedAt': at,
      'completedBy': completedBy,
      'updatedAt': at,
      'foundCount': report.found.length,
      'missingCount': report.missing.length,
      'unexpectedCount': report.unexpected.length,
      'missingItems': snapshot(report.missing),
      'unexpectedItems': snapshot(report.unexpected),
    };
  }

  /// Abandons a count that was started by mistake. It stays on record as
  /// cancelled (only admins can delete stocktakes).
  Future<void> cancel(String stocktakeId) =>
      _stocktakes.doc(stocktakeId).update({
        'status': StocktakeStatus.cancelled,
        'updatedAt': Timestamp.now(),
      });
}

/// CSV export of a stocktake report, following the same conventions as
/// [CsvExportService] (BOM, CRLF rows, formula-injection guard).
class StocktakeCsv {
  static const String _utf8Bom = '﻿';

  static const List<String> headers = [
    'Result',
    'Asset ID',
    'Name',
    'Belongs to',
    'Stocktake',
    'Date',
  ];

  /// Rows (without the header) in report order: missing first, because that
  /// is what needs following up, then unexpected, then found.
  static List<List<String>> rows(StocktakeReport report) {
    final date = _isoDate(report.completedAt ?? report.startedAt);
    List<String> row(String result, StocktakeLine line) => [
          result,
          line.assetId,
          line.name,
          line.place ?? '',
          report.scope.label,
          date,
        ];
    return [
      for (final line in report.missing) row('Missing', line),
      for (final line in report.unexpected) row('Unexpected', line),
      for (final line in report.found) row('Found', line),
    ];
  }

  static String build(StocktakeReport report) {
    final lines = <String>[
      headers.map(CsvExportService.escapeCsvField).join(','),
      for (final row in rows(report))
        row.map(CsvExportService.escapeCsvField).join(','),
    ];
    return '$_utf8Bom${lines.join('\r\n')}\r\n';
  }

  /// "stocktake_main-warehouse_2026-12-01.csv".
  static String filename(StocktakeReport report) {
    final slug = report.scope.name
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    final date = _isoDate(report.completedAt ?? report.startedAt);
    final name = [
      'stocktake',
      if (slug.isNotEmpty) slug,
      if (date.isNotEmpty) date,
    ].join('_');
    return '$name.csv';
  }

  /// Browser download on web, share sheet elsewhere.
  static Future<void> export(StocktakeReport report) {
    final bytes = Uint8List.fromList(utf8.encode(build(report)));
    return FileDownload.saveBytes(
      bytes,
      filename(report),
      mimeType: 'text/csv',
      shareText: 'Stocktake: ${report.scope.name}',
    );
  }

  static String _isoDate(DateTime? date) {
    if (date == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    return '${date.year}-${two(date.month)}-${two(date.day)}';
  }
}
