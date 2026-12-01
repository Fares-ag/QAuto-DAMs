import 'package:flutter/material.dart';

import '../models/firestore_models.dart' show formatShortDate;
import '../theme/app_theme.dart';
import 'handover_widgets.dart';
import 'porcelain.dart';

/// Shared pieces for Porcelain forms and tool screens: a page with a round
/// back button, a large title, content held to a readable width, and one
/// black pill action pinned to the bottom.

/// Widest a form or list should grow on a large (web) window.
const double porcelainFormMaxWidth = 560;

/// Centres [child] and stops it stretching edge to edge on wide windows.
class PorcelainFormWidth extends StatelessWidget {
  const PorcelainFormWidth({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.topCenter,
      // Shrink-wrap the height so this can also wrap a bottom bar without
      // taking the whole screen.
      heightFactor: 1,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: porcelainFormMaxWidth),
        child: child,
      ),
    );
  }
}

/// Header row for a pushed page: round white back button on the left and
/// optional round actions on the right.
class PorcelainTopBar extends StatelessWidget {
  const PorcelainTopBar({
    super.key,
    this.actions = const [],
    this.enabled = true,
    this.onBack,
  });

  final List<Widget> actions;

  /// Turns the back button off while a save is running.
  final bool enabled;

  /// Defaults to popping the current route.
  final VoidCallback? onBack;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(22, 12, 22, 0),
      child: Row(
        children: [
          PorcelainIconButton(
            icon: Icons.arrow_back_ios_new_rounded,
            tooltip: 'Back',
            onPressed: enabled
                ? (onBack ?? () => Navigator.of(context).maybePop())
                : null,
          ),
          const Spacer(),
          for (final (index, action) in actions.indexed) ...[
            if (index > 0) const SizedBox(width: 8),
            action,
          ],
        ],
      ),
    );
  }
}

/// Large page title with an optional grey line above it.
class PorcelainPageTitle extends StatelessWidget {
  const PorcelainPageTitle({super.key, required this.title, this.eyebrow});

  final String title;
  final String? eyebrow;

  @override
  Widget build(BuildContext context) {
    final eyebrow = this.eyebrow;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (eyebrow != null && eyebrow.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: Text(
              eyebrow,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: AppTheme.lightTextSecondary,
              ),
            ),
          ),
        Text(
          title,
          style: const TextStyle(
            fontSize: 32,
            height: 1.1,
            fontWeight: FontWeight.w800,
            letterSpacing: -1.1,
            color: AppTheme.primary,
          ),
        ),
      ],
    );
  }
}

/// A pushed page in the Porcelain look.
///
/// [children] scroll under the title; they are all built up front (not
/// lazily), so every form field takes part in validation wherever the user
/// has scrolled to. [bottomBar] is pinned below the scroll area.
class PorcelainPage extends StatelessWidget {
  const PorcelainPage({
    super.key,
    required this.title,
    required this.children,
    this.eyebrow,
    this.actions = const [],
    this.bottomBar,
    this.backEnabled = true,
    this.pinned = const [],
  });

  final String title;
  final String? eyebrow;
  final List<Widget> actions;
  final List<Widget> children;

  /// Widgets kept above the scroll area, under the title (search, filters).
  final List<Widget> pinned;
  final Widget? bottomBar;
  final bool backEnabled;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            PorcelainFormWidth(
              child: PorcelainTopBar(actions: actions, enabled: backEnabled),
            ),
            if (pinned.isNotEmpty)
              PorcelainFormWidth(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(22, 18, 22, 0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      PorcelainPageTitle(title: title, eyebrow: eyebrow),
                      const SizedBox(height: 18),
                      ...pinned,
                    ],
                  ),
                ),
              ),
            Expanded(
              child: SingleChildScrollView(
                padding: EdgeInsets.fromLTRB(
                  22,
                  18,
                  22,
                  24 +
                      (bottomBar == null
                          ? MediaQuery.paddingOf(context).bottom
                          : 0),
                ),
                child: PorcelainFormWidth(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (pinned.isEmpty) ...[
                        PorcelainPageTitle(title: title, eyebrow: eyebrow),
                        const SizedBox(height: 22),
                      ],
                      ...children,
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar:
          bottomBar == null ? null : PorcelainFormWidth(child: bottomBar!),
    );
  }
}

/// The one black pill button pinned to the bottom of a form or tool screen.
class PorcelainSubmitBar extends StatelessWidget {
  const PorcelainSubmitBar({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.busyLabel = 'Saving…',
    this.icon,
  });

  final String label;

  /// Null disables the button.
  final VoidCallback? onPressed;
  final bool busy;
  final String busyLabel;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null && !busy;
    final icon = this.icon;
    return HandoverSubmitBar(
      active: enabled,
      child: FilledButton(
        onPressed: enabled ? onPressed : null,
        style: handoverSubmitStyle(),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (busy) ...[
              const HandoverButtonSpinner(),
              const SizedBox(width: 10),
            ] else if (icon != null) ...[
              Icon(icon, size: 20),
              const SizedBox(width: 10),
            ],
            Flexible(
              child: Text(
                busy ? busyLabel : label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A white card holding one topic of a form, with a bold title.
class PorcelainFormCard extends StatelessWidget {
  const PorcelainFormCard({
    super.key,
    required this.title,
    required this.children,
    this.subtitle,
  });

  final String title;
  final String? subtitle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final subtitle = this.subtitle;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: PorcelainCard(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              title,
              style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.3,
                color: AppTheme.primary,
              ),
            ),
            if (subtitle != null && subtitle.isNotEmpty) ...[
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                  color: AppTheme.lightTextSecondary,
                ),
              ),
            ],
            const SizedBox(height: 16),
            ...children,
          ],
        ),
      ),
    );
  }
}

/// A date shown as a form field: label above, the date (or "Not set") in a
/// soft grey box with a calendar icon. Tapping opens the picker.
class PorcelainDateField extends StatelessWidget {
  const PorcelainDateField({
    super.key,
    required this.label,
    required this.value,
    required this.onTap,
    this.onClear,
    this.emptyText = 'Not set',
  });

  final String label;
  final DateTime? value;
  final VoidCallback? onTap;

  /// When set, a small clear button appears while a date is chosen.
  final VoidCallback? onClear;
  final String emptyText;

  @override
  Widget build(BuildContext context) {
    final value = this.value;
    final onClear = this.onClear;
    return Material(
      color: AppTheme.lightSurfaceVariant,
      borderRadius: BorderRadius.circular(18),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 58),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 9, 12, 9),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(
                    button: true,
                    label: '$label, '
                        '${value == null ? emptyText : formatShortDate(value)}',
                    excludeSemantics: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: AppTheme.lightTextSecondary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          value == null ? emptyText : formatShortDate(value),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w600,
                            color: value == null
                                ? AppTheme.lightTextSecondary
                                : AppTheme.primary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                if (value != null && onClear != null)
                  IconButton(
                    icon: const Icon(Icons.close_rounded, size: 18),
                    color: AppTheme.lightTextSecondary,
                    tooltip: 'Clear $label',
                    onPressed: onClear,
                  ),
                const Icon(Icons.calendar_today_outlined,
                    size: 18, color: AppTheme.primary),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A yes/no setting as a row with a switch.
class PorcelainSwitchRow extends StatelessWidget {
  const PorcelainSwitchRow({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
  });

  final String label;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    return MergeSemantics(
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onChanged == null ? null : () => onChanged!(!value),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 48),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  label,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.primary,
                  ),
                ),
              ),
              Switch(value: value, onChanged: onChanged),
            ],
          ),
        ),
      ),
    );
  }
}

/// Rounded-square grey tile holding an ink icon (40px by default).
class PorcelainIconTile extends StatelessWidget {
  const PorcelainIconTile({super.key, required this.icon, this.size = 40});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Icon(icon, size: size * 0.5, color: AppTheme.primary),
    );
  }
}

/// Round check mark for selectable rows: solid black when selected.
class PorcelainCheckMark extends StatelessWidget {
  const PorcelainCheckMark({super.key, required this.selected, this.size = 26});

  final bool selected;
  final double size;

  @override
  Widget build(BuildContext context) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 150),
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: selected ? AppTheme.primary : Colors.transparent,
        shape: BoxShape.circle,
        border: Border.all(
          color: selected ? AppTheme.primary : AppTheme.lightBorderStrong,
          width: 1.5,
        ),
      ),
      child: selected
          ? Icon(Icons.check_rounded, size: size * 0.62, color: Colors.white)
          : null,
    );
  }
}

/// Shape and padding for Porcelain dialogs (radius 28).
const ShapeBorder porcelainDialogShape = RoundedRectangleBorder(
  borderRadius: BorderRadius.all(Radius.circular(28)),
);

/// Title style for Porcelain dialogs.
const TextStyle porcelainDialogTitleStyle = TextStyle(
  fontSize: 20,
  fontWeight: FontWeight.w800,
  letterSpacing: -0.5,
  color: AppTheme.primary,
);
