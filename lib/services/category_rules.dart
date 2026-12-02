import '../models/firestore_models.dart';

/// Checks made before a category is saved or deleted.
class CategoryRules {
  const CategoryRules._();

  /// Why [name] cannot be saved, or null when it can.
  ///
  /// A name must not be empty, and must not be the name of another category
  /// in [existing] (ignoring case and outer spaces). [editingId] is the
  /// category being edited, which may keep its own name.
  static String? nameError(
    String name,
    Iterable<Category> existing, {
    String? editingId,
  }) {
    final wanted = name.trim().toLowerCase();
    if (wanted.isEmpty) return 'Enter a name for the category.';
    for (final category in existing) {
      if (category.id == editingId) continue;
      if (category.name.trim().toLowerCase() == wanted) {
        return 'Another category is already called "${category.name.trim()}". '
            'Choose a different name.';
      }
    }
    return null;
  }

  /// True when [item] is in [category].
  ///
  /// `categoryId` holds the category's document id on items saved from the
  /// app, and its name on older and imported records, so both are accepted;
  /// the name ignores case.
  static bool isUsedBy(Category category, InventoryItem item) {
    final stored = item.categoryId.trim();
    if (stored.isEmpty) return false;
    if (stored == category.id) return true;
    return stored.toLowerCase() == category.name.trim().toLowerCase();
  }

  /// How many of [items] are in [category].
  static int itemsUsing(Category category, Iterable<InventoryItem> items) {
    return items.where((item) => isUsedBy(category, item)).length;
  }
}
