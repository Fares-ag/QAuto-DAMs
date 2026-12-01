import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/skeleton_list.dart';

class LocationsManagementScreen extends StatefulWidget {
  const LocationsManagementScreen({super.key});

  @override
  State<LocationsManagementScreen> createState() => _LocationsManagementScreenState();
}

class _LocationsManagementScreenState extends State<LocationsManagementScreen> {
  late Future<List<Location>> _locationsFuture;

  @override
  void initState() {
    super.initState();
    _reload();
  }

  void _reload() {
    _locationsFuture = context.read<CatalogService>().listLocations();
  }

  Future<void> _refresh() async {
    setState(_reload);
    await _locationsFuture;
  }

  Future<void> _showLocationDialog({Location? location}) async {
    final nameCtrl = TextEditingController(text: location?.name ?? '');
    final addressCtrl = TextEditingController(text: location?.address ?? '');
    final notesCtrl = TextEditingController(text: location?.notes ?? '');
    final isPrimary = ValueNotifier<bool>(location?.isPrimary ?? false);
    final catalog = context.read<CatalogService>();

    final result = await showAdminDialog<bool>(
      context: context,
      title: location == null ? 'Add location' : 'Edit location',
      builder: (dialogContext) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          AdminField(
            label: 'Name',
            child: TextField(
              controller: nameCtrl,
              textCapitalization: TextCapitalization.words,
              decoration: adminFieldDecoration(hintText: 'For example, Yard B'),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Address',
            child: TextField(
              controller: addressCtrl,
              decoration: adminFieldDecoration(),
            ),
          ),
          const SizedBox(height: 14),
          AdminField(
            label: 'Notes',
            child: TextField(
              controller: notesCtrl,
              decoration: adminFieldDecoration(),
            ),
          ),
          const SizedBox(height: 14),
          ValueListenableBuilder<bool>(
            valueListenable: isPrimary,
            builder: (_, v, __) => AdminSwitchRow(
              label: 'Primary location',
              value: v,
              onChanged: (nv) => isPrimary.value = nv,
            ),
          ),
        ],
      ),
      actions: (dialogContext) => [
        TextButton(
          onPressed: () => Navigator.pop(dialogContext, false),
          child: const Text('Cancel'),
        ),
        AdminPrimaryButton(
          label: 'Save',
          onPressed: () => Navigator.pop(dialogContext, true),
        ),
      ],
    );

    if (result == true) {
      final name = nameCtrl.text.trim();
      final address = addressCtrl.text.trim().isEmpty ? null : addressCtrl.text.trim();
      final notes = notesCtrl.text.trim().isEmpty ? null : notesCtrl.text.trim();
      if (name.isEmpty) return;
      if (location == null) {
        await catalog.createLocation(name: name, address: address, notes: notes, isPrimary: isPrimary.value);
      } else {
        await catalog.updateLocation(Location(
          id: location.id,
          name: name,
          address: address,
          notes: notes,
          parentLocationId: location.parentLocationId,
          isPrimary: isPrimary.value,
        ));
      }
      if (mounted) await _refresh();
    }
  }

  Future<void> _deleteLocation(Location loc) async {
    final catalog = context.read<CatalogService>();
    final confirm = await showAdminConfirm(
      context: context,
      title: 'Delete location',
      message: 'Delete "${loc.name}"?',
      confirmLabel: 'Delete',
      destructive: true,
    );
    if (confirm) {
      await catalog.deleteLocation(loc.id);
      if (mounted) await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Location>>(
      future: _locationsFuture,
      builder: (context, snapshot) {
        final loading = snapshot.connectionState == ConnectionState.waiting;
        final locations = snapshot.data ?? const <Location>[];

        Widget body;
        if (loading) {
          body = Padding(
            padding: adminListPadding(context),
            child: const SkeletonList(itemCount: 10, itemHeight: 64),
          );
        } else if (snapshot.hasError) {
          body = AdminMessage(
            icon: Icons.wifi_off_rounded,
            title: 'Could not load locations',
            message: 'Failed to load locations: ${snapshot.error}',
            action: AdminPrimaryButton(
              label: 'Try again',
              icon: Icons.refresh_rounded,
              onPressed: _refresh,
            ),
          );
        } else if (locations.isEmpty) {
          body = const AdminMessage(
            icon: Icons.place_outlined,
            title: 'No locations found',
            message: 'Add the places where items are kept, such as a yard, '
                'a store room or a workshop bay.',
          );
        } else {
          body = RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              padding: adminListPadding(context),
              children: [
                AdminListCard(
                  children: [
                    for (final loc in locations)
                      AdminRow(
                        leading: const AdminIconTile(Icons.place_outlined),
                        title: loc.name,
                        lines: [loc.address ?? loc.notes ?? ''],
                        status: loc.isPrimary
                            ? const PorcelainPill('Primary')
                            : null,
                        trailing: [
                          AdminRowButton(
                            icon: Icons.edit_outlined,
                            tooltip: 'Edit location',
                            onPressed: () => _showLocationDialog(location: loc),
                          ),
                          AdminRowButton(
                            icon: Icons.delete_outline_rounded,
                            tooltip: 'Delete location',
                            onPressed: () => _deleteLocation(loc),
                          ),
                        ],
                        onTap: () => _showLocationDialog(location: loc),
                      ),
                  ],
                ),
              ],
            ),
          );
        }

        return AdminPage(
          title: 'Locations',
          eyebrow: loading || snapshot.hasError
              ? 'Where items are kept'
              : adminCountLabel(locations.length, 'location'),
          actions: [
            DepartmentManagementOnly(
              child: AdminAddButton(
                label: 'Add location',
                icon: Icons.add_location_alt_outlined,
                onPressed: () => _showLocationDialog(),
              ),
            ),
          ],
          body: DepartmentManagementOnly(showError: true, child: body),
        );
      },
    );
  }
}
