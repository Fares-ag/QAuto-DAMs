import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'porcelain.dart';
import 'porcelain_item_row.dart';

/// Shared layout pieces for the admin management screens in the Porcelain
/// look: a centred column (these screens are mostly used on a desktop
/// monitor), a large page header, white list cards with hairline rows, and a
/// rounded dialog. Black, white and greys only.

/// Width the admin content is centred in, so rows do not stretch across a
/// wide monitor.
const double adminMaxContentWidth = 960;

/// Formats "1 user" / "24 users".
String adminCountLabel(int count, String singular, [String? plural]) {
  final noun = count == 1 ? singular : (plural ?? '${singular}s');
  return '${porcelainCount(count)} $noun';
}

/// Page frame: no Material app bar, a round white back button (when there is
/// somewhere to go back to), a large bold title with a grey line above it,
/// and the page's actions on the right. [body] fills the rest and scrolls
/// itself.
class AdminPage extends StatelessWidget {
  const AdminPage({
    super.key,
    required this.title,
    required this.body,
    this.eyebrow,
    this.actions = const [],
    this.maxWidth = adminMaxContentWidth,
  });

  final String title;

  /// Small grey line above the title ("24 users").
  final String? eyebrow;
  final List<Widget> actions;
  final Widget body;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final canPop = Navigator.of(context).canPop();
    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: maxWidth),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 14),
                  child: PorcelainPageHeader(
                    title: title,
                    eyebrow: eyebrow,
                    leading: canPop
                        ? PorcelainIconButton(
                            icon: Icons.arrow_back_rounded,
                            tooltip: 'Back',
                            onPressed: () => Navigator.of(context).maybePop(),
                          )
                        : null,
                    actions: actions,
                  ),
                ),
                Expanded(child: body),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Padding for the scrolling part of an [AdminPage].
EdgeInsets adminListPadding(BuildContext context) => EdgeInsets.fromLTRB(
    20, 6, 20, 40 + MediaQuery.paddingOf(context).bottom);

/// One white card holding rows separated by hairlines.
class AdminListCard extends StatelessWidget {
  const AdminListCard({super.key, required this.children});

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0)
              const Divider(
                height: 1,
                thickness: 1,
                indent: 16,
                endIndent: 16,
                color: AppTheme.lightBorder,
              ),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// A row inside an [AdminListCard]: avatar or icon tile, bold name, grey
/// lines beneath, then a status pill and quiet controls on the right. On a
/// narrow screen the status pill drops under the text so nothing overflows.
class AdminRow extends StatelessWidget {
  const AdminRow({
    super.key,
    required this.leading,
    required this.title,
    this.lines = const [],
    this.status,
    this.trailing = const [],
    this.onTap,
  });

  final Widget leading;
  final String title;

  /// Grey lines under the title; empty strings are skipped.
  final List<String> lines;
  final Widget? status;
  final List<Widget> trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final shown = lines.where((l) => l.trim().isNotEmpty).toList();
    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 520;
        return InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(
              children: [
                leading,
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        title.trim().isEmpty ? 'Unnamed' : title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          letterSpacing: -0.2,
                          color: AppTheme.primary,
                        ),
                      ),
                      for (final line in shown)
                        Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            line,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: AppTheme.lightTextSecondary,
                            ),
                          ),
                        ),
                      if (narrow && status != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: status!,
                        ),
                    ],
                  ),
                ),
                if (!narrow && status != null) ...[
                  const SizedBox(width: 12),
                  status!,
                ],
                if (trailing.isNotEmpty) const SizedBox(width: 8),
                ...trailing,
              ],
            ),
          ),
        );
      },
    );
  }
}

/// 40px pale rounded tile holding an icon, for rows about things (people get
/// a [PorcelainAvatar]).
class AdminIconTile extends StatelessWidget {
  const AdminIconTile(this.icon, {super.key});

  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 40,
      height: 40,
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Icon(icon, size: 20, color: AppTheme.primary),
    );
  }
}

/// Status pill: the active state is a soft grey pill with black text, the
/// inactive state a quiet grey outline.
class AdminStatusPill extends StatelessWidget {
  const AdminStatusPill({
    super.key,
    required this.active,
    this.activeLabel = 'Active',
    this.inactiveLabel = 'Inactive',
  });

  final bool active;
  final String activeLabel;
  final String inactiveLabel;

  @override
  Widget build(BuildContext context) {
    if (active) return PorcelainPill(activeLabel);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 4.5),
      decoration: BoxDecoration(
        border: Border.all(color: AppTheme.lightBorderStrong, width: 1.5),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        inactiveLabel,
        maxLines: 1,
        style: const TextStyle(
          fontSize: 12,
          height: 1.1,
          fontWeight: FontWeight.w800,
          color: AppTheme.lightTextSecondary,
        ),
      ),
    );
  }
}

/// Quiet grey icon button for row actions (edit, delete, ...).
class AdminRowButton extends StatelessWidget {
  const AdminRowButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      icon: Icon(icon, size: 20),
      tooltip: tooltip,
      color: AppTheme.lightTextSecondary,
      onPressed: onPressed,
      constraints: const BoxConstraints.tightFor(width: 44, height: 44),
      padding: EdgeInsets.zero,
    );
  }
}

/// Small bold heading above a card, with an optional grey explanation.
class AdminSectionTitle extends StatelessWidget {
  const AdminSectionTitle(this.title, {super.key, this.hint});

  final String title;
  final String? hint;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 0, 4, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.3,
              color: AppTheme.primary,
            ),
          ),
          if (hint != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                hint!,
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.lightTextSecondary,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Centred quiet message for empty and error states, with an optional action.
class AdminMessage extends StatelessWidget {
  const AdminMessage({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.action,
  });

  final IconData icon;
  final String title;
  final String? message;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 56,
              height: 56,
              decoration: const BoxDecoration(
                color: AppTheme.lightSurface,
                shape: BoxShape.circle,
                boxShadow: AppTheme.shadowSm,
              ),
              child: Icon(icon, size: 24, color: AppTheme.primary),
            ),
            const SizedBox(height: 16),
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.3,
                color: AppTheme.primary,
              ),
            ),
            if (message != null && message!.isNotEmpty) ...[
              const SizedBox(height: 6),
              ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Text(
                  message!,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 14,
                    height: 1.45,
                    fontWeight: FontWeight.w500,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              ),
            ],
            if (action != null) ...[
              const SizedBox(height: 16),
              action!,
            ],
          ],
        ),
      ),
    );
  }
}

/// A form field with its label written clearly above it.
class AdminField extends StatelessWidget {
  const AdminField({super.key, required this.label, required this.child});

  final String label;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 4, bottom: 6),
          child: Text(
            label,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: AppTheme.primary,
            ),
          ),
        ),
        child,
      ],
    );
  }
}

/// Soft grey, borderless field decoration. With [pill] the corners are fully
/// rounded, which is how dropdowns are drawn.
InputDecoration adminFieldDecoration({
  String? hintText,
  String? helperText,
  Widget? prefixIcon,
  bool pill = false,
}) {
  final radius = BorderRadius.circular(pill ? 999 : 18);
  OutlineInputBorder border(BorderSide side) =>
      OutlineInputBorder(borderRadius: radius, borderSide: side);
  return InputDecoration(
    hintText: hintText,
    helperText: helperText,
    helperMaxLines: 3,
    prefixIcon: prefixIcon,
    filled: true,
    fillColor: AppTheme.lightSurfaceVariant,
    isDense: true,
    contentPadding: EdgeInsets.symmetric(
        horizontal: pill ? 20 : 16, vertical: pill ? 14 : 15),
    border: border(BorderSide.none),
    enabledBorder: border(BorderSide.none),
    disabledBorder: border(BorderSide.none),
    focusedBorder:
        border(const BorderSide(color: AppTheme.primary, width: 1.5)),
    errorBorder: border(const BorderSide(color: AppTheme.error, width: 1)),
    focusedErrorBorder:
        border(const BorderSide(color: AppTheme.error, width: 1.5)),
  );
}

/// A switch with its label on one row, for use inside forms.
class AdminSwitchRow extends StatelessWidget {
  const AdminSwitchRow({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
  });

  final String label;
  final String? hint;
  final bool value;
  final ValueChanged<bool>? onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 6, 8, 6),
      decoration: BoxDecoration(
        color: AppTheme.lightSurfaceVariant,
        borderRadius: BorderRadius.circular(18),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  label,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: AppTheme.primary,
                  ),
                ),
                if (hint != null)
                  Text(
                    hint!,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
              ],
            ),
          ),
          Switch(value: value, onChanged: onChanged),
        ],
      ),
    );
  }
}

/// Black pill button for a dialog's (or a page's) one primary action.
class AdminPrimaryButton extends StatelessWidget {
  const AdminPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.busy = false,
    this.destructive = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;

  /// Shows a small spinner in place of the icon and disables the button.
  final bool busy;

  /// Uses the theme's error colour, for confirming something irreversible.
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final style = FilledButton.styleFrom(
      backgroundColor: destructive ? AppTheme.error : AppTheme.primary,
      foregroundColor: Colors.white,
      minimumSize: const Size(64, 48),
      padding: const EdgeInsets.symmetric(horizontal: 22),
      shape: const StadiumBorder(),
    );
    final text = Text(label, maxLines: 1, overflow: TextOverflow.ellipsis);
    final onTap = busy ? null : onPressed;
    if (busy) {
      return FilledButton.icon(
        onPressed: onTap,
        style: style,
        icon: const SizedBox(
          width: 16,
          height: 16,
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
        label: text,
      );
    }
    if (icon == null) {
      return FilledButton(onPressed: onTap, style: style, child: text);
    }
    return FilledButton.icon(
      onPressed: onTap,
      style: style,
      icon: Icon(icon, size: 18),
      label: text,
    );
  }
}

/// The page's "add" action: a black pill with a label on a wide screen, a
/// round black button on a phone so the page title keeps its room.
class AdminAddButton extends StatelessWidget {
  const AdminAddButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon = Icons.add_rounded,
    this.busy = false,
  });

  final String label;
  final VoidCallback? onPressed;
  final IconData icon;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.sizeOf(context).width >= 600) {
      return AdminPrimaryButton(
        label: label,
        icon: icon,
        busy: busy,
        onPressed: onPressed,
      );
    }
    if (busy) {
      return const SizedBox(
        width: 48,
        height: 48,
        child: Center(
          child: SizedBox(
            width: 20,
            height: 20,
            child: CircularProgressIndicator(strokeWidth: 2),
          ),
        ),
      );
    }
    return PorcelainInkButton(icon: icon, tooltip: label, onPressed: onPressed);
  }
}

/// Shows a centred, rounded (radius 28) dialog with a bold title.
///
/// [builder] and [actions] receive the dialog's own context; use that context
/// to close it (`Navigator.pop(dialogContext, result)`).
Future<T?> showAdminDialog<T>({
  required BuildContext context,
  required String title,
  String? message,
  WidgetBuilder? builder,
  required List<Widget> Function(BuildContext dialogContext) actions,
  double maxWidth = 460,
}) {
  return showDialog<T>(
    context: context,
    builder: (dialogContext) => Dialog(
      backgroundColor: AppTheme.lightSurface,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 24, 24, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontSize: 22,
                  height: 1.2,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.6,
                  color: AppTheme.primary,
                ),
              ),
              if (message != null) ...[
                const SizedBox(height: 8),
                Text(
                  message,
                  style: const TextStyle(
                    fontSize: 14,
                    height: 1.5,
                    fontWeight: FontWeight.w500,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              ],
              if (builder != null) ...[
                const SizedBox(height: 18),
                builder(dialogContext),
              ],
              const SizedBox(height: 22),
              Wrap(
                alignment: WrapAlignment.end,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 8,
                runSpacing: 8,
                children: actions(dialogContext),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

/// Asks the user to confirm something; resolves to true only on confirm.
Future<bool> showAdminConfirm({
  required BuildContext context,
  required String title,
  required String message,
  required String confirmLabel,
  bool destructive = false,
}) async {
  final result = await showAdminDialog<bool>(
    context: context,
    title: title,
    message: message,
    actions: (dialogContext) => [
      TextButton(
        onPressed: () => Navigator.pop(dialogContext, false),
        child: const Text('Cancel'),
      ),
      AdminPrimaryButton(
        label: confirmLabel,
        destructive: destructive,
        onPressed: () => Navigator.pop(dialogContext, true),
      ),
    ],
  );
  return result == true;
}
