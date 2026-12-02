import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:firebase_auth/firebase_auth.dart';

import 'package:q_auto_inventory/services/firebase_services.dart';
import 'package:q_auto_inventory/services/permission_service.dart';
import 'package:q_auto_inventory/services/offline_queue_service.dart';
import 'package:q_auto_inventory/services/data_preloader_service.dart';
import 'package:q_auto_inventory/services/stocktake_service.dart';
import 'package:q_auto_inventory/theme/app_theme.dart';
import 'package:q_auto_inventory/navigation/app_router.dart'
    show ItemDetailArgs;
import 'package:q_auto_inventory/navigation/available_routes.dart';
import 'package:q_auto_inventory/navigation/permission_guard_wrapper.dart';
import 'package:q_auto_inventory/screens/admin/category_management_screen.dart';
import 'package:q_auto_inventory/screens/admin/excel_import_screen.dart';
import 'package:q_auto_inventory/screens/auth/login_screen.dart';
import 'package:q_auto_inventory/screens/home/root_shell.dart';
import 'package:q_auto_inventory/screens/items/items_screen.dart';
import 'package:q_auto_inventory/screens/items/item_detail_screen.dart';
import 'package:q_auto_inventory/screens/items/add_item_screen.dart';
import 'package:q_auto_inventory/screens/approvals/approval_queue_screen.dart';
import 'package:q_auto_inventory/screens/qr/bulk_qr_print_screen.dart';
import 'package:q_auto_inventory/screens/reports/reports_hub_screen.dart';
import 'package:q_auto_inventory/screens/settings/settings_screen.dart';
import 'package:q_auto_inventory/screens/stocktake/stocktake_start_screen.dart';
import 'package:q_auto_inventory/widgets/asset_preloader_widget.dart';
import 'package:q_auto_inventory/widgets/portal_access_gate.dart';
import 'package:q_auto_inventory/widgets/session_auth_gate.dart';

class OperatorApp extends StatelessWidget {
  const OperatorApp({super.key, required this.bootstrapper});

  final FirebaseBootstrapper bootstrapper;

  /// The app's route table, exposed so routing can be unit-tested.
  @visibleForTesting
  static Route<dynamic> generateRoute(RouteSettings settings) =>
      _OperatorRouter.onGenerateRoute(settings);

  /// The named routes this app can open. Provided to the widget tree so the
  /// shared Settings and Profile screens only link to pages that exist here
  /// (departments, staff, system settings and the like live in the Admin
  /// portal).
  static const AvailableRoutes availableRoutes =
      AvailableRoutes(_OperatorRouter.routeNames);

  /// The names behind [availableRoutes], exposed so a test can check them
  /// against the route table.
  @visibleForTesting
  static const Set<String> routeNames = _OperatorRouter.routeNames;

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider.value(value: bootstrapper.firestore),
        ChangeNotifierProvider(create: (_) => OfflineQueueService()),
        ProxyProvider<OfflineQueueService, CatalogService>(
          update: (ctx, queue, _) =>
              CatalogService(bootstrapper.firestore, offlineQueue: queue),
        ),
        Provider(create: (_) => DepartmentService(bootstrapper.firestore)),
        Provider(create: (_) => CommentService(bootstrapper.firestore)),
        Provider(create: (_) => IssueService(bootstrapper.firestore)),
        Provider(create: (_) => HistoryService(bootstrapper.firestore)),
        Provider(create: (_) => StaffService(bootstrapper.firestore)),
        Provider(create: (_) => StocktakeService(bootstrapper.firestore)),
        Provider(
          create: (_) =>
              PermissionService(firestore: bootstrapper.firestore),
        ),
        Provider(
          create: (ctx) => DataPreloaderService(
            catalog: ctx.read<CatalogService>(),
            departments: ctx.read<DepartmentService>(),
            staff: ctx.read<StaffService>(),
          ),
        ),
        Provider.value(value: bootstrapper),
        Provider<AvailableRoutes>.value(value: availableRoutes),
      ],
      child: MaterialApp(
        title: 'Inventory — Operator',
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light,
        darkTheme: AppTheme.dark,
        themeMode: ThemeMode.light,
        home: const _OperatorAuthWrapper(),
        onGenerateRoute: _OperatorRouter.onGenerateRoute,
      ),
    );
  }
}

// ── Auth wrapper ─────────────────────────────────────────────────────────────

class _OperatorAuthWrapper extends StatelessWidget {
  const _OperatorAuthWrapper();

  @override
  Widget build(BuildContext context) {
    final bootstrapper = context.read<FirebaseBootstrapper>();
    final permissionService = context.read<PermissionService>();
    return StreamBuilder<User?>(
      stream: bootstrapper.auth.authStateChanges(),
      initialData: bootstrapper.auth.currentUser,
      builder: (ctx, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting &&
            snapshot.data == null) {
          return const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          );
        }
        final user = snapshot.data;
        if (user == null) return const LoginScreen();
        return SessionAuthGate(
          user: user,
          bootstrapper: bootstrapper,
          permissionService: permissionService,
          child: PortalAccessGate(
            user: user,
            bootstrapper: bootstrapper,
            permissionService: permissionService,
            portalName: 'Operator',
            child: const AssetPreloaderWidget(child: RootShell()),
          ),
        );
      },
    );
  }
}

// ── Operator router — operator-accessible routes only ────────────────────────

class _OperatorRouter {
  /// Every route name [onGenerateRoute] handles. Keep the two in step: a
  /// test checks that each name here opens a page and that no other
  /// Settings link does.
  static const Set<String> routeNames = {
    '/',
    '/items',
    '/items/add',
    '/items/details',
    '/approvals',
    BulkQrPrintScreen.routeName,
    StocktakeStartScreen.routeName,
    '/reports',
    '/settings',
    '/admin/categories',
    '/admin/import',
    '/login',
  };

  static Route<dynamic> onGenerateRoute(RouteSettings settings) {
    switch (settings.name) {
      case '/':
        return MaterialPageRoute(builder: (_) => const RootShell());
      case '/items':
        return MaterialPageRoute(builder: (_) => const ItemsScreen());
      case '/items/add':
        return _guarded(
          builder: (_) => const AddItemScreen(),
          permission: 'manage_items',
        );
      case '/items/details':
        final args = settings.arguments;
        if (args is ItemDetailArgs) {
          return MaterialPageRoute(
            builder: (_) => ItemDetailScreen(item: args.item),
          );
        }
        return _error('Missing item for details');
      case '/approvals':
        return _guarded(
          builder: (_) => const ApprovalQueueScreen(),
          permission: 'manage_items',
        );
      case BulkQrPrintScreen.routeName:
        return _guarded(
          builder: (_) => const BulkQrPrintScreen(),
          permission: 'manage_items',
        );
      case StocktakeStartScreen.routeName:
        return _guarded(
          builder: (_) => const StocktakeStartScreen(),
          permission: 'manage_items',
        );
      case '/reports':
        return _guarded(
          builder: (_) => const ReportsHubScreen(),
          permission: 'view_reports',
        );
      case '/settings':
        return MaterialPageRoute(builder: (_) => const SettingsScreen());
      case '/admin/categories':
        return _guarded(
          builder: (_) => const CategoryManagementScreen(),
          permission: 'manage_items',
        );
      case '/admin/import':
        return _guarded(
          builder: (_) => const ExcelImportScreen(),
          permission: 'manage_items',
        );
      case '/login':
        return MaterialPageRoute(builder: (_) => const LoginScreen());
      default:
        if ((settings.name ?? '').startsWith('/admin')) {
          return _error('This section is only available in the Admin portal.');
        }
        return _error('Route not found: ${settings.name}');
    }
  }

  static Route<dynamic> _guarded({
    required Widget Function(BuildContext) builder,
    required String permission,
  }) =>
      MaterialPageRoute(
        builder: (ctx) => PermissionGuardWrapper(
          permission: permission,
          child: builder(ctx),
        ),
      );

  static MaterialPageRoute _error(String msg) => MaterialPageRoute(
        builder: (_) => Scaffold(
          appBar: AppBar(title: const Text('Not found')),
          body: Center(child: Text(msg)),
        ),
      );
}
