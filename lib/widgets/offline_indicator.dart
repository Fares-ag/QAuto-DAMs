import 'dart:async';

import 'package:flutter/material.dart';

import 'package:provider/provider.dart';

import '../services/offline_queue_service.dart';
import '../theme/app_theme.dart';
import '../utils/network_utils.dart';

/// Widget that shows an offline indicator when device is offline
class OfflineIndicator extends StatefulWidget {
  const OfflineIndicator({super.key});

  @override
  State<OfflineIndicator> createState() => _OfflineIndicatorState();
}

class _OfflineIndicatorState extends State<OfflineIndicator> {
  bool _isOnline = true;
  Timer? _checkTimer;

  @override
  void initState() {
    super.initState();
    _checkConnectivity();
    // Check connectivity every 5 seconds
    _checkTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      _checkConnectivity();
    });
  }

  Future<void> _checkConnectivity() async {
    final isOnline = await NetworkUtils.hasInternetConnection();
    if (mounted && _isOnline != isOnline) {
      setState(() => _isOnline = isOnline);
    }
  }

  @override
  void dispose() {
    _checkTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final queue = context.watch<OfflineQueueService>();
    if (_isOnline && queue.queuedCount == 0) {
      return const SizedBox.shrink();
    }

    // Offline is the one state to notice, so it gets the solid black pill;
    // "syncing" is informational and stays pale.
    final offline = !_isOnline;
    final String message;
    if (offline) {
      message = queue.queuedCount > 0
          ? 'Offline. ${queue.queuedCount} action(s) queued.'
          : 'You are offline. Some features may not be available.';
    } else {
      message = queue.isFlushing
          ? 'Syncing ${queue.queuedCount} queued action(s)...'
          : '${queue.queuedCount} action(s) queued to sync';
    }
    final foreground = offline ? Colors.white : AppTheme.primary;

    return SafeArea(
      bottom: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 8, 22, 4),
        child: Semantics(
          liveRegion: true,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 16),
            decoration: BoxDecoration(
              color: offline ? AppTheme.primary : AppTheme.lightSurfaceDim,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(
                  offline ? Icons.wifi_off_rounded : Icons.sync_rounded,
                  color: foreground,
                  size: 18,
                ),
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    message,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: foreground,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
