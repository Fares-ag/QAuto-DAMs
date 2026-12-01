import 'package:flutter/material.dart';

import 'qr_scanner_impl_mobile.dart' show QrCameraView;

/// Web scanner: live camera scanning when the browser allows it, with manual
/// code entry always available underneath.
class QrScannerBody extends StatelessWidget {
  const QrScannerBody({super.key, required this.onCodeScanned});

  final Future<void> Function(String code) onCodeScanned;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24.0),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: AspectRatio(
                  aspectRatio: 1,
                  child: QrCameraView(
                    onCodeScanned: onCodeScanned,
                    errorBuilder: (context, error) =>
                        const _CameraUnavailable(),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'Point the camera at a QR code, or type the code below.',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              _ManualCodeEntry(onSubmit: onCodeScanned),
            ],
          ),
        ),
      ),
    );
  }
}

class _CameraUnavailable extends StatelessWidget {
  const _CameraUnavailable();

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return ColoredBox(
      color: scheme.surfaceContainerHighest,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.no_photography_outlined,
                  size: 56, color: scheme.onSurfaceVariant),
              const SizedBox(height: 12),
              Text(
                'Camera scanning is not available in this browser. Allow '
                'camera access for this site, or type the code below.',
                textAlign: TextAlign.center,
                style: TextStyle(color: scheme.onSurfaceVariant),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ManualCodeEntry extends StatefulWidget {
  const _ManualCodeEntry({required this.onSubmit});

  final Future<void> Function(String code) onSubmit;

  @override
  State<_ManualCodeEntry> createState() => _ManualCodeEntryState();
}

class _ManualCodeEntryState extends State<_ManualCodeEntry> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final value = _controller.text.trim();
    if (value.isNotEmpty) widget.onSubmit(value);
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _controller,
            decoration: const InputDecoration(
              labelText: 'Enter QR / Asset ID',
            ),
            onSubmitted: (_) => _submit(),
          ),
        ),
        const SizedBox(width: 12),
        FilledButton(
          onPressed: _submit,
          child: const Text('Go'),
        ),
      ],
    );
  }
}
