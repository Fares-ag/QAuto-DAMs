import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/firestore_models.dart';
import '../../providers/data_providers.dart';
import '../../providers/service_providers.dart';
import '../../services/name_directory.dart';
import '../../theme/app_theme.dart';
import '../../widgets/empty_state.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_form.dart';
import '../../widgets/skeleton_list.dart';

/// Category and department names for the ids on the cards. Loaded once per
/// visit; includes inactive ones, since a pending item may point at one.
final _approvalNamesProvider =
    FutureProvider.autoDispose<NameDirectory>((ref) {
  return NameDirectory.load(
    catalog: ref.watch(catalogServiceProvider),
    departments: ref.watch(departmentServiceProvider),
  );
});

class ApprovalQueueScreen extends ConsumerWidget {
  const ApprovalQueueScreen({super.key});

  Future<void> _handleDecision(
    BuildContext context,
    WidgetRef ref,
    InventoryItem item,
    bool approve,
  ) async {
    final catalog = ref.read(catalogServiceProvider);
    final messenger = ScaffoldMessenger.of(context);
    final status = approve ? 'active' : 'rejected';
    try {
      await catalog.updateItemStatus(item.id, status);
    } catch (e) {
      // A refused or failed write is reported instead of being lost.
      messenger.showSnackBar(
        SnackBar(
          content: Text(
              'Could not ${approve ? 'approve' : 'reject'} ${item.name}: $e'),
        ),
      );
      return;
    }
    messenger.showSnackBar(
      SnackBar(
        content:
            Text(approve ? 'Approved ${item.name}' : 'Rejected ${item.name}'),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Uses Riverpod StreamProvider — no more context.watch<CatalogService>()
    // so only approval-queue changes cause rebuilds, not the whole CatalogService.
    final approvalsAsync = ref.watch(pendingApprovalsProvider);
    final pending = approvalsAsync.valueOrNull?.length;
    // Null until the names have loaded: the cards then show the asset id
    // alone rather than flashing raw document ids.
    final names = ref.watch(_approvalNamesProvider).valueOrNull;

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: PorcelainFormWidth(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const PorcelainTopBar(),
              Padding(
                padding: const EdgeInsets.fromLTRB(22, 18, 22, 0),
                child: PorcelainPageTitle(
                  title: 'Approvals',
                  eyebrow: pending == null
                      ? null
                      : pending == 0
                          ? 'Nothing pending'
                          : '$pending pending',
                ),
              ),
              Expanded(
                child: ItemManagementOnly(
                  showError: true,
                  child: approvalsAsync.when(
                    loading: () => const Padding(
                      padding: EdgeInsets.fromLTRB(22, 22, 22, 0),
                      child: SkeletonList(itemCount: 6, itemHeight: 120),
                    ),
                    error: (err, _) => Center(
                      child: Padding(
                        padding: const EdgeInsets.all(22),
                        child: EmptyState(
                          icon: Icons.error_outline_rounded,
                          title: 'Failed to load approvals',
                          message: err.toString(),
                          iconColor: AppTheme.primary,
                        ),
                      ),
                    ),
                    data: (items) {
                      if (items.isEmpty) {
                        return const EmptyState(
                          icon: Icons.check_circle_outline_rounded,
                          title: 'All caught up!',
                          message: 'No items are awaiting approval.',
                          iconColor: AppTheme.primary,
                        );
                      }
                      return ListView.separated(
                        padding: EdgeInsets.fromLTRB(22, 22, 22,
                            24 + MediaQuery.paddingOf(context).bottom),
                        itemCount: items.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          final item = items[index];
                          return _ApprovalCard(
                            item: item,
                            names: names,
                            onApprove: () =>
                                _handleDecision(context, ref, item, true),
                            onReject: () =>
                                _handleDecision(context, ref, item, false),
                          );
                        },
                      );
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The grey line under an approval card's title: asset id, category name,
/// department name. With [names] null (still loading) only the asset id is
/// shown; a value that is not a known id is shown as stored, since older
/// records hold a name there.
@visibleForTesting
String approvalCardDetails(InventoryItem item, NameDirectory? names) {
  final category = names?.category(item.categoryId) ?? '';
  final department = names?.department(item.departmentId) ?? '';
  return [
    item.assetId,
    if (category.isNotEmpty) category,
    if (department.isNotEmpty) department,
  ].join(' · ');
}

class _ApprovalCard extends StatelessWidget {
  const _ApprovalCard({
    required this.item,
    required this.names,
    required this.onApprove,
    required this.onReject,
  });

  final InventoryItem item;

  /// Null while the category and department names are still loading.
  final NameDirectory? names;
  final VoidCallback onApprove;
  final VoidCallback onReject;

  @override
  Widget build(BuildContext context) {
    final added = item.createdAt;
    final details = approvalCardDetails(item, names);

    return PorcelainCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const PorcelainIconTile(icon: Icons.pending_actions_rounded),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -0.2,
                        color: AppTheme.primary,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      details,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    if (added != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        'Added ${formatShortDate(added)}',
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: AppTheme.lightTextSecondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: onReject,
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                  ),
                  child: const Text('Reject'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: FilledButton(
                  onPressed: onApprove,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                  ),
                  child: const Text('Approve'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
