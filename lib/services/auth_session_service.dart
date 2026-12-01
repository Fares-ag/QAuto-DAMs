import 'package:firebase_auth/firebase_auth.dart';

import 'cache_service.dart';
import 'offline_queue_service.dart';
import 'permission_service.dart';

Future<void> signOutAndClearSession({
  FirebaseAuth? auth,
  PermissionService? permissionService,
}) async {
  permissionService?.clearSessionCache();
  // Queued writes belong to the user who made them: never replay them under
  // whoever signs in next.
  OfflineQueueService.clearAll();
  await CacheService.instance.clear();
  await (auth ?? FirebaseAuth.instance).signOut();
}

bool isUserRecordDisabled(Map<String, dynamic>? data) {
  if (data == null) return false;
  final isDisabled = data['isDisabled'] as bool? ?? false;
  final isActive = data['isActive'] as bool? ?? true;
  return isDisabled || !isActive;
}
