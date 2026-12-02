import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/name_directory.dart';
import 'package:q_auto_inventory/widgets/porcelain_item_row.dart';

void main() {
  const names = NameDirectory(
    categories: {'cat-vehicles': 'Vehicles'},
    departments: {'dept-fleet': 'Fleet', 'dept-workshop': 'Workshop'},
    locations: {'loc-b': 'Warehouse B'},
    staff: {'staff-sara': 'Sara Ali'},
  );

  group('NameDirectory', () {
    test('turns a stored id into its name', () {
      expect(names.category('cat-vehicles'), 'Vehicles');
      expect(names.department('dept-workshop'), 'Workshop');
      expect(names.location('loc-b'), 'Warehouse B');
      expect(names.assignee('staff-sara'), 'Sara Ali');
    });

    test('older rows that store a name keep it, in the list spelling', () {
      // The old Excel import wrote "fleet" where the id belongs.
      expect(names.department('fleet'), 'Fleet');
      expect(names.category('VEHICLES'), 'Vehicles');
    });

    test('an unknown value is shown as stored, never blank', () {
      expect(names.department('dept-deleted'), 'dept-deleted');
      expect(names.assignee('Ahmed'), 'Ahmed');
    });

    test('nothing stored gives the fallback', () {
      expect(names.location(null), '');
      expect(names.location('   ', fallback: 'No location'), 'No location');
    });

    test('before anything is loaded the stored value shows', () {
      expect(NameDirectory.empty.department('dept-fleet'), 'dept-fleet');
    });
  });

  group('item row second line', () {
    InventoryItem item({String? assignedTo}) => InventoryItem.fromJson('i1', {
          'assetId': 'QA-1',
          'name': 'Laptop',
          'status': 'active',
          if (assignedTo != null) 'assignedTo': assignedTo,
        });
    final now = DateTime(2026, 12, 2);

    test('shows the assignee by name when one is given', () {
      final summary = ItemRowSummary.of(
        item(assignedTo: 'staff-sara'),
        now: now,
        assignee: names.assignee('staff-sara'),
      );
      expect(summary.secondLine, 'QA-1 · Assigned to Sara Ali');
      expect(summary.pillLabel, 'Assigned');
    });

    test('falls back to the stored value without a name', () {
      final summary =
          ItemRowSummary.of(item(assignedTo: 'Ahmed'), now: now);
      expect(summary.secondLine, 'QA-1 · Assigned to Ahmed');
    });

    test('a name alone does not make an unassigned item look assigned', () {
      final summary = ItemRowSummary.of(
        item(),
        now: now,
        place: 'Workshop',
        assignee: 'Sara Ali',
      );
      expect(summary.secondLine, 'QA-1 · Workshop');
      expect(summary.pillLabel, 'Available');
    });
  });
}
