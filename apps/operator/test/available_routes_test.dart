import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/navigation/app_router.dart';
import 'package:q_auto_inventory/screens/settings/settings_screen.dart';
import 'package:q_auto_inventory_operator/operator_app.dart';

// The shared Settings and Profile screens hide links the running app cannot
// open, going by what the app declares (OperatorApp.availableRoutes). These
// tests hold that declaration to the real route table, so a link can never
// again lead to "Not found: only available in the Admin portal".
void main() {
  const item = InventoryItem(
    id: 'item-1',
    assetId: 'QA-0001',
    name: 'Test item',
    categoryId: 'cat',
    departmentId: 'dept',
  );

  Future<BuildContext> pumpContext(WidgetTester tester) async {
    late BuildContext context;
    await tester.pumpWidget(Builder(builder: (ctx) {
      context = ctx;
      return const SizedBox.shrink();
    }));
    return context;
  }

  /// Whether the router answers [name] with a real page rather than its
  /// "Not found" page.
  bool opensAPage(BuildContext context, String name) {
    final route = OperatorApp.generateRoute(RouteSettings(
      name: name,
      arguments: name == AppRouter.itemDetailsRoute
          ? const ItemDetailArgs(item: item)
          : null,
    ));
    final page = (route as MaterialPageRoute<dynamic>).builder(context);
    if (page is! Scaffold) return true;
    final title = (page.appBar as AppBar?)?.title;
    return !(title is Text && title.data == 'Not found');
  }

  testWidgets('every declared route opens a page', (tester) async {
    final context = await pumpContext(tester);

    expect(OperatorApp.routeNames, isNotEmpty);
    for (final name in OperatorApp.routeNames) {
      expect(OperatorApp.availableRoutes.has(name), isTrue, reason: name);
      expect(opensAPage(context, name), isTrue, reason: name);
    }
  });

  testWidgets('a Settings or Profile link is offered exactly when it works',
      (tester) async {
    final context = await pumpContext(tester);

    final linked = [
      for (final link in [...settingsManageLinks, ...settingsAdminLinks])
        link.route,
      // Profile's "Super Admin Dashboard".
      AppRouter.superAdminRoute,
    ];
    for (final name in linked) {
      expect(
        OperatorApp.availableRoutes.has(name),
        opensAPage(context, name),
        reason: name,
      );
    }
  });

  test('the Operator app has reports, import and categories only', () {
    final offered = [
      for (final link in [...settingsManageLinks, ...settingsAdminLinks])
        if (OperatorApp.availableRoutes.has(link.route)) link.title,
    ];

    expect(offered, ['Reports', 'Import from Excel', 'Categories']);
    expect(OperatorApp.availableRoutes.has(AppRouter.superAdminRoute), isFalse);
  });
}
