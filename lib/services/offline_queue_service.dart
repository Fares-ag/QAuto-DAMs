import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';

import '../utils/network_utils.dart';

typedef OfflineJob = Future<void> Function();

/// Minimal in-memory offline queue.
///
/// Writes are only queued when the device is offline or the write failed for
/// a transient network reason. Any other failure (permission denied, a
/// rejected rule, bad data) is rethrown to the caller so the UI can report
/// it, instead of being queued and reported as a success.
class OfflineQueueService extends ChangeNotifier {
  /// [isOnline] overrides the connectivity probe (used by tests).
  OfflineQueueService({Future<bool> Function()? isOnline})
      : _isOnline = isOnline ?? NetworkUtils.hasInternetConnection {
    _instances.add(this);
    _startNetworkMonitor();
  }

  final Future<bool> Function() _isOnline;

  static final Set<OfflineQueueService> _instances = <OfflineQueueService>{};

  /// The queue already running in this app, if any. Lets a second way of
  /// reaching the services (Riverpod beside Provider) share one queue, so
  /// the offline banner counts every waiting write.
  static OfflineQueueService? get existing =>
      _instances.isEmpty ? null : _instances.first;

  /// Drops every pending job in every live queue. Called on sign-out so one
  /// user's queued writes can never replay under the next user's account.
  static void clearAll() {
    for (final queue in _instances.toList()) {
      queue.clear();
    }
  }

  final List<OfflineJob> _queue = <OfflineJob>[];
  bool _isFlushing = false;
  Timer? _monitorTimer;
  bool _disposed = false;
  int _droppedCount = 0;
  Object? _lastError;

  int get queuedCount => _queue.length;
  bool get isFlushing => _isFlushing;

  /// Number of queued jobs that were dropped because they failed permanently
  /// when replayed (for example, permission denied).
  int get droppedCount => _droppedCount;

  /// The error from the most recently dropped job, if any.
  Object? get lastError => _lastError;

  /// True for failures worth retrying later (no connectivity, backend
  /// unavailable). Everything else is a real failure.
  static bool isTransientError(Object error) {
    if (error is FirebaseException) {
      return error.code == 'unavailable' ||
          error.code == 'deadline-exceeded' ||
          error.code == 'network-request-failed';
    }
    if (error is TimeoutException) return true;
    return NetworkUtils.isNetworkError(error);
  }

  Future<void> enqueue(OfflineJob job) async {
    // Keep writes in order: never run a new job ahead of ones still waiting.
    if (_queue.isNotEmpty) {
      _add(job);
      return;
    }

    final online = await _isOnline();
    if (!online) {
      _add(job);
      return;
    }

    try {
      await job();
    } catch (e, s) {
      if (!isTransientError(e)) rethrow;
      debugPrint('Write failed for a network reason, queueing: $e\n$s');
      _add(job);
    }
  }

  void _add(OfflineJob job) {
    _queue.add(job);
    if (!_disposed) notifyListeners();
  }

  /// Drops all pending jobs.
  void clear() {
    if (_queue.isEmpty) return;
    _queue.clear();
    if (!_disposed) notifyListeners();
  }

  void _startNetworkMonitor() {
    // Polling-based minimal monitor; can be replaced with connectivity callbacks.
    _monitorTimer = Timer.periodic(const Duration(seconds: 5), (t) async {
      if (_disposed || _isFlushing || _queue.isEmpty) return;
      final online = await _isOnline();
      if (_disposed) return;
      if (online) {
        await flush();
      }
    });
  }

  /// Replays queued jobs in order. Runs automatically when connectivity
  /// returns; safe to call directly.
  Future<void> flush() async {
    if (_disposed || _isFlushing) return;
    _isFlushing = true;
    if (!_disposed) notifyListeners();
    try {
      while (_queue.isNotEmpty) {
        final job = _queue.first;
        try {
          await job();
        } catch (e, s) {
          if (isTransientError(e)) {
            // Still no connectivity: leave it at the head and retry later.
            debugPrint('Retry failed for a network reason, will retry: $e');
            break;
          }
          // Permanent failure: drop it so it cannot block later writes.
          debugPrint('Queued write failed permanently, dropping: $e\n$s');
          _droppedCount++;
          _lastError = e;
        }
        // The queue may have been cleared (sign-out) while the job ran.
        if (_queue.isNotEmpty && identical(_queue.first, job)) {
          _queue.removeAt(0);
        }
        if (!_disposed) notifyListeners();
      }
    } finally {
      _isFlushing = false;
      if (!_disposed) notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _instances.remove(this);
    _monitorTimer?.cancel();
    super.dispose();
  }
}
