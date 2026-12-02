import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/profile/activity_history_screen.dart';

HistoryEntry _entry(String itemId, String action,
        {Map<String, dynamic>? metadata}) =>
    HistoryEntry(
      id: 'h-$itemId-$action',
      itemId: itemId,
      action: action,
      actorId: 'op1',
      metadata: metadata,
    );

const _wrench = InventoryItem(
  id: 'Zk3fQ9',
  assetId: 'QA-0001',
  name: 'Torque wrench',
  categoryId: 'tools',
  departmentId: 'workshop',
);

void main() {
  test('every row is labelled with the item name and asset id', () {
    final labels = activityItemLabels(
      [_entry('Zk3fQ9', 'check_in'), _entry('Zk3fQ9', 'update')],
      {'Zk3fQ9': _wrench},
    );

    expect(labels, {'Zk3fQ9': 'Torque wrench · QA-0001'});
  });

  test('the current name wins over the one recorded at creation', () {
    final labels = activityItemLabels(
      [
        _entry('Zk3fQ9', 'create',
            metadata: {'name': 'Old name', 'assetId': 'QA-0001'}),
      ],
      {'Zk3fQ9': _wrench},
    );

    expect(labels['Zk3fQ9'], 'Torque wrench · QA-0001');
  });

  test('a deleted item keeps the name an earlier entry recorded', () {
    final labels = activityItemLabels(
      [
        _entry('gone1', 'delete'),
        _entry('gone1', 'create',
            metadata: {'name': 'Old drill', 'assetId': 'QA-0007'}),
      ],
      {'gone1': null},
    );

    expect(labels['gone1'], 'Old drill · QA-0007');
  });

  test('a deleted item with no recorded name never shows its document id',
      () {
    final labels = activityItemLabels(
      [_entry('8hJk2LmN0pQrStUv', 'delete')],
      {'8hJk2LmN0pQrStUv': null},
    );

    expect(labels['8hJk2LmN0pQrStUv'], activityDeletedItemLabel);
    expect(labels.values.join(), isNot(contains('8hJk2LmN0pQrStUv')));
  });

  test('an item that could not be looked up says so', () {
    final labels = activityItemLabels([_entry('abc', 'check_in')], const {});

    expect(labels['abc'], activityUnknownItemLabel);
  });

  test('an entry that is not about an item gets no label', () {
    expect(activityItemLabels([_entry('', 'update')], const {}), isEmpty);
  });
}
