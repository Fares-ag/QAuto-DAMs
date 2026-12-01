import 'package:flutter/material.dart';

import '../utils/network_utils.dart';
import 'empty_state.dart';

/// Widget that displays network error with retry option
class NetworkErrorWidget extends StatelessWidget {
  const NetworkErrorWidget({
    super.key,
    required this.onRetry,
    this.message,
    this.error,
  });

  final VoidCallback onRetry;
  final String? message;
  final Object? error;

  @override
  Widget build(BuildContext context) {
    final errorMessage = message ??
        (error != null ? NetworkUtils.getErrorMessage(error!) : 'Network error');

    return EmptyState(
      icon: Icons.wifi_off_rounded,
      title: 'Connection Error',
      message: errorMessage,
      action: FilledButton.icon(
        onPressed: onRetry,
        icon: const Icon(Icons.refresh_rounded, size: 18),
        label: const Text('Retry'),
      ),
    );
  }
}
