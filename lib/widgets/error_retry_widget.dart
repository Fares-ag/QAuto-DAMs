import 'package:flutter/material.dart';

import 'empty_state.dart';

/// Full-area error with a Retry button, in the same calm monochrome layout as
/// [EmptyState].
class ErrorRetryWidget extends StatelessWidget {
  const ErrorRetryWidget({
    super.key,
    required this.message,
    required this.onRetry,
    this.icon,
  });

  final String message;
  final VoidCallback onRetry;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return EmptyState(
      icon: icon ?? Icons.error_outline_rounded,
      title: 'Something went wrong',
      message: message,
      action: FilledButton.icon(
        onPressed: onRetry,
        icon: const Icon(Icons.refresh_rounded, size: 18),
        label: const Text('Retry'),
      ),
    );
  }
}
