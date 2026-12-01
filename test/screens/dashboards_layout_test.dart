import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart' as pv;
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/providers/permission_providers.dart';
import 'package:q_auto_inventory/providers/service_providers.dart';
import 'package:q_auto_inventory/screens/admin/analytics_screen.dart';
import 'package:q_auto_inventory/screens/admin/super_admin_dashboard_screen.dart';
import 'package:q_auto_inventory/screens/finance/finance_dashboard_screen.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/services/permission_service.dart';
import 'package:q_auto_inventory/widgets/porcelain_dashboard.dart';

List<InventoryItem> _items() {
  const departments = ['Workshop', 'Fleet', 'IT', 'Stores'];
  const statuses = ['active', 'active', 'maintenance', 'pending', 'retired'];
  return [
    for (var i = 0; i < 12; i++)
      InventoryItem.fromJson('item$i', {
        'assetId': 'QA-${1000 + i}',
        'name': 'Asset number $i with a fairly long descriptive name',
        'categoryId': i.isEven ? 'Tools' : 'Vehicles',
        'departmentId': departments[i % departments.length],
        'status': statuses[i % statuses.length],
        'purchasePrice': 1500.0 * (i + 1),
        'customFields': {'currentValue': 1000.0 * (i + 1)},
        if (i % 3 == 0) 'assignedTo': 'Ahmed Ali',
        if (i % 4 == 0) 'assetNumber': 'FA-$i',
      }),
  ];
}

class _FakeCatalog implements CatalogService {
  @override
  Future<List<InventoryItem>> listAllItems({
    String? departmentId,
    String? categoryId,
    int pageSize = 500,
  }) async =>
      _items();

  @override
  Future<List<InventoryItem>> listAllItemsFromDisk({
    String? departmentId,
    String? categoryId,
  }) async =>
      const [];

  @override
  Future<List<Category>> listCategories({bool includeInactive = true}) async =>
      const [
        Category(id: 'Tools', name: 'Tools'),
        Category(id: 'Vehicles', name: 'Vehicles'),
      ];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeDepartments implements DepartmentService {
  @override
  Future<List<Department>> listDepartments(
          {bool includeInactive = true}) async =>
      const [
        Department(id: 'Workshop', name: 'Workshop'),
        Department(id: 'Fleet', name: 'Fleet'),
      ];

  @override
  Future<List<Department>> listDepartmentsFromDisk(
          {bool includeInactive = true}) async =>
      const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeStaff implements StaffService {
  @override
  Future<List<StaffMember>> listStaff({bool activeOnly = true}) async => const [
        StaffMember(id: 's1', displayName: 'Ahmed Ali', email: 'a@example.com'),
      ];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeIssues implements IssueService {
  @override
  Future<List<Issue>> listOpenIssues({int limit = 100}) async => const [];

  @override
  Future<List<Issue>> listOpenIssuesFromDisk({int limit = 100}) async =>
      const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeHistory implements HistoryService {
  @override
  Future<List<HistoryEntry>> recentHistory({int limit = 10}) async => [
        for (var i = 0; i < 6; i++)
          HistoryEntry.fromJson('h$i', {
            'itemId': 'item$i',
            'action': i.isEven ? 'check_out' : 'check_in',
            'actorId': 'u',
            'timestamp': Timestamp.fromDate(
                DateTime.now().subtract(Duration(days: i))),
          }),
      ];

  @override
  Future<List<HistoryEntry>> recentHistoryFromDisk({int limit = 10}) async =>
      const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakePermissions implements PermissionService {
  @override
  bool hasPermission(List<String> permissions, String permission) =>
      permissions.contains(permission) || permissions.contains('*');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _app(Widget home, {List<String> permissions = const ['admin']}) {
  return ProviderScope(
    overrides: [
      currentUserDataProvider.overrideWith(
        (ref) async => CurrentUserData(uid: 'u', permissions: permissions),
      ),
      permissionServiceProvider.overrideWithValue(_FakePermissions()),
    ],
    child: pv.MultiProvider(
      providers: [
        pv.Provider<CatalogService>.value(value: _FakeCatalog()),
        pv.Provider<DepartmentService>.value(value: _FakeDepartments()),
        pv.Provider<StaffService>.value(value: _FakeStaff()),
        pv.Provider<IssueService>.value(value: _FakeIssues()),
        pv.Provider<HistoryService>.value(value: _FakeHistory()),
        pv.Provider<PermissionService>.value(value: _FakePermissions()),
      ],
      child: MaterialApp(home: home),
    ),
  );
}

Future<void> _settle(WidgetTester tester) async {
  // Fixed pumps: loading skeletons animate forever, so pumpAndSettle would
  // never return if a screen were stuck loading.
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 200));
  }
}

void _useScreen(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
}

void main() {
  for (final size in const [Size(1400, 1000), Size(360, 800)]) {
    final label = '${size.width.toInt()}px';

    testWidgets('finance dashboard lays out at $label', (tester) async {
      _useScreen(tester, size);
      await tester.pumpWidget(_app(const FinanceDashboardScreen()));
      await _settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('Finance'), findsOneWidget);
      expect(find.text('12 assets'), findsOneWidget);
      expect(find.text('Total Purchase Value'), findsOneWidget);
      // 1,500 x (1 + ... + 12) = 117,000.
      expect(find.text('QAR 117.0K'), findsOneWidget);
      expect(find.byType(PorcelainStatCard), findsNWidgets(4));
      expect(find.text('Items Missing Asset Numbers'), findsOneWidget);
      expect(find.text('9 of 12 items (75.0%)'), findsOneWidget);
    });

    testWidgets('super admin dashboard lays out at $label', (tester) async {
      _useScreen(tester, size);
      await tester.pumpWidget(_app(const SuperAdminDashboardScreen()));
      await _settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('Super Admin'), findsOneWidget);
      expect(find.text('Total Items'), findsOneWidget);
      expect(find.byType(PorcelainStatCard), findsNWidgets(7));
      expect(find.byType(PorcelainMenuTile), findsNWidgets(14));
      if (size.width >= 900) {
        // On a phone the charts sit below the fold of the lazy list.
        expect(find.text('Items by Status'), findsOneWidget);
      } else {
        await tester.scrollUntilVisible(find.text('Items by Status'), 400,
            scrollable: find.byType(Scrollable).first);
        await _settle(tester);
        expect(tester.takeException(), isNull);
      }
    });
  }

  for (final size in const [Size(1400, 1000), Size(360, 800)]) {
    testWidgets('analytics lays out at ${size.width.toInt()}px and switches range',
        (tester) async {
      _useScreen(tester, size);
      await tester.pumpWidget(_app(const AnalyticsScreen()));
      await _settle(tester);

      expect(tester.takeException(), isNull);
      expect(find.text('Analytics'), findsOneWidget);
      expect(find.byType(PorcelainStatCard), findsNWidgets(8));
      expect(find.text('Total Assets'), findsOneWidget);

      // The range pills use short labels on a narrow phone.
      final sevenDays = size.width < 400 ? '7D' : '7 Days';
      await tester.tap(find.text(sevenDays));
      await _settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.byType(PorcelainStatCard), findsNWidgets(8));
    });
  }

  testWidgets('menu leaves out sections the user may not open, without gaps',
      (tester) async {
    _useScreen(tester, const Size(1400, 1000));
    await tester.pumpWidget(_app(
      const SuperAdminDashboardScreen(),
      permissions: const ['manage_items'],
    ));
    await _settle(tester);

    expect(tester.takeException(), isNull);
    // manage_items: Categories, Approvals, Import Excel.
    expect(find.byType(PorcelainMenuTile), findsNWidgets(3));
    expect(find.text('Categories'), findsOneWidget);
    expect(find.text('Permissions'), findsNothing);
    expect(find.text('User Management'), findsNothing);
  });
}
