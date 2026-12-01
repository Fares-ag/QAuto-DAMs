import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/services/offline_queue_service.dart';

FirebaseException _firebaseError(String code) =>
    FirebaseException(plugin: 'cloud_firestore', code: code);

void main() {
  group('OfflineQueueService.enqueue', () {
    test('runs the job immediately when online', () async {
      final queue = OfflineQueueService(isOnline: () async => true);
      addTearDown(queue.dispose);
      var ran = 0;

      await queue.enqueue(() async => ran++);

      expect(ran, 1);
      expect(queue.queuedCount, 0);
    });

    test('rethrows a permission error instead of reporting success', () async {
      final queue = OfflineQueueService(isOnline: () async => true);
      addTearDown(queue.dispose);

      await expectLater(
        queue.enqueue(() async => throw _firebaseError('permission-denied')),
        throwsA(isA<FirebaseException>()),
      );
      expect(queue.queuedCount, 0);
    });

    test('queues the job when the backend is unavailable', () async {
      final queue = OfflineQueueService(isOnline: () async => true);
      addTearDown(queue.dispose);

      await queue.enqueue(() async => throw _firebaseError('unavailable'));

      expect(queue.queuedCount, 1);
    });

    test('queues without running when offline', () async {
      final queue = OfflineQueueService(isOnline: () async => false);
      addTearDown(queue.dispose);
      var ran = 0;

      await queue.enqueue(() async => ran++);

      expect(ran, 0);
      expect(queue.queuedCount, 1);
    });

    test('keeps order: a new job waits behind queued ones', () async {
      var online = false;
      final queue = OfflineQueueService(isOnline: () async => online);
      addTearDown(queue.dispose);
      final order = <String>[];

      await queue.enqueue(() async => order.add('first'));
      online = true;
      await queue.enqueue(() async => order.add('second'));

      expect(order, isEmpty, reason: 'second must not jump the queue');
      await queue.flush();
      expect(order, ['first', 'second']);
      expect(queue.queuedCount, 0);
    });
  });

  group('OfflineQueueService.flush', () {
    test('drops a permanently failing job and continues', () async {
      var online = false;
      final queue = OfflineQueueService(isOnline: () async => online);
      addTearDown(queue.dispose);
      var ranAfter = 0;

      await queue
          .enqueue(() async => throw _firebaseError('permission-denied'));
      await queue.enqueue(() async => ranAfter++);
      online = true;
      await queue.flush();

      expect(ranAfter, 1, reason: 'a denied write must not block the queue');
      expect(queue.queuedCount, 0);
      expect(queue.droppedCount, 1);
      expect(queue.lastError, isA<FirebaseException>());
    });

    test('keeps a job that fails for a network reason', () async {
      var online = false;
      final queue = OfflineQueueService(isOnline: () async => online);
      addTearDown(queue.dispose);

      await queue.enqueue(() async => throw _firebaseError('unavailable'));
      online = true;
      await queue.flush();

      expect(queue.queuedCount, 1);
      expect(queue.droppedCount, 0);
    });
  });

  test('clearAll drops pending jobs so they cannot replay after sign-out',
      () async {
    final queue = OfflineQueueService(isOnline: () async => false);
    addTearDown(queue.dispose);
    var ran = 0;
    await queue.enqueue(() async => ran++);

    OfflineQueueService.clearAll();
    await queue.flush();

    expect(queue.queuedCount, 0);
    expect(ran, 0);
  });

  test('isTransientError only accepts network-type failures', () {
    expect(OfflineQueueService.isTransientError(_firebaseError('unavailable')),
        isTrue);
    expect(
        OfflineQueueService.isTransientError(
            _firebaseError('permission-denied')),
        isFalse);
    expect(OfflineQueueService.isTransientError(_firebaseError('not-found')),
        isFalse);
    expect(OfflineQueueService.isTransientError(StateError('bad data')),
        isFalse);
  });
}
