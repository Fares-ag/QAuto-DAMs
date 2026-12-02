import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/foundation.dart';

class UserProvisioningResult {
  const UserProvisioningResult({
    required this.uid,
    this.temporaryPassword,
  });

  final String uid;
  final String? temporaryPassword;

  factory UserProvisioningResult.fromMap(Map<String, dynamic> data) {
    return UserProvisioningResult(
      uid: data['uid'] as String,
      temporaryPassword: data['temporaryPassword'] as String?,
    );
  }
}

class UserProvisioningException implements Exception {
  const UserProvisioningException(this.message, {this.code});

  final String message;
  final String? code;

  @override
  String toString() => message;
}

class UserProvisioningService {
  UserProvisioningService({
    FirebaseFunctions? functions,
    FirebaseFirestore? firestore,
  })  : _functions = functions ?? FirebaseFunctions.instance,
        _firestore = firestore ?? FirebaseFirestore.instance;

  final FirebaseFunctions _functions;
  final FirebaseFirestore _firestore;

  Future<UserProvisioningResult> createAppUser({
    required String email,
    required String displayName,
    String? departmentId,
    String? roleId,
    String? password,
  }) async {
    try {
      final callable = _functions.httpsCallable(
        'createAppUser',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
      );
      final response = await callable.call<Map<String, dynamic>>({
        'email': email.trim(),
        'displayName': displayName.trim(),
        if (departmentId != null && departmentId.isNotEmpty)
          'departmentId': departmentId,
        if (roleId != null && roleId.isNotEmpty) 'roleId': roleId,
        if (password != null && password.isNotEmpty) 'password': password,
      });
      final data = Map<String, dynamic>.from(response.data);
      return UserProvisioningResult.fromMap(data);
    } on FirebaseFunctionsException catch (e) {
      debugPrint('createAppUser failed: ${e.code} ${e.message}');
      throw UserProvisioningException(
        e.message ?? 'Failed to create user account',
        code: e.code,
      );
    }
  }

  /// Changes a user's role server-side so the `permissions` array read by
  /// security rules and the admin claim are updated with it.
  Future<void> setUserRole({required String uid, required String roleId}) {
    return _callAdminFunction(
      'setUserRole',
      {'uid': uid, 'roleId': roleId},
      fallbackMessage: 'Failed to change the role',
    );
  }

  /// Disables or re-enables an account in Firebase Auth and its profile, and
  /// revokes its sessions when disabling.
  Future<void> setUserDisabled({required String uid, required bool disabled}) {
    return _callAdminFunction(
      'setUserDisabled',
      {'uid': uid, 'disabled': disabled},
      fallbackMessage: 'Failed to update the account status',
    );
  }

  /// Sets another account's password. Leave [password] empty to generate a
  /// temporary one, returned in [UserProvisioningResult.temporaryPassword].
  /// Refused for the caller's own account.
  Future<UserProvisioningResult> setUserPassword({
    required String uid,
    String? password,
  }) async {
    try {
      final callable = _functions.httpsCallable(
        'setUserPassword',
        options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
      );
      final response = await callable.call<Map<String, dynamic>>({
        'uid': uid,
        if (password != null && password.isNotEmpty) 'password': password,
      });
      return UserProvisioningResult.fromMap(
        Map<String, dynamic>.from(response.data),
      );
    } on FirebaseFunctionsException catch (e) {
      debugPrint('setUserPassword failed: ${e.code} ${e.message}');
      throw UserProvisioningException(
        e.message ?? 'Failed to update the password',
        code: e.code,
      );
    }
  }

  Future<void> _callAdminFunction(
    String name,
    Map<String, dynamic> payload, {
    required String fallbackMessage,
  }) async {
    try {
      final callable = _functions.httpsCallable(
        name,
        options: HttpsCallableOptions(timeout: const Duration(seconds: 60)),
      );
      await callable.call<dynamic>(payload);
    } on FirebaseFunctionsException catch (e) {
      debugPrint('$name failed: ${e.code} ${e.message}');
      throw UserProvisioningException(
        e.code == 'not-found' && (e.message ?? '').toLowerCase() == 'not_found'
            ? '$fallbackMessage: the "$name" Cloud Function is not deployed.'
            : (e.message ?? fallbackMessage),
        code: e.code,
      );
    }
  }

  Future<void> provisionUserProfile({
    required String authUid,
    required String email,
    required String displayName,
    String? departmentId,
    String? roleId,
    List<String>? permissions,
  }) async {
    await _firestore.collection('users').doc(authUid).set({
      'email': email.trim(),
      'name': displayName.trim(),
      'displayName': displayName.trim(),
      if (departmentId != null) ...{
        'department': departmentId,
        'departmentId': departmentId,
      },
      if (roleId != null) ...{
        'roleId': roleId,
        'role': roleId,
      },
      if (permissions != null && permissions.isNotEmpty)
        'permissions': permissions,
      'isActive': true,
      'isDisabled': false,
      'createdAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }
}
