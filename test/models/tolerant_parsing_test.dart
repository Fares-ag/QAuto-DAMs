import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';

/// One badly typed document must not break every list and report that reads
/// the collection: these shapes exist in real data (imports, older builds,
/// hand edits in the console).
void main() {
  group('InventoryItem.fromJson with wrongly typed fields', () {
    test('numbers stored as text are read, with thousands separators', () {
      final item = InventoryItem.fromJson('i1', {
        'name': 'Truck',
        'purchasePrice': '85,000',
        'quantity': '3',
        'mileage': '12 500',
        'shelfLifeYears': '5',
      });
      expect(item.purchasePrice, 85000);
      expect(item.quantity, 3);
      expect(item.mileage, 12500);
      expect(item.shelfLifeYears, 5);
    });

    test('text that is not a number becomes null instead of throwing', () {
      final item = InventoryItem.fromJson('i1', {
        'name': 'Truck',
        'purchasePrice': 'n/a',
        'quantity': {'value': 1},
      });
      expect(item.purchasePrice, isNull);
      expect(item.quantity, isNull);
    });

    test('flags, tags and custom fields in odd shapes do not throw', () {
      final item = InventoryItem.fromJson('i1', {
        'name': 'Truck',
        'isAvailable': 'true',
        'isTagged': 1,
        'tags': ['a', 7, null],
        'customFields': 'not a map',
        'supplier': {'name': 'Toyota Qatar'},
      });
      expect(item.isAvailable, isTrue);
      expect(item.isTagged, isNull);
      expect(item.tags, ['a', '7']);
      expect(item.customFields, isNull);
      expect(item.supplier, 'Toyota Qatar');
    });
  });

  test('a category or department whose name is a map still loads', () {
    expect(Category.fromJson('c1', {'name': {'name': 'Vehicles'}}).name,
        'Vehicles');
    expect(Department.fromJson('d1', {'name': {'name': 'Fleet'}}).name,
        'Fleet');
  });

  group('Comment author name', () {
    test('is read and written when present', () {
      final comment = Comment.fromJson('c1', {
        'entityId': 'i1',
        'authorId': 'uid-1',
        'authorName': 'Omar Operator',
        'content': 'Scratch on the screen',
      });
      expect(comment.authorName, 'Omar Operator');
      expect(comment.toJson()['authorName'], 'Omar Operator');
    });

    test('is left out of the document when unknown', () {
      const comment = Comment(
        id: '',
        entityId: 'i1',
        entityType: 'item',
        authorId: 'uid-1',
        content: 'x',
      );
      expect(comment.toJson().containsKey('authorName'), isFalse);
    });
  });
}
