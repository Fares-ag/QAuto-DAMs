import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../models/firestore_models.dart' show formatShortDate;
import '../theme/app_theme.dart';
import 'handover_widgets.dart';
import 'signature_pad.dart';

/// A form field for a handwritten signature, drawn as a white signing card.
///
/// Empty, the whole card is one button that opens the full-screen pad. Once
/// signed it shows the signature over a line with the signer's name and the
/// time, plus "Redo" and "Clear".
class SignatureCaptureField extends StatefulWidget {
  const SignatureCaptureField({
    super.key,
    required this.signature,
    required this.onChanged,
    required this.signerName,
    this.enabled = true,
  });

  final Uint8List? signature;
  final ValueChanged<Uint8List?> onChanged;

  /// Who is signing; shown on the card and on the pad.
  final String? signerName;
  final bool enabled;

  @override
  State<SignatureCaptureField> createState() => _SignatureCaptureFieldState();
}

class _SignatureCaptureFieldState extends State<SignatureCaptureField> {
  static const double _radius = 26;

  /// When the current signature was captured.
  DateTime? _signedAt;

  @override
  void initState() {
    super.initState();
    if (widget.signature != null) _signedAt = DateTime.now();
  }

  @override
  void didUpdateWidget(SignatureCaptureField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.signature == null) {
      _signedAt = null;
    } else if (!identical(widget.signature, oldWidget.signature) ||
        _signedAt == null) {
      _signedAt = DateTime.now();
    }
  }

  String get _name => widget.signerName?.trim() ?? '';

  Future<void> _capture() async {
    final name = _name;
    Uint8List? captured;
    await Navigator.of(context).push<void>(
      MaterialPageRoute(
        fullscreenDialog: true,
        builder: (_) => SignaturePad(
          title: name.isEmpty ? 'Sign here' : 'Signature: $name',
          signerName: name.isEmpty ? null : name,
          // The pad closes itself after saving.
          onSignatureSaved: (bytes) => captured = bytes,
        ),
      ),
    );
    if (captured != null) widget.onChanged(captured);
  }

  static String _two(int n) => n.toString().padLeft(2, '0');

  String _caption() {
    final name = _name;
    final at = _signedAt;
    if (at == null) return name.isEmpty ? 'Signature' : name;
    final stamp =
        '${formatShortDate(at)} · ${_two(at.hour)}:${_two(at.minute)}';
    return name.isEmpty ? stamp : '$name · $stamp';
  }

  Widget _line() {
    return Container(
      height: 2,
      decoration: BoxDecoration(
        color: const Color(0xFFD4D4D8),
        borderRadius: BorderRadius.circular(1),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final bytes = widget.signature;
    final captionStyle = theme.textTheme.bodySmall?.copyWith(
      fontWeight: FontWeight.w700,
      color: AppTheme.lightTextSecondary,
    );
    final card = BoxDecoration(
      // Signatures are black ink on white.
      color: Colors.white,
      borderRadius: BorderRadius.circular(_radius),
      boxShadow: AppTheme.shadowSm,
    );

    if (bytes == null) {
      final name = _name;
      final enabled = widget.enabled;
      return Opacity(
        opacity: enabled ? 1 : 0.5,
        child: DecoratedBox(
          decoration: card,
          child: Material(
            type: MaterialType.transparency,
            borderRadius: BorderRadius.circular(_radius),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: enabled ? _capture : null,
              child: Semantics(
                button: true,
                enabled: enabled,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const HandoverLabel('Sign here'),
                      const SizedBox(height: 22),
                      Center(
                        child: Container(
                          width: 52,
                          height: 52,
                          decoration: const BoxDecoration(
                            color: AppTheme.lightSurfaceVariant,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(Icons.draw_outlined,
                              size: 24, color: AppTheme.primary),
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(
                        name.isEmpty
                            ? 'Add signature'
                            : 'Get $name’s signature',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.titleSmall?.copyWith(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: AppTheme.primary,
                        ),
                      ),
                      const SizedBox(height: 22),
                      _line(),
                      const SizedBox(height: 10),
                      Text(
                        _caption(),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: captionStyle,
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

    return DecoratedBox(
      decoration: card,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 10, 18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Expanded(child: HandoverLabel('Signed')),
                TextButton(
                  onPressed:
                      widget.enabled ? () => widget.onChanged(null) : null,
                  style: TextButton.styleFrom(
                    foregroundColor: AppTheme.lightTextSecondary,
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    textStyle: const TextStyle(
                        fontSize: 13, fontWeight: FontWeight.w700),
                  ),
                  child: const Text('Clear'),
                ),
                TextButton(
                  onPressed: widget.enabled ? _capture : null,
                  style: TextButton.styleFrom(
                    backgroundColor: AppTheme.lightSurfaceVariant,
                    foregroundColor: AppTheme.primary,
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    textStyle: const TextStyle(
                        fontSize: 13, fontWeight: FontWeight.w800),
                  ),
                  child: const Text('Redo'),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(right: 10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(
                    height: 110,
                    child: Semantics(
                      image: true,
                      label: _name.isEmpty
                          ? 'Signature'
                          : 'Signature of $_name',
                      child: Image.memory(bytes, fit: BoxFit.contain),
                    ),
                  ),
                  const SizedBox(height: 6),
                  _line(),
                  const SizedBox(height: 10),
                  Text(
                    _caption(),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: captionStyle,
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
