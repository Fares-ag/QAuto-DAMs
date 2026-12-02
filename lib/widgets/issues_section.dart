import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/firestore_models.dart';
import '../theme/app_theme.dart';
import '../services/firebase_services.dart';
import '../utils/dispose_later.dart';
import '../services/permission_service.dart';
import '../utils/date_formatter.dart';
import 'empty_state.dart';
import 'porcelain.dart';
import 'styled_action_dialog.dart';

class IssuesSection extends StatefulWidget {
  const IssuesSection({super.key, required this.itemId});

  final String itemId;

  @override
  State<IssuesSection> createState() => IssuesSectionState();
}

/// Public so the item page can open the report form from its action bar
/// (see [reportIssue]).
class IssuesSectionState extends State<IssuesSection> {
  late Future<List<Issue>> _issuesFuture;

  /// Managers, finance and admins may resolve any issue; everyone else only
  /// the ones they reported (this mirrors the security rules).
  bool _canResolveAny = false;

  @override
  void initState() {
    super.initState();
    _issuesFuture = context.read<IssueService>().getItemIssues(widget.itemId);
    _loadResolvePermission();
  }

  Future<void> _loadResolvePermission() async {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null) return;
    try {
      final service = context.read<PermissionService>();
      final permissions = await service.getUserPermissions(uid);
      final canResolveAny = service.hasPermission(permissions, 'admin') ||
          service.hasPermission(permissions, 'manage_items') ||
          service.hasPermission(permissions, 'finance');
      if (mounted) setState(() => _canResolveAny = canResolveAny);
    } catch (e) {
      debugPrint('Could not load issue permissions: $e');
    }
  }

  /// Re-queries so a new or resolved issue shows up immediately.
  void _reloadIssues() {
    setState(() {
      _issuesFuture =
          context.read<IssueService>().getItemIssues(widget.itemId);
    });
  }

  /// Opens the "Report issue" form.
  Future<void> reportIssue() => _showAddIssueDialog();

  Future<void> _showAddIssueDialog() async {
    final titleController = TextEditingController();
    final descriptionController = TextEditingController();
    // Set when Report is pressed with no title, so the form says why
    // nothing happened.
    final titleError = ValueNotifier<String?>(null);

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Report Issue',
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ValueListenableBuilder<String?>(
            valueListenable: titleError,
            builder: (context, error, _) => TextField(
              controller: titleController,
              onChanged: (_) => titleError.value = null,
              decoration: StyledActionDialog.fieldDecoration(
                labelText: 'Title *',
              ).copyWith(errorText: error),
            ),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: descriptionController,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'Description',
            ),
            maxLines: 3,
          ),
        ],
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (titleController.text.trim().isNotEmpty) {
              Navigator.pop(context, true);
            } else {
              titleError.value = 'Give the issue a short title';
            }
          },
          child: const Text('Report'),
        ),
      ],
    );

    if (result == true && mounted) {
      try {
        final user = FirebaseAuth.instance.currentUser;
        final issueService = context.read<IssueService>();
        final issue = Issue(
          id: '',
          itemId: widget.itemId,
          title: titleController.text.trim(),
          status: 'open',
          description: descriptionController.text.trim().isEmpty
              ? null
              : descriptionController.text.trim(),
          priority: 'medium',
          reportedBy: user?.uid ?? user?.email ?? 'anonymous',
          createdAt: DateTime.now(),
        );
        await issueService.createIssue(issue);
        if (mounted) {
          _reloadIssues();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Issue reported')),
          );
        }
      } catch (e) {
        debugPrint('Reporting the issue failed: $e');
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Could not report the issue. Check your '
                  'connection and try again.'),
            ),
          );
        }
      }
    }
    disposeAfterClosing([titleController]);
    disposeAfterClosing([descriptionController]);
  }

  Future<void> _resolveIssue(String issueId) async {
    try {
      final issueService = context.read<IssueService>();
      await issueService.resolveIssue(issueId);
      if (mounted) {
        _reloadIssues();
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Issue resolved')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error resolving issue: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentUid = FirebaseAuth.instance.currentUser?.uid;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        FutureBuilder<List<Issue>>(
          future: _issuesFuture,
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              return const Center(child: CircularProgressIndicator());
            }
            final issues = snapshot.data ?? [];
            if (issues.isEmpty) {
              return const EmptyState(
                icon: Icons.check_circle_outline,
                title: 'No Issues',
                message: 'This item has no reported issues',
                compact: true,
              );
            }
            return Column(
              children: issues.map((issue) {
                final isOpen = issue.status == 'open';
                final theme = Theme.of(context);
                final canResolve = isOpen &&
                    (_canResolveAny ||
                        (currentUid != null &&
                            issue.reportedBy == currentUid));
                return RepaintBoundary(
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    padding: const EdgeInsets.fromLTRB(14, 12, 6, 12),
                    decoration: BoxDecoration(
                      color: AppTheme.lightBg,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Icon(
                            isOpen
                                ? Icons.error_outline_rounded
                                : Icons.check_circle_outline_rounded,
                            size: 20,
                            color: isOpen
                                ? AppTheme.primary
                                : AppTheme.lightTextTertiary,
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                issue.title,
                                style: theme.textTheme.titleSmall?.copyWith(
                                  color: isOpen
                                      ? null
                                      : AppTheme.lightTextSecondary,
                                ),
                              ),
                              if (issue.description != null &&
                                  issue.description!.isNotEmpty) ...[
                                const SizedBox(height: 2),
                                Text(
                                  issue.description!,
                                  style: theme.textTheme.bodySmall?.copyWith(
                                    color: AppTheme.lightTextSecondary,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ],
                              const SizedBox(height: 8),
                              Row(
                                children: [
                                  PorcelainPill(
                                    isOpen ? 'Open' : 'Resolved',
                                    tone: isOpen
                                        ? PorcelainPillTone.solid
                                        : PorcelainPillTone.soft,
                                  ),
                                  if (issue.createdAt != null) ...[
                                    const SizedBox(width: 8),
                                    Text(
                                      DateFormatter.formatRelative(
                                          issue.createdAt),
                                      style: theme.textTheme.bodySmall
                                          ?.copyWith(fontSize: 12),
                                    ),
                                  ],
                                ],
                              ),
                            ],
                          ),
                        ),
                        if (canResolve)
                          IconButton(
                            icon: const Icon(Icons.check_rounded,
                                color: AppTheme.primary),
                            tooltip: 'Resolve Issue',
                            onPressed: () => _resolveIssue(issue.id),
                          ),
                      ],
                    ),
                  ),
                );
              }).toList(),
            );
          },
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: _showAddIssueDialog,
          icon: const Icon(Icons.report_problem_outlined),
          label: const Text('Report Issue'),
        ),
      ],
    );
  }
}
