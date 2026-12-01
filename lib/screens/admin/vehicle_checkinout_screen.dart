import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/skeleton_list.dart';

class VehicleCheckInOutScreen extends StatelessWidget {
  const VehicleCheckInOutScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final svc = context.read<VehicleService>();
    return StreamBuilder<List<VehicleCheckInOut>>(
      stream: svc.watchActiveCheckouts(),
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final records = snapshot.data ?? const <VehicleCheckInOut>[];

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 8, itemHeight: 64),
          );
        } else if (snapshot.hasError) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load check-outs',
            message: 'Failed to load: ${snapshot.error}',
          );
        } else if (records.isEmpty) {
          body = const AdminMessage(
            icon: Icons.directions_car_outlined,
            title: 'No active check-outs',
            message: 'Vehicles that are checked out will appear here.',
          );
        } else {
          body = ListView(
            padding: adminListPadding(context),
            children: [
              AdminListCard(
                children: [
                  for (final r in records)
                    AdminRow(
                      leading:
                          const AdminIconTile(Icons.directions_car_outlined),
                      title: 'Vehicle ${r.vehicleId}',
                      lines: [
                        'User ${r.userId}',
                        if (r.timestamp != null)
                          'Since ${formatShortDate(r.timestamp!.toLocal())}',
                      ],
                    ),
                ],
              ),
            ],
          );
        }

        return AdminPage(
          title: 'Check-outs',
          eyebrow: loading || snapshot.hasError
              ? 'Active vehicle check-outs'
              : adminCountLabel(records.length, 'vehicle out', 'vehicles out'),
          maxWidth: 760,
          body: AdminOnly(showError: true, child: body),
        );
      },
    );
  }
}
