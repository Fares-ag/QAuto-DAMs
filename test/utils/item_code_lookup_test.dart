import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/utils/friendly_errors.dart';
import 'package:q_auto_inventory/utils/item_code_lookup.dart';
import 'package:q_auto_inventory/utils/qr_payload.dart';

const _wrench = InventoryItem(
  id: 'doc-1',
  assetId: 'IT/0042',
  name: 'Torque wrench',
  categoryId: 'tools',
  departmentId: 'workshop',
);

class _FakeCatalog implements CatalogService {
  _FakeCatalog({this.byId = const {}, this.byAssetId = const {}});

  final Map<String, InventoryItem> byId;
  final Map<String, InventoryItem> byAssetId;
  final List<String> calls = [];
  Object? idError;
  Object? assetError;
  bool hang = false;

  @override
  Future<InventoryItem?> getItem(String id) async {
    calls.add('id:$id');
    // What Firestore does when handed a path instead of an id.
    if (id.contains('/')) throw ArgumentError('A document path must not...');
    if (hang) return Completer<InventoryItem?>().future;
    if (idError != null) throw idError!;
    return byId[id];
  }

  @override
  Future<InventoryItem?> findItemByAssetId(String assetId) async {
    calls.add('asset:$assetId');
    if (assetError != null) throw assetError!;
    return byAssetId[assetId];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  group('isUsableDocumentId', () {
    test('accepts ordinary ids and asset ids', () {
      expect(isUsableDocumentId('0qXyZ12abc'), isTrue);
      expect(isUsableDocumentId('QA-0001'), isTrue);
    });

    test('rejects anything Firestore would throw on', () {
      expect(isUsableDocumentId(''), isFalse);
      expect(isUsableDocumentId('IT/0042'), isFalse);
      expect(isUsableDocumentId('https://example.com/x'), isFalse);
      expect(isUsableDocumentId('.'), isFalse);
      expect(isUsableDocumentId('..'), isFalse);
      expect(isUsableDocumentId('__name__'), isFalse);
      expect(isUsableDocumentId('a' * 201), isFalse);
      expect(isUsableDocumentId('a' * 200), isTrue);
    });
  });

  group('findItemForPayload', () {
    test('a code with a slash is never used as a document id', () async {
      final catalog = _FakeCatalog(byAssetId: {'IT/0042': _wrench});

      final item =
          await findItemForPayload(catalog, QrPayload.parse('IT/0042'));

      expect(item, same(_wrench));
      expect(catalog.calls, ['asset:IT/0042']);
    });

    test('a scanned URL that matches nothing is simply not found', () async {
      final catalog = _FakeCatalog();

      final item = await findItemForPayload(
          catalog, QrPayload.parse('https://example.com/x'));

      expect(item, isNull);
      expect(catalog.calls, ['asset:https://example.com/x']);
    });

    test('a typed code is trimmed and tried as an id, then an asset id',
        () async {
      final catalog = _FakeCatalog(byAssetId: {
        'QA-0001': const InventoryItem(
          id: 'doc-2',
          assetId: 'QA-0001',
          name: 'Drill',
          categoryId: 'tools',
          departmentId: 'workshop',
        ),
      });

      final item =
          await findItemForPayload(catalog, QrPayload.parse('  QA-0001 \n'));

      expect(item?.id, 'doc-2');
      expect(catalog.calls, ['id:QA-0001', 'asset:QA-0001']);
    });

    test('a label envelope is looked up by its item id first', () async {
      final catalog = _FakeCatalog(byId: {'doc-1': _wrench});

      final item = await findItemForPayload(
        catalog,
        QrPayload.parse('{"itemId":"doc-1","assetId":"IT/0042","name":"x"}'),
      );

      expect(item, same(_wrench));
      expect(catalog.calls, ['id:doc-1']);
    });

    test('an envelope whose item is gone falls back to its asset id',
        () async {
      final catalog = _FakeCatalog(byAssetId: {'IT/0042': _wrench});

      final item = await findItemForPayload(
        catalog,
        QrPayload.parse('{"itemId":"gone","assetId":"IT/0042"}'),
      );

      expect(item, same(_wrench));
      expect(catalog.calls, ['id:gone', 'asset:IT/0042']);
    });

    test('a refused id lookup still falls through to the asset id', () async {
      final catalog = _FakeCatalog(byAssetId: {'QA-7': _wrench})
        ..idError = FirebaseException(
            plugin: 'cloud_firestore', code: 'invalid-argument');

      final item = await findItemForPayload(catalog, QrPayload.parse('QA-7'));

      expect(item, same(_wrench));
    });

    test('a refused id lookup that finds nothing by asset id is an error, '
        'not "not found"', () async {
      final catalog = _FakeCatalog()
        ..idError = FirebaseException(
            plugin: 'cloud_firestore', code: 'permission-denied');

      expect(
        findItemForPayload(catalog, QrPayload.parse('QA-7')),
        throwsA(isA<FirebaseException>()),
      );
    });

    test('with no connection it fails at once instead of trying again',
        () async {
      final catalog = _FakeCatalog()
        ..idError =
            FirebaseException(plugin: 'cloud_firestore', code: 'unavailable');

      await expectLater(
        findItemForPayload(catalog, QrPayload.parse('QA-7')),
        throwsA(predicate<Object>(isConnectionError)),
      );
      expect(catalog.calls, ['id:QA-7']);
    });

    test('a lookup that gets no answer times out as a connection error',
        () async {
      final catalog = _FakeCatalog()..hang = true;

      await expectLater(
        findItemForPayload(
          catalog,
          QrPayload.parse('QA-7'),
          timeout: const Duration(milliseconds: 20),
        ),
        throwsA(predicate<Object>(isConnectionError)),
      );
    });

    test('a failed asset-id lookup is reported, not swallowed', () async {
      final catalog = _FakeCatalog()..assetError = StateError('boom');

      expect(
        findItemForPayload(catalog, QrPayload.parse('IT/0042')),
        throwsStateError,
      );
    });
  });
}
