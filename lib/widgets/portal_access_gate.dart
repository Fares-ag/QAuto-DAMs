import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../services/auth_session_service.dart';
import '../services/firebase_services.dart';
import '../services/permission_service.dart';
import '../theme/app_theme.dart';
import 'porcelain.dart';
import 'porcelain_layout.dart';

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
          backgroundColor: AppTheme.lightBg,
          body: Center(
            child: SizedBox(
              width: 26,
              height: 26,
              child: CircularProgressIndicator(strokeWidth: 2.5),
            ),
          ),
        );
      case _PortalAccess.denied:
        return Scaffold(
          backgroundColor: AppTheme.lightBg,
          body: SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(22),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: PorcelainCard(
                    padding: const EdgeInsets.fromLTRB(24, 30, 24, 18),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Center(
                          child: Container(
                            width: 64,
                            height: 64,
                            decoration: const BoxDecoration(
                              color: AppTheme.lightSurfaceVariant,
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(Icons.lock_outline_rounded,
                                size: 28, color: AppTheme.primary),
                          ),
                        ),
                        const SizedBox(height: 20),
                        Text(
                          'No access to the ${widget.portalName} portal',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 22,
                            height: 1.2,
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.6,
                            color: AppTheme.primary,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          '${widget.user.email ?? 'This account'} is not set up '
                          'for this portal. Sign in with a different account, '
                          'or ask an administrator to grant access.',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 14,
                            height: 1.5,
                            fontWeight: FontWeight.w500,
                            color: AppTheme.lightTextSecondary,
                          ),
                        ),
                        const SizedBox(height: 26),
                        PorcelainPrimaryButton(
                          label: 'Sign out',
                          icon: Icons.logout_rounded,
                          onPressed: _signOut,
                        ),
                        const SizedBox(height: 4),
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
          ),
        );
    }
  }
}
