import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/navigation/app_router.dart';
import 'package:q_auto_inventory/navigation/permission_guard_wrapper.dart';
import 'package:q_auto_inventory/screens/items/item_detail_screen.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_start_screen.dart';
import 'package:q_auto_inventory_operator/operator_app.dart';

// Regression test: the shared QR scanner and All Items screens navigate with
// the shared ItemDetailArgs class. This app used to declare a second copy of
// that class, so the router's type check failed and every scan ended at
// "Missing item for details".
void main() {
  const item = InventoryItem(
    id: 'item-1',
    assetId: 'QA-0001',
    name: 'Test item',
    categoryId: 'cat',
    departmentId: 'dept',
  );

  testWidgets('item details route accepts the shared ItemDetailArgs',
      (tester) async {
    late BuildContext context;
    await tester.pumpWidget(Builder(builder: (ctx) {
      context = ctx;
      return const SizedBox.shrink();
    }));

    final route = OperatorApp.generateRoute(
      const RouteSettings(
        name: AppRouter.itemDetailsRoute,
        arguments: ItemDetailArgs(item: item),
      ),
    );

    expect(route, isA<MaterialPageRoute<dynamic>>());
    final page = (route as MaterialPageRoute<dynamic>).builder(context);
    expect(page, isA<ItemDetailScreen>());
  });

  testWidgets('stocktake route is guarded by manage_items', (tester) async {
    late BuildContext context;
    await tester.pumpWidget(Builder(builder: (ctx) {
      context = ctx;
      return const SizedBox.shrink();
    }));

    final route = OperatorApp.generateRoute(
      const RouteSettings(name: StocktakeStartScreen.routeName),
    );

    expect(StocktakeStartScreen.routeName, '/stocktake');
    final page = (route as MaterialPageRoute<dynamic>).builder(context);
    expect(page, isA<PermissionGuardWrapper>());
    final guard = page as PermissionGuardWrapper;
    expect(guard.permission, 'manage_items');
    expect(guard.child, isA<StocktakeStartScreen>());
  });
}
