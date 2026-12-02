import '../models/firestore_models.dart';
import '../models/item_status.dart';

/// Which items a report or export covers.
///
/// Matches the way the Items screen filters, so a report counts the same
/// items the screen shows.
class ReportFilters {
  const ReportFilters._();

  /// True when [item] belongs to [department].
  ///
  /// `departmentId` holds the department's document id on items saved from
  /// the app, and the department's name on older and imported records
  /// ("fleet", "Workshop"), so both are accepted; the name ignores case.
  static bool matchesDepartment(InventoryItem item, Department department) {
    final stored = item.departmentId.trim();
    if (stored.isEmpty) return false;
    if (stored == department.id) return true;
    return stored.toLowerCase() == department.name.trim().toLowerCase();
  }

  /// True when [item] has [status] (one of [ItemStatus.all]). Legacy
  /// "available" counts as active; case and outer spaces are ignored.
  static bool matchesStatus(InventoryItem item, String status) {
    return ItemStatus.normalize(item.status) == ItemStatus.normalize(status);
  }

  /// [items] narrowed to [department] and [status]; null means "any".
  static List<InventoryItem> apply(
    Iterable<InventoryItem> items, {
    Department? department,
    String? status,
  }) {
    return [
      for (final item in items)
        if ((department == null || matchesDepartment(item, department)) &&
            (status == null ||
                status.isEmpty ||
                matchesStatus(item, status)))
          item,
    ];
  }
}
