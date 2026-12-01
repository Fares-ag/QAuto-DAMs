import 'package:flutter/material.dart';

import '../../models/stocktake.dart';
import '../../services/stocktake_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/date_formatter.dart';
import '../../widgets/handover_widgets.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_sections.dart';

/// The outcome of a stocktake: what was found, what is missing and what
/// turned up that belongs somewhere else, with a CSV export.
class StocktakeReportScreen extends StatefulWidget {
  const StocktakeReportScreen({
    super.key,
    required this.report,
    this.countedBy,
    this.notice,
  });

  final StocktakeReport report;

  /// Name of the operator who ran the count, when known.
  final String? countedBy;

  /// Shown at the top, for example when the result has not synced yet.
  final String? notice;

  @override
  State<StocktakeReportScreen> createState() => _StocktakeReportScreenState();
}

class _StocktakeReportScreenState extends State<StocktakeReportScreen> {
  bool _exporting = false;

  Future<void> _export() async {
    if (_exporting) return;
    setState(() => _exporting = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await StocktakeCsv.export(widget.report);
    } catch (e) {
      messenger.showSnackBar(
        SnackBar(content: Text('Could not export the report: $e')),
      );
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final report = widget.report;
    final textTheme = Theme.of(context).textTheme;
    final finished = report.completedAt != null;
    final when = report.completedAt ?? report.startedAt;
    final quiet = textTheme.bodyMedium
        ?.copyWith(color: AppTheme.lightTextSecondary, height: 1.45);

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: ListView(
              padding: const EdgeInsets.fromLTRB(22, 12, 22, 24),
              children: [
                PorcelainBackHeader(
                  eyebrow: 'Stocktake report',
                  title: report.scope.name,
                ),
                const SizedBox(height: 8),
                Text(
                  [
                    report.scope.type.label,
                    if (when != null)
                      '${finished ? 'Completed' : 'Started'} '
                          '${DateFormatter.formatDateTime(when)}',
                    if (widget.countedBy != null &&
                        widget.countedBy!.isNotEmpty)
                      'by ${widget.countedBy}',
                  ].join(' · '),
                  style: quiet,
                ),
                if (widget.notice != null) ...[
                  const SizedBox(height: 18),
                  _Notice(text: widget.notice!),
                ],
                const SizedBox(height: 22),
                Row(
                  children: [
                    Expanded(
                      child: PorcelainStatCard(
                          value: report.found.length, label: 'Found'),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: PorcelainStatCard(
                          value: report.missing.length, label: 'Missing'),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: PorcelainStatCard(
                          value: report.unexpected.length,
                          label: 'Unexpected'),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  '${report.found.length} of ${report.expectedCount} expected '
                  'items were found.',
                  style: quiet,
                ),
                const SizedBox(height: 26),
                _Section(
                  title: 'Missing',
                  emptyText: 'Nothing is missing.',
                  icon: Icons.search_off_rounded,
                  tone: PorcelainTone.solid,
                  lines: report.missing,
                  initiallyExpanded: true,
                  subtitleFor: (line) => line.assetId,
                ),
                const SizedBox(height: 12),
                _Section(
                  title: 'Unexpected',
                  emptyText: 'Nothing unexpected was scanned.',
                  icon: Icons.swap_horiz_rounded,
                  tone: PorcelainTone.outline,
                  lines: report.unexpected,
                  initiallyExpanded: true,
                  subtitleFor: (line) => line.place == null
                      ? line.assetId
                      : '${line.assetId} · belongs to ${line.place}',
                ),
                const SizedBox(height: 12),
                _Section(
                  title: 'Found',
                  emptyText: 'No items were counted.',
                  icon: Icons.check_rounded,
                  tone: PorcelainTone.soft,
                  lines: report.found,
                  initiallyExpanded: false,
                  subtitleFor: (line) => line.assetId,
                ),
              ],
            ),
          ),
        ),
      ),
      bottomNavigationBar: Align(
        alignment: Alignment.bottomCenter,
        heightFactor: 1,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: HandoverSubmitBar(
            active: !_exporting,
            child: FilledButton.icon(
              onPressed: _exporting ? null : _export,
              style: handoverSubmitStyle(),
              icon: _exporting
                  ? const HandoverButtonSpinner()
                  : const Icon(Icons.file_download_outlined, size: 20),
              label: const Text('Export CSV'),
            ),
          ),
        ),
      ),
    );
  }
}

/// A quiet note at the top, for example that the result has not synced yet.
class _Notice extends StatelessWidget {
  const _Notice({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      radius: 22,
      padding: const EdgeInsets.fromLTRB(14, 12, 16, 12),
      child: Row(
        children: [
          const PorcelainToneIcon(
            icon: Icons.cloud_off_outlined,
            tone: PorcelainTone.outline,
            size: 36,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 13,
                height: 1.4,
                fontWeight: FontWeight.w600,
                color: AppTheme.primary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// One result list as a white card that opens and closes. The three lists
/// are told apart by the tone of their badge, not by colour.
class _Section extends StatefulWidget {
  const _Section({
    required this.title,
    required this.emptyText,
    required this.icon,
    required this.tone,
    required this.lines,
    required this.initiallyExpanded,
    required this.subtitleFor,
  });

  final String title;
  final String emptyText;
  final IconData icon;
  final PorcelainTone tone;
  final List<StocktakeLine> lines;
  final bool initiallyExpanded;
  final String Function(StocktakeLine line) subtitleFor;

  /// Long lists stay responsive on a phone; the export always has every row.
  static const int _maxShown = 200;

  @override
  State<_Section> createState() => _SectionState();
}

class _SectionState extends State<_Section> {
  late bool _open = widget.initiallyExpanded && widget.lines.isNotEmpty;

  @override
  Widget build(BuildContext context) {
    final lines = widget.lines;
    const detailStyle = TextStyle(
      fontSize: 13,
      height: 1.35,
      fontWeight: FontWeight.w600,
      color: AppTheme.lightTextSecondary,
    );

    return PorcelainCard(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: _open,
            child: InkWell(
              onTap: () => setState(() => _open = !_open),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 12, 14),
                child: Row(
                  children: [
                    PorcelainToneIcon(
                        icon: widget.icon, tone: widget.tone, size: 36),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        '${widget.title} (${lines.length})',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.3,
                          color: AppTheme.primary,
                        ),
                      ),
                    ),
                    Icon(
                      _open
                          ? Icons.keyboard_arrow_up_rounded
                          : Icons.keyboard_arrow_down_rounded,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (_open) ...[
            const Divider(height: 1, thickness: 1, color: AppTheme.lightBorder),
            if (lines.isEmpty)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(widget.emptyText, style: detailStyle),
              )
            else ...[
              for (final (index, line)
                  in lines.take(_Section._maxShown).indexed) ...[
                if (index > 0)
                  const Divider(
                    height: 1,
                    thickness: 1,
                    indent: 16,
                    endIndent: 16,
                    color: AppTheme.lightBorder,
                  ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 11, 16, 11),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        line.name.isEmpty ? line.assetId : line.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          letterSpacing: -0.2,
                          color: AppTheme.primary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(widget.subtitleFor(line), style: detailStyle),
                    ],
                  ),
                ),
              ],
              if (lines.length > _Section._maxShown)
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
                  child: Text(
                    'and ${lines.length - _Section._maxShown} more. '
                    'Export the CSV for the full list.',
                    style: detailStyle,
                  ),
                ),
            ],
          ],
        ],
      ),
    );
  }
}
