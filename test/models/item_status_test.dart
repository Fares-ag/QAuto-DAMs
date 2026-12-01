import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/item_status.dart';

void main() {
  test('creatable statuses are a subset of all statuses', () {
    expect(ItemStatus.all.toSet().containsAll(ItemStatus.creatable), isTrue);
  });

  test('the approval flow statuses are selectable', () {
    // approval_queue_screen writes these two values.
    expect(ItemStatus.all, contains(ItemStatus.active));
    expect(ItemStatus.all, contains(ItemStatus.rejected));
  });

  test('normalize lower-cases and maps legacy "available" to active', () {
    expect(ItemStatus.normalize(' Active '), ItemStatus.active);
    expect(ItemStatus.normalize('available'), ItemStatus.active);
    expect(ItemStatus.normalize(null), '');
  });

  test('label is readable and keeps unknown values', () {
    expect(ItemStatus.label('pending'), 'Pending');
    expect(ItemStatus.label('In Use'), 'In Use');
    expect(ItemStatus.label(null), 'Unknown');
  });
}
