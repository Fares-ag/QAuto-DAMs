/// The one list of values stored in an item's `status` field.
///
/// Forms, filters, stat tiles and status colours all read from here so they
/// can no longer drift apart. "Assigned" is not a status: it is derived from
/// the item having an assignee.
class ItemStatus {
  const ItemStatus._();

  static const String pending = 'pending';
  static const String active = 'active';
  static const String inactive = 'inactive';
  static const String maintenance = 'maintenance';
  static const String retired = 'retired';
  static const String rejected = 'rejected';

  /// Statuses a user may pick when creating an item.
  static const List<String> creatable = <String>[pending, active, inactive];

  /// Every status, in display order.
  static const List<String> all = <String>[
    active,
    pending,
    inactive,
    maintenance,
    retired,
    rejected,
  ];

  /// Lower-cased, trimmed status; legacy "available" maps to [active].
  static String normalize(String? raw) {
    final value = (raw ?? '').trim().toLowerCase();
    return value == 'available' ? active : value;
  }

  /// Human-readable label, e.g. "Pending". Unknown values are shown as-is.
  static String label(String? raw) {
    final value = (raw ?? '').trim();
    if (value.isEmpty) return 'Unknown';
    final lower = value.toLowerCase();
    if (all.contains(lower)) {
      return lower[0].toUpperCase() + lower.substring(1);
    }
    return value;
  }

  /// In service and usable.
  static bool isActive(String? raw) => normalize(raw) == active;
}
