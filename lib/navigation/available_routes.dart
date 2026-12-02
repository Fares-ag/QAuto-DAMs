import 'package:flutter/widgets.dart';
import 'package:provider/provider.dart';

/// The named routes the running app can actually open.
///
/// Shared screens (Settings, Profile) link to routes by name, but each app
/// has its own route table: the Operator app, for example, has no staff or
/// department screens. An app declares what it has by providing one of these
/// above its `MaterialApp`:
///
/// ```dart
/// Provider<AvailableRoutes>.value(
///   value: AvailableRoutes({'/reports', '/admin/import'}),
/// ),
/// ```
///
/// Screens then hide links the app cannot follow. An app that provides
/// nothing is treated as having every route.
class AvailableRoutes {
  /// Only [routes] can be opened.
  const AvailableRoutes(Set<String> routes) : _routes = routes;

  /// Every route can be opened (the default when an app declares nothing).
  const AvailableRoutes.all() : _routes = null;

  final Set<String>? _routes;

  bool has(String route) => _routes?.contains(route) ?? true;

  /// What the app above [context] declared, or [AvailableRoutes.all].
  static AvailableRoutes of(BuildContext context) =>
      Provider.of<AvailableRoutes?>(context, listen: false) ??
      const AvailableRoutes.all();
}
