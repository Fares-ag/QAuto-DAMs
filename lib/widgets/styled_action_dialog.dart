import 'package:flutter/material.dart';

/// Shared chrome for the item-detail "edit X" popups (Edit SAP Finance Code,
/// Edit Shelf Life, Report Issue, etc.) — slides up from the bottom of the
/// screen as a rounded-top sheet, with a title and two equal-width action
/// buttons side by side at the bottom. Purely presentational: [content] and
/// [actions] are passed through untouched, so callers keep their own
/// controllers/validation/save logic exactly as before.
class StyledActionDialog extends StatelessWidget {
  const StyledActionDialog._({
    required this.title,
    required this.content,
    required this.actions,
  });

  final String title;
  final Widget content;
  final List<Widget> actions;

  /// Shows this dialog as a bottom sheet that slides up from the bottom of
  /// the screen (Flutter's built-in modal-bottom-sheet transition), instead
  /// of a centered popup.
  static Future<T?> show<T>({
    required BuildContext context,
    required String title,
    required Widget content,
    required List<Widget> actions,
  }) {
    return showModalBottomSheet<T>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (context) => StyledActionDialog._(
        title: title,
        content: content,
        actions: actions,
      ),
    );
  }

  /// Lays out [actions] as equal-width buttons side by side. Exposed so
  /// dialogs that need a `StatefulBuilder` around their own content (to
  /// rebuild a date picker's live value, for example) can rebuild their
  /// actions in that same scope and still get the same button row —
  /// pass `actions: const []` to [show] when doing this.
  static Widget actionsRow(List<Widget> actions) {
    return Row(
      children: [
        for (var i = 0; i < actions.length; i++) ...[
          if (i > 0) const SizedBox(width: 12),
          Expanded(child: actions[i]),
        ],
      ],
    );
  }

  /// Outlined, white-filled input box matching this dialog's Figma design
  /// (light gray border, no gray fill) — used by every text field/dropdown
  /// inside these dialogs instead of the app-wide filled input style.
  static InputDecoration fieldDecoration({
    required String labelText,
    String? hintText,
    String? helperText,
    Widget? prefixIcon,
    Widget? suffixIcon,
  }) {
    const border = OutlineInputBorder(
      borderRadius: BorderRadius.all(Radius.circular(8)),
      borderSide: BorderSide(color: Color(0xFFD9D9D9)),
    );
    return InputDecoration(
      labelText: labelText,
      hintText: hintText,
      helperText: helperText,
      prefixIcon: prefixIcon,
      suffixIcon: suffixIcon,
      filled: true,
      fillColor: Colors.white,
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(
        borderSide: const BorderSide(color: Colors.black, width: 1.5),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // The sheet itself extends flush to the true bottom of the screen (no
    // SafeArea gap beneath it) — the home-indicator inset is folded into the
    // bottom padding instead, so there's no cut showing the barrier behind it.
    final bottomSafeArea = MediaQuery.of(context).padding.bottom;
    return Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: const BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
          border: Border(
            top: BorderSide(color: Color(0xFFE5E5E5)),
            left: BorderSide(color: Color(0xFFE5E5E5)),
            right: BorderSide(color: Color(0xFFE5E5E5)),
          ),
        ),
        padding: EdgeInsets.fromLTRB(24, 12, 24, 24 + bottomSafeArea),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  margin: const EdgeInsets.only(bottom: 16),
                  decoration: BoxDecoration(
                    color: Theme.of(context).colorScheme.outlineVariant,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              Text(
                title,
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 16),
              content,
              if (actions.isNotEmpty) ...[
                const SizedBox(height: 24),
                actionsRow(actions),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
