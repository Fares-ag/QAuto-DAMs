import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart' as provider;
import 'package:q_auto_inventory/navigation/available_routes.dart';
import 'package:q_auto_inventory/providers/permission_providers.dart';
import 'package:q_auto_inventory/providers/service_providers.dart';
import 'package:q_auto_inventory/screens/settings/settings_screen.dart';
import 'package:q_auto_inventory/services/permission_service.dart';

class _FakePermissionService implements PermissionService {
  @override
  bool hasPermission(List<String> permissions, String permission) =>
      permissions.contains(permission) || permissions.contains('*');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// What the Operator app can open, of the pages Settings links to.
const _operatorLike = AvailableRoutes({
  '/reports',
  '/admin/import',
  '/admin/categories',
  '/settings',
});

const _admin = ['admin', 'manage_items', 'manage_departments', 'manage_staff',
    'view_reports', '*'];

Widget _app(List<String> permissions, {AvailableRoutes? routes}) {
  Widget app = MaterialApp(
    home: const SettingsScreen(),
    onGenerateRoute: (settings) => MaterialPageRoute<void>(
      builder: (_) => Scaffold(body: Text('opened ${settings.name}')),
    ),
  );
  if (routes != null) {
    app = provider.Provider<AvailableRoutes>.value(value: routes, child: app);
  }
  return ProviderScope(
    overrides: [
      permissionServiceProvider.overrideWithValue(_FakePermissionService()),
      currentUserDataProvider.overrideWith(
        (ref) async => CurrentUserData(uid: 'u1', permissions: permissions),
      ),
    ],
    child: app,
  );
}

List<String> _titles(List<SettingsLink> links) =>
    [for (final link in links) link.title];

void main() {
  group('visibleSettingsLinks', () {
    bool Function(String) holder(List<String> permissions) =>
        (p) => permissions.contains(p) || permissions.contains('*');

    test('an admin in an app with every route sees every row', () {
      const all = AvailableRoutes.all();
      expect(
        visibleSettingsLinks(settingsManageLinks,
            routes: all, hasPermission: holder(_admin)),
        settingsManageLinks,
      );
      expect(
        visibleSettingsLinks(settingsAdminLinks,
            routes: all, hasPermission: holder(_admin)),
        settingsAdminLinks,
      );
    });

    test('rows the running app cannot open are left out, even for an admin',
        () {
      expect(
        _titles(visibleSettingsLinks(settingsManageLinks,
            routes: _operatorLike, hasPermission: holder(_admin))),
        ['Reports', 'Import from Excel', 'Categories'],
      );
      expect(
        visibleSettingsLinks(settingsAdminLinks,
            routes: _operatorLike, hasPermission: holder(_admin)),
        isEmpty,
      );
    });

    test('rows still follow the account\'s permissions', () {
      const all = AvailableRoutes.all();
      expect(
        _titles(visibleSettingsLinks(settingsManageLinks,
            routes: all, hasPermission: holder(['manage_staff']))),
        ['Staff'],
      );
      expect(
        visibleSettingsLinks(settingsAdminLinks,
            routes: all, hasPermission: holder(['manage_staff'])),
        isEmpty,
      );
      expect(
        visibleSettingsLinks(settingsManageLinks,
            routes: all, hasPermission: holder(['view_items'])),
        isEmpty,
      );
    });
  });

  test('AvailableRoutes defaults to everything', () {
    expect(const AvailableRoutes.all().has('/admin/staff'), isTrue);
    expect(_operatorLike.has('/admin/staff'), isFalse);
    expect(_operatorLike.has('/reports'), isTrue);
  });

  testWidgets('an app that declares nothing keeps every row', (tester) async {
    await tester.pumpWidget(_app(_admin));
    await tester.pumpAndSettle();

    for (final link in [...settingsManageLinks, ...settingsAdminLinks]) {
      await tester.scrollUntilVisible(find.text(link.title), 120);
      expect(find.text(link.title), findsOneWidget);
    }
  });

  testWidgets('an admin in the Operator app only sees rows that work there',
      (tester) async {
    await tester.pumpWidget(_app(_admin, routes: _operatorLike));
    await tester.pumpAndSettle();

    expect(find.text('Reports'), findsOneWidget);
    expect(find.text('Import from Excel'), findsOneWidget);
    expect(find.text('Categories'), findsOneWidget);
    for (final title in [
      'Departments',
      'Staff',
      'Locations',
      'System Settings',
      'Vehicle Check-outs',
      'Vehicle Maintenance',
      'Super Admin',
    ]) {
      expect(find.text(title), findsNothing, reason: title);
    }

    await tester.tap(find.text('Categories'));
    await tester.pumpAndSettle();
    expect(find.text('opened /admin/categories'), findsOneWidget);
  });

  testWidgets('a view-only account gets a message, not an empty page',
      (tester) async {
    await tester.pumpWidget(_app(const ['view_items'], routes: _operatorLike));
    await tester.pumpAndSettle();

    expect(find.text('Nothing to manage here with your account.'),
        findsOneWidget);
    expect(find.text('Reports'), findsNothing);
  });

  testWidgets(
      'an account whose only pages live in another app also gets the message',
      (tester) async {
    await tester
        .pumpWidget(_app(const ['manage_staff'], routes: _operatorLike));
    await tester.pumpAndSettle();

    expect(find.text('Staff'), findsNothing);
    expect(find.text('Nothing to manage here with your account.'),
        findsOneWidget);
  });
}
