import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/item_list_sync.dart';

InventoryItem _item(
  String id, {
  String? name,
  DateTime? updatedAt,
  DateTime? createdAt,
  String? status,
}) =>
    InventoryItem(
      id: id,
      assetId: 'A-$id',
      name: name ?? 'Item $id',
      categoryId: 'cat',
      departmentId: 'dept',
      status: status,
      updatedAt: updatedAt,
      createdAt: createdAt,
    );

List<String> _ids(List<InventoryItem> items) => [for (final i in items) i.id];

void main() {
  final t0 = DateTime(2026, 12, 1, 9);
  final t1 = DateTime(2026, 12, 1, 10);
  final t2 = DateTime(2026, 12, 1, 11);

  group('ItemListSync.merge', () {
    test('replaces by id in place and appends new items', () {
      final base = [_item('a', updatedAt: t0), _item('b', updatedAt: t0)];
      final merged = ItemListSync.merge(base, [
        _item('b', name: 'B edited', updatedAt: t1),
        _item('c', updatedAt: t1),
      ]);

      expect(_ids(merged), ['a', 'b', 'c']);
      expect(merged[1].name, 'B edited');
      expect(base[1].name, 'Item b', reason: 'the input list is not mutated');
    });

    test('an older incoming copy does not overwrite a newer one', () {
      final merged = ItemListSync.merge(
        [_item('a', name: 'new', updatedAt: t2)],
        [_item('a', name: 'old', updatedAt: t1)],
      );

      expect(merged.single.name, 'new');
    });

    test('a pending local write (no stamp yet) wins over the stored copy', () {
      final merged = ItemListSync.merge(
        [_item('a', name: 'stored', updatedAt: t1)],
        [_item('a', name: 'just edited')],
      );

      expect(merged.single.name, 'just edited');
    });

    test('removed ids are dropped and cannot be put back by the same merge',
        () {
      final merged = ItemListSync.merge(
        [_item('a'), _item('b')],
        [_item('b', name: 'B again'), _item('c')],
        removedIds: {'b'},
      );

      expect(_ids(merged), ['a', 'c']);
    });

    test('appendNew: false only refreshes rows already in the list', () {
      final merged = ItemListSync.merge(
        [_item('a', updatedAt: t0)],
        [_item('a', name: 'A edited', updatedAt: t1), _item('z')],
        appendNew: false,
      );

      expect(_ids(merged), ['a']);
      expect(merged.single.name, 'A edited');
    });

    test('collapses a duplicate id in the base list', () {
      final merged = ItemListSync.merge(
        [
          _item('a', name: 'first', updatedAt: t0),
          _item('b'),
          _item('a', name: 'second', updatedAt: t1),
        ],
        const [],
      );

      expect(_ids(merged), ['a', 'b']);
      expect(merged.first.name, 'second');
    });

    group('swapping in a fresh server copy (incomingMustBeNewer)', () {
      test('the fresh copy wins for unchanged and never-stamped items', () {
        final fresh = [
          _item('a', name: 'server a', updatedAt: t1),
          _item('b', name: 'server b', updatedAt: t1), // stamped by an edit
          _item('c', name: 'server c'),
        ];
        final onScreen = [
          _item('a', name: 'screen a', updatedAt: t1), // same stamp
          _item('b', name: 'screen b'), // was never stamped when loaded
          _item('c', name: 'screen c'),
        ];

        final merged = ItemListSync.merge(
          fresh,
          onScreen,
          appendNew: false,
          incomingMustBeNewer: true,
        );

        expect([for (final i in merged) i.name],
            ['server a', 'server b', 'server c']);
      });

      test('a live change newer than the page that was read is kept', () {
        final merged = ItemListSync.merge(
          [_item('a', name: 'read at t1', updatedAt: t1)],
          [_item('a', name: 'changed at t2', updatedAt: t2)],
          appendNew: false,
          incomingMustBeNewer: true,
        );

        expect(merged.single.name, 'changed at t2');
      });

      test('items missing from the fresh copy (deleted elsewhere) stay gone',
          () {
        final merged = ItemListSync.merge(
          [_item('a', updatedAt: t1)],
          [_item('a', updatedAt: t1), _item('deleted', updatedAt: t2)],
          appendNew: false,
          incomingMustBeNewer: true,
        );

        expect(_ids(merged), ['a']);
      });
    });
  });

  group('ItemListSync.applyBatch', () {
    test('returns the same list for an empty batch', () {
      final list = [_item('a')];
      expect(
        identical(ItemListSync.applyBatch(list, const ItemChangeBatch()), list),
        isTrue,
      );
    });

    test('applies upserts and removals together', () {
      final merged = ItemListSync.applyBatch(
        [_item('a', updatedAt: t0), _item('b', updatedAt: t0)],
        ItemChangeBatch(
          upserts: [_item('a', status: 'maintenance', updatedAt: t1)],
          removedIds: const ['b'],
        ),
      );

      expect(_ids(merged), ['a']);
      expect(merged.single.status, 'maintenance');
    });

    test('a filtered subset does not gain unrelated new items', () {
      final merged = ItemListSync.applyBatch(
        [_item('a')],
        ItemChangeBatch(upserts: [_item('new')]),
        appendNew: false,
      );

      expect(_ids(merged), ['a']);
    });
  });

  group('ItemListSync.listenFrom', () {
    const margin = ItemListSync.defaultSkewMargin;
    final now = DateTime(2026, 12, 1, 12);

    test('starts from the newest stamp in the list, minus the margin', () {
      final since = ItemListSync.listenFrom(
        [
          _item('a', updatedAt: t0),
          _item('b', createdAt: t2),
          _item('c', updatedAt: t1),
        ],
        now: now,
      );

      expect(since, t2.subtract(margin));
    });

    test('an empty list starts from now, minus the margin', () {
      expect(
        ItemListSync.listenFrom(const [], now: now),
        now.subtract(margin),
      );
    });

    test('never starts in the future when a stamp is ahead of the clock', () {
      final since = ItemListSync.listenFrom(
        [_item('a', updatedAt: now.add(const Duration(hours: 3)))],
        now: now,
      );

      expect(since, now.subtract(margin));
    });

    test('is capped at the maximum look-back for a very stale list', () {
      final since = ItemListSync.listenFrom(
        [_item('a', updatedAt: DateTime(2026, 6, 1))],
        now: now,
      );

      expect(
        since,
        now.subtract(ItemListSync.defaultMaxLookback).subtract(margin),
      );
    });
  });

  test('isStrictlyNewer needs both stamps', () {
    expect(
      ItemListSync.isStrictlyNewer(
          _item('a', updatedAt: t2), _item('a', updatedAt: t1)),
      isTrue,
    );
    expect(
      ItemListSync.isStrictlyNewer(
          _item('a', updatedAt: t1), _item('a', updatedAt: t1)),
      isFalse,
    );
    expect(
      ItemListSync.isStrictlyNewer(_item('a'), _item('a', updatedAt: t1)),
      isFalse,
    );
    expect(
      ItemListSync.isStrictlyNewer(_item('a', updatedAt: t1), _item('a')),
      isFalse,
    );
  });
}
