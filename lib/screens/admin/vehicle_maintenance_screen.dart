import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';

class VehicleMaintenanceScreen extends StatefulWidget {
  const VehicleMaintenanceScreen({super.key});

  @override
  State<VehicleMaintenanceScreen> createState() => _VehicleMaintenanceScreenState();
}

class _VehicleMaintenanceScreenState extends State<VehicleMaintenanceScreen> {
  final TextEditingController _vehicleCtrl = TextEditingController();
  Future<List<VehicleMaintenance>>? _future;

  @override
  void dispose() {
    _vehicleCtrl.dispose();
    super.dispose();
  }

  void _search() {
    final id = _vehicleCtrl.text.trim();
    if (id.isEmpty) return;
    setState(() {
      _future = context.read<VehicleService>().listMaintenance(id);
    });
  }

  @override
  Widget build(BuildContext context) {
    return AdminPage(
      title: 'Maintenance',
      eyebrow: 'Vehicle service records',
      maxWidth: 760,
      body: AdminOnly(
        showError: true,
        child: ListView(
          padding: adminListPadding(context),
          children: [
            PorcelainSearchField(
              controller: _vehicleCtrl,
              hintText: 'Vehicle ID',
              onSubmitted: (_) => _search(),
              trailing: PorcelainFieldButton(
                icon: Icons.arrow_forward_rounded,
                tooltip: 'Search',
                onPressed: _search,
                active: true,
              ),
            ),
            const SizedBox(height: 18),
            if (_future == null)
              const Padding(
                padding: EdgeInsets.only(top: 40),
                child: AdminMessage(
                  icon: Icons.directions_car_outlined,
                  title: 'Look up a vehicle',
                  message: 'Enter a vehicle ID to view its maintenance '
                      'records.',
                ),
              )
            else
              FutureBuilder<List<VehicleMaintenance>>(
                future: _future,
                builder: (context, snapshot) {
                  if (snapshot.connectionState == ConnectionState.waiting) {
                    return const SkeletonList(itemCount: 6, itemHeight: 64);
                  }
                  if (snapshot.hasError) {
                    return Padding(
                      padding: const EdgeInsets.only(top: 40),
                      child: AdminMessage(
                        icon: Icons.wifi_off_rounded,
                        title: 'Could not load records',
                        message: 'Failed to load: ${snapshot.error}',
                      ),
                    );
                  }
                  final list = snapshot.data ?? const [];
                  if (list.isEmpty) {
                    return const Padding(
                      padding: EdgeInsets.only(top: 40),
                      child: AdminMessage(
                        icon: Icons.build_outlined,
                        title: 'No maintenance records found',
                      ),
                    );
                  }
                  return AdminListCard(
                    children: [
                      for (final m in list)
                        AdminRow(
                          leading: const AdminIconTile(Icons.build_outlined),
                          title: m.type,
                          lines: [
                            'Due ${formatShortDate(m.scheduledDate)}',
                          ],
                          status: m.completedDate == null
                              ? const PorcelainPill('Pending',
                                  tone: PorcelainPillTone.outline)
                              : const PorcelainPill('Completed'),
                        ),
                    ],
                  );
                },
              ),
          ],
        ),
      ),
    );
  }
}
