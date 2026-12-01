import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/firestore_models.dart';
import '../services/firebase_services.dart';
import '../theme/app_theme.dart';
import '../utils/date_formatter.dart';
import 'empty_state.dart';
import 'skeleton_list.dart';

/// Live history for one item: check-outs, returns (with signatures) and
/// edits. New entries appear as they are saved, from this device or another.
/// Checking in and out is done from the custody card at the top of the item
/// page.
class TransactionHistorySection extends StatefulWidget {
  const TransactionHistorySection({super.key, required this.itemId});

  final String itemId;

  @override
  State<TransactionHistorySection> createState() => _TransactionHistorySectionState();
}

class _TransactionHistorySectionState extends State<TransactionHistorySection> {
  late Stream<List<HistoryEntry>> _historyStream;

  @override
  void initState() {
    super.initState();
    _historyStream =
        context.read<HistoryService>().watchItemHistory(widget.itemId);
  }

  void _retry() {
    setState(() {
      _historyStream =
          context.read<HistoryService>().watchItemHistory(widget.itemId);
    });
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<HistoryEntry>>(
      stream: _historyStream,
      builder: (context, snapshot) {
            if (snapshot.hasError) {
              return EmptyState(
                icon: Icons.wifi_off_rounded,
                title: 'Could not load history',
                message: '${snapshot.error}',
                compact: true,
                action: OutlinedButton.icon(
                  onPressed: _retry,
                  icon: const Icon(Icons.refresh_rounded),
                  label: const Text('Retry'),
                ),
              );
            }
            if (!snapshot.hasData) {
              return const SkeletonList(itemCount: 3, itemHeight: 64);
            }
            final entries = snapshot.data ?? [];
            if (entries.isEmpty) {
              return const EmptyState(
                icon: Icons.history,
                title: 'No history yet',
                message: 'Check-outs, returns and edits will appear here',
                compact: true,
              );
            }
            return Column(
              children: entries.map((entry) {
                final actionLower = entry.action.toLowerCase();
                final isCheckIn = actionLower == 'check_in';
                final isCheckOut = actionLower == 'check_out';
                final isFinanceEdit = actionLower == 'finance_edit';
                IconData icon;
                Color iconColor;
                if (isFinanceEdit) {
                  icon = Icons.account_balance;
                  iconColor = AppTheme.primary;
                } else if (isCheckIn) {
                  icon = Icons.check_circle;
                  iconColor = AppTheme.primary;
                } else if (isCheckOut) {
                  icon = Icons.exit_to_app;
                  iconColor = AppTheme.lightTextSecondary;
                } else if (actionLower == 'create') {
                  icon = Icons.add_circle_outline;
                  iconColor = AppTheme.primary;
                } else if (actionLower == 'delete') {
                  icon = Icons.delete_outline;
                  iconColor = AppTheme.lightTextSecondary;
                } else if (actionLower == 'update' ||
                    actionLower == 'upsert' ||
                    actionLower == 'status_update') {
                  icon = Icons.edit_note_outlined;
                  iconColor = AppTheme.lightTextSecondary;
                } else {
                  icon = Icons.history;
                  iconColor = AppTheme.lightTextSecondary;
                }

                final subtitle =
                    entry.displaySubtitle ?? entry.notes ?? '';

                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  clipBehavior: Clip.antiAlias,
                  decoration: BoxDecoration(
                    color: AppTheme.lightBg,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: ExpansionTile(
                    shape: const Border(),
                    collapsedShape: const Border(),
                    leading: Icon(icon, color: iconColor),
                    title: Text(entry.displayTitle),
                    subtitle: Text(subtitle.isEmpty ? '—' : subtitle),
                    trailing: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        if (entry.signatureUrl != null)
                          Icon(Icons.draw, size: 16, color: Theme.of(context).colorScheme.primary),
                        Text(
                          DateFormatter.formatDate(entry.timestamp),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        Text(
                          DateFormatter.formatTime(entry.timestamp),
                          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                                fontSize: 10,
                                color: Theme.of(context).colorScheme.onSurface.withValues(alpha: 0.7),
                              ),
                        ),
                      ],
                    ),
                    children: [
                      if (entry.signatureUrl != null) ...[
                        Padding(
                          padding: const EdgeInsets.all(16.0),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                entry.staffName == null
                                    ? 'Signature'
                                    : 'Signed by ${entry.staffName}',
                                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                                      fontWeight: FontWeight.bold,
                                    ),
                              ),
                              const SizedBox(height: 8),
                              GestureDetector(
                                onTap: () {
                                  // Show signature in full screen
                                  showDialog(
                                    context: context,
                                    builder: (context) => Dialog(
                                      child: Column(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          AppBar(
                                            title: const Text('Signature'),
                                            actions: [
                                              IconButton(
                                                icon: const Icon(Icons.close),
                                                onPressed: () => Navigator.pop(context),
                                              ),
                                            ],
                                          ),
                                          Expanded(
                                            child: InteractiveViewer(
                                              child: Image.network(
                                                entry.signatureUrl!,
                                                fit: BoxFit.contain,
                                                errorBuilder: (context, error, stackTrace) {
                                                  return const Center(
                                                    child: Icon(Icons.error, size: 48),
                                                  );
                                                },
                                              ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  );
                                },
                                child: Container(
                                  width: double.infinity,
                                  height: 150,
                                  decoration: BoxDecoration(
                                    border: Border.all(color: Theme.of(context).colorScheme.outline),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: ClipRRect(
                                    borderRadius: BorderRadius.circular(8),
                                    child: Image.network(
                                      entry.signatureUrl!,
                                      fit: BoxFit.contain,
                                      loadingBuilder: (context, child, loadingProgress) {
                                        if (loadingProgress == null) return child;
                                        return Center(
                                          child: CircularProgressIndicator(
                                            value: loadingProgress.expectedTotalBytes != null
                                                ? loadingProgress.cumulativeBytesLoaded /
                                                    loadingProgress.expectedTotalBytes!
                                                : null,
                                          ),
                                        );
                                      },
                                      errorBuilder: (context, error, stackTrace) {
                                        return const Center(
                                          child: Icon(Icons.error, size: 48),
                                        );
                                      },
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                );
              }).toList(),
            );
      },
    );
  }
}

