import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/category_rules.dart';

InventoryItem _item(String id, String categoryId) => InventoryItem(
      id: id,
      assetId: id,
      name: 'Item $id',
      categoryId: categoryId,
      departmentId: 'dept',
    );

void main() {
  const vehicles = Category(id: 'cat-vehicles', name: 'Vehicles');
  const tools = Category(id: 'cat-tools', name: 'Tools', isActive: false);
  const existing = [vehicles, tools];

  group('CategoryRules.nameError', () {
    test('refuses an empty name', () {
      expect(CategoryRules.nameError('', existing), isNotNull);
      expect(CategoryRules.nameError('   ', existing), isNotNull);
    });

    test('refuses a name another category has, whatever the case', () {
      expect(CategoryRules.nameError('Vehicles', existing),
          contains('"Vehicles"'));
      expect(CategoryRules.nameError('  vehicles ', existing), isNotNull);
      // An inactive category still owns its name.
      expect(CategoryRules.nameError('TOOLS', existing), isNotNull);
    });

    test('accepts a new name', () {
      expect(CategoryRules.nameError('Laptops', existing), isNull);
      expect(CategoryRules.nameError('Vehicle', existing), isNull);
    });

    test('a category being edited may keep or re-case its own name', () {
      expect(
        CategoryRules.nameError('Vehicles', existing,
            editingId: 'cat-vehicles'),
        isNull,
      );
      expect(
        CategoryRules.nameError('vehicles', existing,
            editingId: 'cat-vehicles'),
        isNull,
      );
      // ...but not take another category's name.
      expect(
        CategoryRules.nameError('Tools', existing, editingId: 'cat-vehicles'),
        isNotNull,
      );
    });
  });

  group('CategoryRules.itemsUsing', () {
    test('counts items that store the id or the name', () {
      final items = [
        _item('A', 'cat-vehicles'),
        _item('B', 'vehicles'),
        _item('C', ' Vehicles '),
        _item('D', 'cat-tools'),
        _item('E', ''),
      ];
      expect(CategoryRules.itemsUsing(vehicles, items), 3);
      expect(CategoryRules.itemsUsing(tools, items), 1);
    });

    test('is zero when nothing uses the category', () {
      expect(
          CategoryRules.itemsUsing(vehicles, [_item('A', 'cat-tools')]), 0);
      expect(CategoryRules.itemsUsing(vehicles, const []), 0);
    });
  });
}
