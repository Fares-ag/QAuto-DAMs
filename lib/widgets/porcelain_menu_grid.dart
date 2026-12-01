import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../providers/permission_providers.dart';
import '../providers/service_providers.dart';
import 'porcelain_dashboard.dart';

/// One destination in a [PorcelainMenuGrid].
class PorcelainMenuEntry {
  const PorcelainMenuEntry({
    required this.icon,
    required this.label,
    required this.onTap,
    this.description,
    this.permission,
  });

  final IconData icon;
  final String label;
  final String? description;
  final VoidCallback onTap;

  /// Permission needed to see the entry (admins always pass), or null when
  /// everyone may see it. Uses the same rule as `PermissionGuard`.
  final String? permission;
}

/// A responsive grid of menu tiles that leaves out the entries the signed-in
/// user may not open, so the grid has no gaps.
class PorcelainMenuGrid extends ConsumerWidget {
  const PorcelainMenuGrid({super.key, required this.entries});

  final List<PorcelainMenuEntry> entries;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(currentUserDataProvider).valueOrNull;
    final permissions = ref.read(permissionServiceProvider);
    final granted = user?.permissions;
    final isAdmin =
        granted != null && permissions.hasPermission(granted, 'admin');

    bool visible(PorcelainMenuEntry entry) {
      final needed = entry.permission;
      if (needed == null) return true;
      // While permissions load (or fail to), guarded entries stay hidden.
      if (granted == null) return false;
      return isAdmin || permissions.hasPermission(granted, needed);
    }

    return PorcelainGrid(
      columns: PorcelainGrid.tileColumns,
      children: [
        for (final entry in entries.where(visible))
          PorcelainMenuTile(
            icon: entry.icon,
            label: entry.label,
            description: entry.description,
            onTap: entry.onTap,
          ),
      ],
    );
  }
}
