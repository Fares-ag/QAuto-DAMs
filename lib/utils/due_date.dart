import '../models/firestore_models.dart';

/// How urgent a due-back date is, for colour and grouping.
enum DueUrgency { overdue, dueToday, dueSoon, later }

/// Helpers for check-out due-back dates.
class DueDate {
  const DueDate._();

  /// Items are due at the end of the chosen day, so "due today" only turns
  /// overdue the next morning.
  static DateTime endOfDay(DateTime day) =>
      DateTime(day.year, day.month, day.day, 23, 59, 59);

  /// Whole calendar days from [now] to [due] (negative when in the past).
  static int daysBetween(DateTime now, DateTime due) {
    final today = DateTime(now.year, now.month, now.day);
    final dueDay = DateTime(due.year, due.month, due.day);
    // Rounded so a daylight-saving shift cannot turn 1 day into 0.
    return (dueDay.difference(today).inHours / 24).round();
  }

  static DueUrgency urgency(DateTime due, DateTime now) {
    if (due.isBefore(now)) return DueUrgency.overdue;
    final days = daysBetween(now, due);
    if (days <= 0) return DueUrgency.dueToday;
    if (days <= 2) return DueUrgency.dueSoon;
    return DueUrgency.later;
  }

  /// Short status text: "Due today", "Due in 3 days", "2 days overdue".
  static String label(DateTime due, DateTime now) {
    final days = daysBetween(now, due);
    if (due.isBefore(now)) {
      if (days >= 0) return 'Overdue';
      return days == -1 ? '1 day overdue' : '${-days} days overdue';
    }
    if (days <= 0) return 'Due today';
    if (days == 1) return 'Due tomorrow';
    if (days <= 7) return 'Due in $days days';
    return 'Due ${formatShortDate(due)}';
  }
}
