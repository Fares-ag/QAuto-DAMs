import 'package:flutter/material.dart';

import '../theme/app_theme.dart';
import 'handover_widgets.dart';

/// Dark ground behind and around the camera on the scanner screen.
const Color scannerGround = Color(0xFF111113);

/// Scanner layout shared by the phone and browser scanners: the camera fills
/// the dark stage, a short hint sits over its lower edge, and typed entry is
/// offered on a white card underneath for labels that will not scan.
class ScannerStage extends StatelessWidget {
  const ScannerStage({
    super.key,
    required this.camera,
    required this.onCodeEntered,
    this.hint = 'Point at the QR label on the item',
  });

  /// The live camera view (or its "camera unavailable" replacement).
  final Widget camera;

  /// Called with a code the user typed instead of scanning.
  final Future<void> Function(String code) onCodeEntered;
  final String hint;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: scannerGround,
      child: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(child: camera),
                  Positioned(
                    left: 24,
                    right: 24,
                    bottom: 16,
                    child: IgnorePointer(
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 9),
                          decoration: BoxDecoration(
                            color: scannerGround.withValues(alpha: 0.72),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            hint,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                              color: Color(0xFFE4E4E7),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 480),
                  child: ScannerManualEntryCard(onSubmit: onCodeEntered),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// White card for typing an asset ID when a label is damaged or the camera
/// is not available.
class ScannerManualEntryCard extends StatefulWidget {
  const ScannerManualEntryCard({super.key, required this.onSubmit});

  final Future<void> Function(String code) onSubmit;

  @override
  State<ScannerManualEntryCard> createState() => _ScannerManualEntryCardState();
}

class _ScannerManualEntryCardState extends State<ScannerManualEntryCard> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final value = _controller.text.trim();
    if (value.isEmpty) return;
    FocusScope.of(context).unfocus();
    widget.onSubmit(value);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(AppTheme.radiusHero),
        boxShadow: const [
          BoxShadow(
            color: Color(0x73000000),
            blurRadius: 60,
            offset: Offset(0, 24),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            'Label won’t scan?',
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w800,
              color: AppTheme.primary,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            'Type the asset ID printed on it.',
            style: theme.textTheme.bodySmall
                ?.copyWith(color: AppTheme.lightTextSecondary),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: PorcelainPillField(
                  controller: _controller,
                  hintText: 'Asset ID',
                  icon: Icons.tag_rounded,
                  onCard: true,
                  textInputAction: TextInputAction.search,
                  onSubmitted: (_) => _submit(),
                ),
              ),
              const SizedBox(width: 10),
              FilledButton(
                onPressed: _submit,
                style: FilledButton.styleFrom(
                  minimumSize: const Size(84, 54),
                  shape: const StadiumBorder(),
                  textStyle: const TextStyle(
                      fontSize: 15, fontWeight: FontWeight.w800),
                ),
                child: const Text('Open'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Shown in place of the camera when it cannot be used. White text on the
/// dark stage.
class ScannerCameraMessage extends StatelessWidget {
  const ScannerCameraMessage({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: scannerGround,
      child: LayoutBuilder(
        builder: (context, constraints) {
          // The camera is also embedded in short strips (stocktake), where
          // only the message itself fits.
          final tight = constraints.maxHeight < 300;
          return Center(
            child: SingleChildScrollView(
              padding: tight
                  ? const EdgeInsets.all(16)
                  : const EdgeInsets.fromLTRB(32, 80, 32, 64),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (!tight) ...[
                    Container(
                      width: 64,
                      height: 64,
                      decoration: BoxDecoration(
                        color: Colors.white.withValues(alpha: 0.12),
                        shape: BoxShape.circle,
                      ),
                      child: const Icon(Icons.no_photography_outlined,
                          color: Colors.white, size: 28),
                    ),
                    const SizedBox(height: 16),
                  ],
                  Text(
                    message,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: const Color(0xFFE4E4E7),
                      fontSize: tight ? 13 : 15,
                      fontWeight: FontWeight.w600,
                      height: 1.45,
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
