import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:signature/signature.dart';

import '../models/firestore_models.dart' show formatShortDate;
import '../theme/app_theme.dart';
import 'handover_widgets.dart';
import 'porcelain.dart';

/// Full-screen signing surface: one large white card to sign on, the
/// signer's name and today's date under the line, "Clear" and "Done".
///
/// [onSignatureSaved] receives the PNG bytes. The pad then closes itself,
/// unless the callback already closed it.
class SignaturePad extends StatefulWidget {
  const SignaturePad({
    super.key,
    required this.onSignatureSaved,
    this.title = 'Sign Here',
    this.signerName,
  });

  final ValueChanged<Uint8List> onSignatureSaved;
  final String title;

  /// Printed under the signature line, with the date.
  final String? signerName;

  @override
  State<SignaturePad> createState() => _SignaturePadState();
}

class _SignaturePadState extends State<SignaturePad> {
  final SignatureController _controller = SignatureController(
    penStrokeWidth: 2.4,
    penColor: Colors.black,
    exportBackgroundColor: Colors.white,
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _saveSignature() async {
    if (_controller.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please provide a signature')),
      );
      return;
    }

    final signature = await _controller.toPngBytes();
    if (signature != null) {
      widget.onSignatureSaved(signature);
      // Some callers pop this route from the callback; only close it here if
      // it is still the one on top, so the screen underneath is never popped.
      if (mounted && (ModalRoute.of(context)?.isCurrent ?? false)) {
        Navigator.of(context).pop();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final name = widget.signerName?.trim() ?? '';
    final today = formatShortDate(DateTime.now());

    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 0),
              child: Row(
                children: [
                  PorcelainIconButton(
                    icon: Icons.close_rounded,
                    tooltip: 'Close',
                    onPressed: () => Navigator.of(context).maybePop(),
                  ),
                  Expanded(
                    child: Text(
                      widget.title,
                      textAlign: TextAlign.center,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium
                          ?.copyWith(fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 44),
                ],
              ),
            ),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(18, 18, 18, 14),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    // Signatures are black ink on white.
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(28),
                    boxShadow: AppTheme.shadowSm,
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(28),
                    child: Stack(
                      children: [
                        Positioned.fill(
                          child: Signature(
                            controller: _controller,
                            backgroundColor: Colors.white,
                            height: double.infinity,
                            width: double.infinity,
                          ),
                        ),
                        const Positioned(
                          top: 20,
                          left: 20,
                          child: IgnorePointer(
                            child: HandoverLabel('Sign here'),
                          ),
                        ),
                        Positioned(
                          top: 8,
                          right: 10,
                          child: TextButton(
                            onPressed: _controller.clear,
                            style: TextButton.styleFrom(
                              backgroundColor: AppTheme.lightSurfaceVariant,
                              foregroundColor: AppTheme.primary,
                              padding:
                                  const EdgeInsets.symmetric(horizontal: 16),
                              textStyle: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            child: const Text('Clear'),
                          ),
                        ),
                        Positioned(
                          left: 20,
                          right: 20,
                          bottom: 52,
                          child: IgnorePointer(
                            child: Container(
                              height: 2,
                              decoration: BoxDecoration(
                                color: const Color(0xFFD4D4D8),
                                borderRadius: BorderRadius.circular(1),
                              ),
                            ),
                          ),
                        ),
                        Positioned(
                          left: 20,
                          right: 20,
                          bottom: 22,
                          child: IgnorePointer(
                            child: Text(
                              name.isEmpty ? today : '$name · $today',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall?.copyWith(
                                fontWeight: FontWeight.w700,
                                color: AppTheme.lightTextSecondary,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(22, 0, 22, 16),
              child: DecoratedBox(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(29),
                  boxShadow: AppTheme.shadowInk,
                ),
                child: FilledButton.icon(
                  onPressed: _saveSignature,
                  style: handoverSubmitStyle(),
                  icon: const Icon(Icons.check_rounded),
                  label: const Text('Done'),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
