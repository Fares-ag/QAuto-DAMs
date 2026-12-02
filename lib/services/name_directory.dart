import 'package:flutter/foundation.dart';

import 'firebase_services.dart';

/// Display names for the ids an item stores (category, department, location,
/// assignee), so screens can show "Workshop" instead of "dept-workshop".
///
/// Older records store a name where an id belongs; those are returned as they
/// are (in the list's own spelling when one matches), never as a blank.
@immutable
class NameDirectory {
  const NameDirectory({
    this.categories = const {},
    this.departments = const {},
    this.locations = const {},
    this.staff = const {},
  });

  /// Nothing loaded yet: every lookup returns the stored value unchanged.
  static const NameDirectory empty = NameDirectory();

  /// id → name.
  final Map<String, String> categories;
  final Map<String, String> departments;
  final Map<String, String> locations;
  final Map<String, String> staff;

  String category(String? value, {String fallback = ''}) =>
      _resolve(categories, value, fallback);

  String department(String? value, {String fallback = ''}) =>
      _resolve(departments, value, fallback);

  String location(String? value, {String fallback = ''}) =>
      _resolve(locations, value, fallback);

  /// The person an item is assigned to. `assignedTo` holds a staff id when
  /// set from the app and a typed name on imported rows.
  String assignee(String? value, {String fallback = ''}) =>
      _resolve(staff, value, fallback);

  static String _resolve(
    Map<String, String> names,
    String? value,
    String fallback,
  ) {
    final stored = value?.trim() ?? '';
    if (stored.isEmpty) return fallback;
    final byId = names[stored]?.trim() ?? '';
    if (byId.isNotEmpty) return byId;
    final lower = stored.toLowerCase();
    for (final name in names.values) {
      if (name.trim().toLowerCase() == lower) return name.trim();
    }
    return stored;
  }

  /// Loads every list, including inactive departments, categories and staff
  /// (an item may still point at one). A list that fails to load is left
  /// empty, so its values fall back to what is stored.
  static Future<NameDirectory> load({
    required CatalogService catalog,
    required DepartmentService departments,
    StaffService? staff,
  }) async {
    Future<Map<String, String>> safe(
      String what,
      Future<Map<String, String>> Function() read,
    ) async {
      try {
        return await read();
      } catch (e) {
        debugPrint('NameDirectory: could not load $what: $e');
        return const {};
      }
    }

    final results = await Future.wait([
      safe('categories', () async {
        final list = await catalog.listCategories(includeInactive: true);
        return {for (final c in list) c.id: c.name};
      }),
      safe('departments', () async {
        final list = await departments.listDepartments(includeInactive: true);
        return {for (final d in list) d.id: d.name};
      }),
      safe('locations', () async {
        final list = await catalog.listLocations();
        return {for (final l in list) l.id: l.name};
      }),
      safe('staff', () async {
        if (staff == null) return const {};
        final list = await staff.listStaff(activeOnly: false);
        return {for (final s in list) s.id: s.displayName};
      }),
    ]);
    return NameDirectory(
      categories: results[0],
      departments: results[1],
      locations: results[2],
      staff: results[3],
    );
  }
}
