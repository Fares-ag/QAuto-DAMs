import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'porcelain.dart';

/// Shared pieces of the Porcelain hand-over flow (check-out, check-in and the
/// checked-out list): the header with step dots, the two-tone headline, pill
/// fields, choice pills and the pinned black action button.

/// Grey used for the quiet half of a two-tone headline. Only for large type.
const Color handoverMutedInk = Color(0xFF8A8A92);

/// Header row: round back button, optional step dots, "Cancel".
///
/// [steps] has one entry per part of the flow, true once that part is done.
/// Both buttons leave the flow; [enabled] turns them off while saving.
class HandoverHeader extends StatelessWidget {
  const HandoverHeader({
    super.key,
    this.steps,
    this.enabled = true,
    this.showCancel = true,
  });

  final List<bool>? steps;
  final bool enabled;
  final bool showCancel;

  @override
  Widget build(BuildContext context) {
    void close() => Navigator.of(context).maybePop();
    final steps = this.steps;
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 12, 12, 0),
      child: Row(
        children: [
          PorcelainIconButton(
            icon: Icons.arrow_back_ios_new_rounded,
            tooltip: 'Back',
            onPressed: enabled ? close : null,
          ),
          Expanded(
            child: steps == null
                ? const SizedBox.shrink()
                : Center(child: HandoverSteps(steps: steps)),
          ),
          if (showCancel)
            TextButton(
              onPressed: enabled ? close : null,
              style: TextButton.styleFrom(
                foregroundColor: AppTheme.lightTextSecondary,
                padding: const EdgeInsets.symmetric(horizontal: 10),
              ),
              child: const Text('Cancel'),
            )
          else
            const SizedBox(width: 50),
        ],
      ),
    );
  }
}

/// Short bars, one per step, filled black when that step is done.
class HandoverSteps extends StatelessWidget {
  const HandoverSteps({super.key, required this.steps});

  final List<bool> steps;

  @override
  Widget build(BuildContext context) {
    final done = steps.where((s) => s).length;
    return Semantics(
      label: '$done of ${steps.length} steps done',
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < steps.length; i++) ...[
            if (i > 0) const SizedBox(width: 6),
            AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              width: 30,
              height: 5,
              decoration: BoxDecoration(
                color:
                    steps[i] ? AppTheme.primary : AppTheme.lightBorderStrong,
                borderRadius: BorderRadius.circular(3),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Large two-tone headline: a quiet grey lead-in and the part that matters
/// in black ("Hand the phone to" + "Ahmed Ali").
class HandoverHeadline extends StatelessWidget {
  const HandoverHeadline({super.key, this.lead, required this.strong});

  final String? lead;
  final String strong;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.headlineLarge?.copyWith(
          fontSize: 34,
          height: 1.08,
          letterSpacing: -1.2,
          fontWeight: FontWeight.w800,
          color: AppTheme.primary,
        );
    final lead = this.lead;
    return Text.rich(
      TextSpan(
        children: [
          if (lead != null && lead.isNotEmpty)
            TextSpan(
              text: '$lead ',
              style: const TextStyle(color: handoverMutedInk),
            ),
          TextSpan(text: strong),
        ],
      ),
      style: style,
    );
  }
}

/// Small bold label above a group of controls.
class HandoverLabel extends StatelessWidget {
  const HandoverLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: Theme.of(context).textTheme.titleSmall?.copyWith(
            fontWeight: FontWeight.w800,
            color: AppTheme.primary,
          ),
    );
  }
}

/// Grey helper line under a headline or a control.
class HandoverHint extends StatelessWidget {
  const HandoverHint(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Text(
      text,
      style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: AppTheme.lightTextSecondary,
            height: 1.45,
          ),
    );
  }
}

/// Rounded-square icon tile used at the start of summary rows.
class HandoverIconTile extends StatelessWidget {
  const HandoverIconTile({super.key, required this.icon, this.size = 44});

  final IconData icon;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: AppTheme.secondaryContainer,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Icon(icon, size: 20, color: AppTheme.primary),
    );
  }
}

/// Single-line text field shaped as a pill. White with a soft shadow on the
/// page ground, or pale grey ([onCard]) when it sits inside a white card.
class PorcelainPillField extends StatelessWidget {
  const PorcelainPillField({
    super.key,
    required this.controller,
    required this.hintText,
    this.icon,
    this.onChanged,
    this.onSubmitted,
    this.enabled = true,
    this.autofocus = false,
    this.onCard = false,
    this.textCapitalization = TextCapitalization.none,
    this.textInputAction,
  });

  final TextEditingController controller;
  final String hintText;
  final IconData? icon;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final bool enabled;
  final bool autofocus;
  final bool onCard;
  final TextCapitalization textCapitalization;
  final TextInputAction? textInputAction;

  @override
  Widget build(BuildContext context) {
    final icon = this.icon;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: onCard ? AppTheme.lightSurfaceVariant : AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(27),
        boxShadow: onCard ? null : AppTheme.shadowSm,
      ),
      child: TextField(
        controller: controller,
        enabled: enabled,
        autofocus: autofocus,
        onChanged: onChanged,
        onSubmitted: onSubmitted,
        textCapitalization: textCapitalization,
        textInputAction: textInputAction,
        style: Theme.of(context)
            .textTheme
            .bodyLarge
            ?.copyWith(fontSize: 15, fontWeight: FontWeight.w600),
        decoration: InputDecoration(
          hintText: hintText,
          filled: false,
          isDense: true,
          border: InputBorder.none,
          enabledBorder: InputBorder.none,
          focusedBorder: InputBorder.none,
          disabledBorder: InputBorder.none,
          contentPadding: EdgeInsets.fromLTRB(icon == null ? 20 : 0, 17, 20, 17),
          prefixIcon: icon == null
              ? null
              : Padding(
                  padding: const EdgeInsets.only(left: 18, right: 10),
                  child: Icon(icon, size: 20),
                ),
          prefixIconConstraints:
              const BoxConstraints(minWidth: 0, minHeight: 0),
        ),
      ),
    );
  }
}

/// Multi-line notes field on a white card.
class PorcelainNotesField extends StatelessWidget {
  const PorcelainNotesField({
    super.key,
    required this.controller,
    required this.hintText,
    this.enabled = true,
  });

  final TextEditingController controller;
  final String hintText;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return DecoratedBox(
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(22),
        boxShadow: AppTheme.shadowSm,
      ),
      child: TextField(
        controller: controller,
        enabled: enabled,
        minLines: 2,
        maxLines: 4,
        textCapitalization: TextCapitalization.sentences,
        decoration: InputDecoration(
          hintText: hintText,
          filled: false,
          border: InputBorder.none,
          enabledBorder: InputBorder.none,
          focusedBorder: InputBorder.none,
          disabledBorder: InputBorder.none,
          contentPadding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
        ),
      ),
    );
  }
}

/// One option in a row of choices: white when idle, solid black when chosen.
class HandoverChoicePill extends StatelessWidget {
  const HandoverChoicePill({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
    this.icon,
  });

  final String label;
  final bool selected;
  final VoidCallback? onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final foreground = selected ? Colors.white : AppTheme.primary;
    final icon = this.icon;
    return Semantics(
      button: true,
      selected: selected,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: selected ? AppTheme.primary : AppTheme.lightSurface,
          borderRadius: BorderRadius.circular(22),
          boxShadow: selected
              ? null
              : const [
                  BoxShadow(
                    color: Color(0x0D0A0A0A),
                    blurRadius: 2,
                    offset: Offset(0, 1),
                  ),
                ],
        ),
        child: Material(
          type: MaterialType.transparency,
          borderRadius: BorderRadius.circular(22),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 44),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (icon != null) ...[
                      Icon(icon, size: 16, color: foreground),
                      const SizedBox(width: 6),
                    ],
                    Text(
                      label,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight:
                            selected ? FontWeight.w800 : FontWeight.w700,
                        color: foreground,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Style for the one black pill button pinned to the bottom of a flow.
ButtonStyle handoverSubmitStyle() {
  return FilledButton.styleFrom(
    minimumSize: const Size.fromHeight(58),
    shape: const StadiumBorder(),
    textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
  );
}

/// Bottom bar holding the primary action. The ink shadow shows only while
/// the button is [active], so a disabled button reads as flat.
class HandoverSubmitBar extends StatelessWidget {
  const HandoverSubmitBar({
    super.key,
    required this.active,
    required this.child,
  });

  final bool active;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 10, 22, 16),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(29),
            boxShadow: active ? AppTheme.shadowInk : null,
          ),
          child: child,
        ),
      ),
    );
  }
}

/// Small spinner sized for use as a button icon.
class HandoverButtonSpinner extends StatelessWidget {
  const HandoverButtonSpinner({super.key});

  @override
  Widget build(BuildContext context) {
    return const SizedBox(
      width: 18,
      height: 18,
      child: CircularProgressIndicator(strokeWidth: 2),
    );
  }
}
