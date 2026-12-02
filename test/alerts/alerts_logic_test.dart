import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/screens/alerts/alerts_screen.dart';

InventoryItem _item(String id, String name, {Object? reminders}) {
  return InventoryItem.fromJson(id, {
    'assetId': 'QA-$id',
    'name': name,
    'categoryId': 'tools',
    'departmentId': 'ops',
    if (reminders != null) 'customFields': {'reminders': reminders},
  });
}

/// A reminder exactly as the Add Reminder sheet writes it.
Map<String, dynamic> _reminder(String title, DateTime? date, {String? notes}) =>
    {
      'title': title,
      'date': date?.toIso8601String(),
      'notes': notes ?? '',
      'createdAt': DateTime(2026, 12, 1).toIso8601String(),
    };

void main() {
  final now = DateTime(2026, 12, 10, 14, 30);

  group('upcomingReminders', () {
    test('lists reminders from every item, soonest first', () {
      final laptop = _item('1', 'Laptop', reminders: [
        _reminder('Renew warranty', DateTime(2026, 12, 20)),
      ]);
      final van = _item('2', 'Van', reminders: [
        _reminder('Service', DateTime(2026, 12, 12), notes: 'Book the garage'),
        _reminder('Insurance', DateTime(2027, 1, 5)),
      ]);

      final upcoming = upcomingReminders([laptop, van, _item('3', 'Drill')], now);

      expect(upcoming.map((r) => r.title),
          ['Service', 'Renew warranty', 'Insurance']);
      expect(upcoming.first.item.id, '2', reason: 'each one opens its item');
      expect(upcoming.first.notes, 'Book the garage');
      expect(upcoming[1].notes, isNull);
    });

    test('a reminder for today is still upcoming; yesterday is not', () {
      final item = _item('1', 'Laptop', reminders: [
        _reminder('Yesterday', DateTime(2026, 12, 9)),
        // The date picker stores midnight, which is already past by 14:30.
        _reminder('Today', DateTime(2026, 12, 10)),
        _reminder('Tomorrow', DateTime(2026, 12, 11)),
      ]);

      expect(upcomingReminders([item], now).map((r) => r.title),
          ['Today', 'Tomorrow']);
    });

    test('reminders saved without a date come last', () {
      final item = _item('1', 'Laptop', reminders: [
        _reminder('Check the battery', null),
        _reminder('Renew warranty', DateTime(2026, 12, 20)),
      ]);

      final upcoming = upcomingReminders([item], now);

      expect(upcoming.map((r) => r.title),
          ['Renew warranty', 'Check the battery']);
      expect(upcoming.last.dueDate, isNull);
    });

    test('tolerates malformed data instead of failing the list', () {
      final items = [
        _item('1', 'Not a list', reminders: 'soon'),
        _item('2', 'Mixed', reminders: [
          'just a string',
          {'title': '', 'date': 'not a date'},
          {'title': 'Stamped', 'date': Timestamp.fromDate(DateTime(2026, 12, 15))},
        ]),
      ];

      final upcoming = upcomingReminders(items, now);

      expect(upcoming.map((r) => r.title), ['Stamped', 'Reminder']);
      expect(upcoming.first.dueDate, DateTime(2026, 12, 15));
    });

    test('no reminders gives an empty list', () {
      expect(upcomingReminders([_item('1', 'Laptop')], now), isEmpty);
      expect(upcomingReminders(const [], now), isEmpty);
    });
  });

  test('reminderDateLabel says today and tomorrow in words', () {
    expect(reminderDateLabel(DateTime(2026, 12, 10), now), 'Today');
    expect(reminderDateLabel(DateTime(2026, 12, 11), now), 'Tomorrow');
    expect(reminderDateLabel(DateTime(2026, 12, 20), now), '20 Dec 2026');
    expect(reminderDateLabel(null, now), 'No date');
  });

  group('returnsHeading', () {
    test('counts everything the card lists', () {
      // One overdue and three due soon are four rows: the badge must not
      // say 1.
      final both = returnsHeading(overdue: 1, dueSoon: 3);
      expect(both.title, 'Overdue and due soon');
      expect(both.count, 4);
    });

    test('names the single group when there is only one', () {
      expect(returnsHeading(overdue: 2, dueSoon: 0),
          (title: 'Overdue returns', count: 2));
      expect(returnsHeading(overdue: 0, dueSoon: 3),
          (title: 'Returns due soon', count: 3));
      expect(returnsHeading(overdue: 0, dueSoon: 0).count, 0);
    });
  });

  test('countBadge shows "20+" when the query limit was reached', () {
    expect(countBadge(3, limit: 20), '3');
    expect(countBadge(19, limit: 20), '19');
    expect(countBadge(20, limit: 20), '20+');
    expect(countBadge(7), '7');
  });
}
