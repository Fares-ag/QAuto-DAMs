import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

import '../../theme/app_theme.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_item_row.dart';
import '../../widgets/skeleton_list.dart';

class DataAuditScreen extends StatefulWidget {
  const DataAuditScreen({super.key});

  @override
  State<DataAuditScreen> createState() => _DataAuditScreenState();
}

class _DataAuditScreenState extends State<DataAuditScreen> {
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;
  final List<String> _collections = const [
    'assetCounter',
    'categories',
    'comments',
    'departments',
    'history',
    'issues',
    'items',
    'locations',
    'permissionSets',
    'staff',
    'subDepartments',
    'sub_departments',
    'system',
    'users',
    'vehicle_checkinout',
    'vehicle_maintenance',
  ];

  bool _loading = false;
  Map<String, int> _counts = <String, int>{};
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadCounts();
  }

  Future<void> _loadCounts() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final Map<String, int> results = <String, int>{};
    try {
      for (final name in _collections) {
        try {
          // Prefer server-side aggregation count if available
          final aggregateQuery = _firestore.collection(name).count();
          final aggregateSnapshot = await aggregateQuery.get();
          results[name] = aggregateSnapshot.count as int;
        } catch (_) {
          // Fallback: do a lightweight estimate by fetching first page size (not accurate for huge datasets)
          final snap = await _firestore.collection(name).limit(1000).get();
          results[name] = snap.size; // indicates at least this many
        }
      }
      if (!mounted) return;
      setState(() {
        _counts = results;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _showPreview(String name) async {
    try {
      final snapshot = await _firestore.collection(name).limit(5).get();
      if (!mounted) return;
      if (snapshot.docs.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('No documents found in $name')),
        );
        return;
      }
      await showAdminDialog<void>(
        context: context,
        title: name,
        message: 'First ${snapshot.docs.length} '
            '${snapshot.docs.length == 1 ? 'document' : 'documents'}',
        maxWidth: 560,
        builder: (dialogContext) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final doc in snapshot.docs)
              Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppTheme.lightBg,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      doc.id,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: AppTheme.primary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _formatPreview(doc.data()),
                      style: const TextStyle(
                        fontSize: 13,
                        height: 1.45,
                        fontWeight: FontWeight.w500,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        actions: (dialogContext) => [
          AdminPrimaryButton(
            label: 'Done',
            onPressed: () => Navigator.pop(dialogContext),
          ),
        ],
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Failed to load $name: $e')),
      );
    }
  }

  String _formatPreview(Map<String, dynamic> data) {
    final entries = data.entries.take(4).map((e) => '${e.key}: ${e.value}');
    return entries.join('\n');
  }

  @override
  Widget build(BuildContext context) {
    final error = _error;
    Widget body;
    if (_loading) {
      body = Padding(
        padding: adminListPadding(context),
        child: const SkeletonList(itemCount: 10, itemHeight: 60),
      );
    } else if (error != null) {
      body = AdminMessage(
        icon: Icons.wifi_off_rounded,
        title: 'Could not count the data',
        message: 'Error: $error',
        action: AdminPrimaryButton(
          label: 'Try again',
          icon: Icons.refresh_rounded,
          onPressed: _loadCounts,
        ),
      );
    } else {
      body = ListView(
        padding: adminListPadding(context),
        children: [
          AdminListCard(
            children: [
              for (final name in _collections)
                AdminRow(
                  leading: const AdminIconTile(Icons.storage_outlined),
                  title: name,
                  trailing: [
                    Text(
                      _counts[name] == null
                          ? '—'
                          : porcelainCount(_counts[name]!),
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppTheme.primary,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                    const SizedBox(width: 6),
                    const Icon(Icons.chevron_right_rounded,
                        size: 20, color: AppTheme.lightTextTertiary),
                  ],
                  onTap: () => _showPreview(name),
                ),
            ],
          ),
        ],
      );
    }

    return AdminOnly(
      showError: true,
      child: AdminPage(
        title: 'Data audit',
        eyebrow: adminCountLabel(_collections.length, 'collection'),
        maxWidth: 760,
        actions: [
          PorcelainIconButton(
            icon: Icons.refresh_rounded,
            tooltip: 'Refresh',
            onPressed: _loading ? null : _loadCounts,
          ),
        ],
        body: body,
      ),
    );
  }
}
