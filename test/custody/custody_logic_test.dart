import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/custody/checked_out_items_screen.dart';
import 'package:q_auto_inventory/utils/due_date.dart';

InventoryItem _item(
  String id, {
  String? holder = 'Ahmed',
  DateTime? due,
  bool out = true,
}) {
  return InventoryItem.fromJson(id, {
    'assetId': 'A-$id',
    'name': 'Item $id',
    'categoryId': 'tools',
    'departmentId': 'ops',
    if (out) 'checkedOutBy': 'operator-uid',
    if (out) 'checkedOutAt': Timestamp.fromDate(DateTime(2026, 12, 1, 9)),
    if (out && holder != null) 'checkedOutToName': holder,
    if (out && holder != null) 'checkedOutToId': 'staff-1',
    if (due != null) 'dueBackAt': Timestamp.fromDate(due),
  });
}

void main() {
  final now = DateTime(2026, 12, 10, 14, 30);

  group('DueDate', () {
    test('endOfDay keeps "due today" valid until midnight', () {
      final due = DueDate.endOfDay(now);
      expect(due, DateTime(2026, 12, 10, 23, 59, 59));
      expect(due.isAfter(now), isTrue);
      expect(DueDate.urgency(due, now), DueUrgency.dueToday);
      expect(DueDate.label(due, now), 'Due today');
    });

    test('labels count calendar days, not 24-hour blocks', () {
      // 14:30 today to 23:59 tomorrow is more than 24 h but is "tomorrow".
      final tomorrow = DueDate.endOfDay(now.add(const Duration(days: 1)));
      expect(DueDate.label(tomorrow, now), 'Due tomorrow');
      expect(
          DueDate.label(DueDate.endOfDay(DateTime(2026, 12, 13)), now),
          'Due in 3 days');
      expect(
          DueDate.label(DueDate.endOfDay(DateTime(2026, 12, 30)), now),
          'Due 30 Dec 2026');
    });

    test('overdue labels say how late', () {
      expect(DueDate.label(DueDate.endOfDay(DateTime(2026, 12, 9)), now),
          '1 day overdue');
      expect(DueDate.label(DueDate.endOfDay(DateTime(2026, 12, 3)), now),
          '7 days overdue');
      // A due time earlier the same day (set by another client).
      expect(DueDate.label(DateTime(2026, 12, 10, 9), now), 'Overdue');
      expect(DueDate.urgency(DateTime(2026, 12, 10, 9), now),
          DueUrgency.overdue);
    });

    test('urgency: within two days is due soon, beyond is later', () {
      expect(
          DueDate.urgency(DueDate.endOfDay(DateTime(2026, 12, 12)), now),
          DueUrgency.dueSoon);
      expect(
          DueDate.urgency(DueDate.endOfDay(DateTime(2026, 12, 13)), now),
          DueUrgency.later);
    });
  });

  group('InventoryItem check-out state', () {
    test('reads holder, dates and overdue state', () {
      final item = _item('1', due: DateTime(2026, 12, 8, 23, 59, 59));
      expect(item.isCheckedOut, isTrue);
      expect(item.checkedOutToName, 'Ahmed');
      expect(item.checkedOutToId, 'staff-1');
      expect(item.isOverdueAt(now), isTrue);
      expect(item.daysUntilDue(now), -2);
    });

    test('an available item is never overdue, even with a stale due date', () {
      final item = _item('2', out: false, due: DateTime(2026, 1, 1));
      expect(item.isCheckedOut, isFalse);
      expect(item.isOverdueAt(now), isFalse);
      expect(item.daysUntilDue(now), isNull);
    });

    test('legacy check-out without a holder or due date still counts', () {
      final item = _item('3', holder: null);
      expect(item.isCheckedOut, isTrue);
      expect(item.checkedOutToName, isNull);
      expect(item.isOverdueAt(now), isFalse);
    });

    test('toJson leaves check-out state to the check-out transaction', () {
      final json = _item('4', due: DateTime(2026, 12, 20)).toJson();
      for (final key in [
        'checkedOutBy',
        'checkedOutAt',
        'checkedOutToId',
        'checkedOutToName',
        'dueBackAt',
      ]) {
        expect(json.containsKey(key), isFalse, reason: key);
      }
    });
  });

  test('the on-device list cache keeps the check-out state', () {
      final original = _item('5', due: DateTime(2026, 12, 20, 23, 59, 59));
      // The persisted cache stores timestamps as ISO strings.
      final cached = original.toCacheJson().map((key, value) => MapEntry(
          key, value is Timestamp ? value.toDate().toIso8601String() : value));
      final restored = InventoryItem.fromJson('5', cached);

      expect(restored.isCheckedOut, isTrue);
      expect(restored.checkedOutToName, 'Ahmed');
      expect(restored.checkedOutToId, 'staff-1');
      expect(restored.dueBackAt, original.dueBackAt);
      expect(restored.checkedOutAt, original.checkedOutAt);
  });

  group('HistoryEntry display', () {
    test('check-out names the staff member and the due date', () {
      final entry = HistoryEntry.fromJson('h1', {
        'itemId': '1',
        'action': 'check_out',
        'actorId': 'operator-uid',
        'notes': 'With charger',
        'metadata': {
          'staffId': 'staff-1',
          'staffName': 'Ahmed',
          'dueBackAt': Timestamp.fromDate(DateTime(2026, 12, 12, 23, 59, 59)),
        },
      });
      expect(entry.displayTitle, 'Checked out to Ahmed');
      expect(entry.displaySubtitle, 'Due back 12 Dec 2026 · With charger');
    });

    test('check-in names who returned it and flags a late return', () {
      final entry = HistoryEntry.fromJson('h2', {
        'itemId': '1',
        'action': 'check_in',
        'actorId': 'operator-uid',
        'metadata': {
          'staffName': 'Ahmed',
          'returnedByName': 'Sara',
          'wasOverdue': true,
        },
      });
      expect(entry.displayTitle, 'Returned by Sara');
      expect(entry.displaySubtitle, 'Returned late');
    });

    test('entries from before staff hand-over read as before', () {
      final out = HistoryEntry.fromJson(
          'h3', {'itemId': '1', 'action': 'check_out', 'actorId': 'u'});
      final back = HistoryEntry.fromJson('h4',
          {'itemId': '1', 'action': 'check_in', 'actorId': 'u', 'notes': 'ok'});
      expect(out.displayTitle, 'Checked out');
      expect(out.displaySubtitle, isNull);
      expect(back.displayTitle, 'Checked in');
      expect(back.displaySubtitle, 'ok');
    });
  });

  group('CheckedOutGroups', () {
    test('splits by urgency and sorts the urgent groups by due date', () {
      final groups = CheckedOutGroups.from([
        _item('later', due: DateTime(2026, 12, 25, 23, 59, 59)),
        _item('late1', due: DateTime(2026, 12, 9, 23, 59, 59)),
        _item('today', due: DateTime(2026, 12, 10, 23, 59, 59)),
        _item('nodate'),
        _item('late7', due: DateTime(2026, 12, 3, 23, 59, 59)),
        _item('soon', due: DateTime(2026, 12, 12, 23, 59, 59)),
      ], now);

      expect(groups.overdue.map((i) => i.id), ['late7', 'late1']);
      expect(groups.dueSoon.map((i) => i.id), ['today', 'soon']);
      expect(groups.later.map((i) => i.id), ['later', 'nodate']);
      expect(groups.total, 6);
    });
  });
}
