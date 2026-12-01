import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/home/today_screen.dart';

InventoryItem _out(String id, {DateTime? due}) {
  return InventoryItem.fromJson(id, {
    'assetId': 'A-$id',
    'name': 'Item $id',
    'categoryId': 'tools',
    'departmentId': 'ops',
    'checkedOutBy': 'operator-uid',
    'checkedOutAt': Timestamp.fromDate(DateTime(2026, 12, 1, 9)),
    'checkedOutToName': 'Ahmed Ali',
    if (due != null) 'dueBackAt': Timestamp.fromDate(due),
  });
}

void main() {
  final now = DateTime(2026, 12, 10, 14, 30);

  test('counts what is out, due today and overdue', () {
    final summary = TodaySummary.from([
      _out('nodate'),
      _out('today', due: DateTime(2026, 12, 10, 23, 59, 59)),
      _out('late2', due: DateTime(2026, 12, 8, 23, 59, 59)),
      _out('tomorrow', due: DateTime(2026, 12, 11, 23, 59, 59)),
      _out('late5', due: DateTime(2026, 12, 5, 23, 59, 59)),
    ], now);

    expect(summary.outNow, 5);
    expect(summary.dueToday, 1);
    expect(summary.overdue, 2);
  });

  test('the due list shows overdue first, longest overdue at the top', () {
    final summary = TodaySummary.from([
      _out('today', due: DateTime(2026, 12, 10, 23, 59, 59)),
      _out('late2', due: DateTime(2026, 12, 8, 23, 59, 59)),
      _out('tomorrow', due: DateTime(2026, 12, 11, 23, 59, 59)),
      _out('late5', due: DateTime(2026, 12, 5, 23, 59, 59)),
    ], now);

    expect(summary.dueList.map((i) => i.id), ['late5', 'late2', 'today']);
  });

  test('nothing checked out gives an empty summary', () {
    final summary = TodaySummary.from(const [], now);
    expect(summary.outNow, 0);
    expect(summary.dueList, isEmpty);
  });

  test('greeting follows the time of day', () {
    expect(greetingFor(DateTime(2026, 12, 10, 8)), 'Good morning');
    expect(greetingFor(DateTime(2026, 12, 10, 12)), 'Good afternoon');
    expect(greetingFor(DateTime(2026, 12, 10, 17, 59)), 'Good afternoon');
    expect(greetingFor(DateTime(2026, 12, 10, 18)), 'Good evening');
  });
}
