import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../services/auth_session_service.dart';
import '../services/firebase_services.dart';
import '../services/permission_service.dart';

/// Decides whether the signed-in account may use this portal before any of
/// its screens are built.
///
/// - Disabled accounts are signed out.
/// - Accounts with no provisioned profile (no permissions at all) are refused.
/// - When [requiredPermissions] is set, the account must hold at least one of
///   them (admins always pass); otherwise a "wrong portal" screen is shown.
///
/// Security rules remain the real boundary; this stops people landing in a
/// portal they have no rights to use.
class PortalAccessGate extends StatefulWidget {
  const PortalAccessGate({
    super.key,
    required this.user,
    required this.bootstrapper,
    required this.permissionService,
    required this.portalName,
    required this.child,
    this.requiredPermissions = const <String>[],
  });

  final User user;
  final FirebaseBootstrapper bootstrapper;
  final PermissionService permissionService;

  /// Shown on the "no access" screen, e.g. "Finance".
  final String portalName;

  /// Any one of these grants access. Empty means any provisioned account.
  final List<String> requiredPermissions;

  final Widget child;

  @override
  State<PortalAccessGate> createState() => _PortalAccessGateState();
}

enum _PortalAccess { checking, granted, denied }

class _PortalAccessGateState extends State<PortalAccessGate> {
  _PortalAccess _access = _PortalAccess.checking;

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void didUpdateWidget(PortalAccessGate oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user.uid != widget.user.uid) {
      setState(() => _access = _PortalAccess.checking);
      _check();
    }
  }

  Future<void> _check() async {
    final uid = widget.user.uid;
    var access = _PortalAccess.denied;
    try {
      final userDoc =
          await widget.bootstrapper.firestore.collection('users').doc(uid).get();
      if (userDoc.exists && isUserRecordDisabled(userDoc.data())) {
        await _signOut();
        return;
      }

      final permissions = await widget.permissionService.getUserPermissions(uid);
      final service = widget.permissionService;
      if (permissions.isEmpty) {
        access = _PortalAccess.denied;
      } else if (widget.requiredPermissions.isEmpty ||
          service.hasPermission(permissions, 'admin') ||
          widget.requiredPermissions
              .any((p) => service.hasPermission(permissions, p))) {
        access = _PortalAccess.granted;
      }
    } catch (e) {
      debugPrint('Portal access check failed: $e');
    }
    if (!mounted || uid != widget.user.uid) return;
    setState(() => _access = access);
  }

  Future<void> _signOut() {
    return signOutAndClearSession(
      auth: widget.bootstrapper.auth,
      permissionService: widget.permissionService,
    );
  }

  void _retry() {
    widget.permissionService.clearSessionCache();
    setState(() => _access = _PortalAccess.checking);
    _check();
  }

  @override
  Widget build(BuildContext context) {
    switch (_access) {
      case _PortalAccess.granted:
        return widget.child;
      case _PortalAccess.checking:
        return const Scaffold(
          body: Center(child: CircularProgressIndicator()),
        );
      case _PortalAccess.denied:
        final theme = Theme.of(context);
        return Scaffold(
          body: SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.lock_outline,
                          size: 56, color: theme.colorScheme.error),
                      const SizedBox(height: 16),
                      Text(
                        'No access to the ${widget.portalName} portal',
                        style: theme.textTheme.titleLarge,
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      Text(
                        '${widget.user.email ?? 'This account'} is not set up '
                        'for this portal. Sign in with a different account, '
                        'or ask an administrator to grant access.',
                        style: theme.textTheme.bodyMedium,
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 24),
                      FilledButton.icon(
                        onPressed: _signOut,
                        icon: const Icon(Icons.logout),
                        label: const Text('Sign out'),
                      ),
                      const SizedBox(height: 8),
                      TextButton(
                        onPressed: _retry,
                        child: const Text('Check again'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
    }
  }
}
