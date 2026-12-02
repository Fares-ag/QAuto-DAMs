import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../services/auth_session_service.dart';
import '../services/firebase_services.dart';
import '../services/permission_service.dart';
import '../theme/app_theme.dart';
import '../utils/friendly_errors.dart';
import 'porcelain.dart';
import 'porcelain_layout.dart';

/// Decides whether the signed-in account may use this portal before any of
/// its screens are built.
///
/// - Accounts with no provisioned profile (no permissions at all) are
///   refused. So are disabled accounts: the security rules do not let a
///   disabled account read its own profile, so from here the two look the
///   same and share one "no access" card.
/// - When [requiredPermissions] is set, the account must hold at least one of
///   them (admins always pass); otherwise a "wrong portal" screen is shown.
/// - When the check itself cannot be made (offline, server unreachable) a
///   "could not check" card is shown instead, so a network failure is never
///   reported as a lack of access.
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

/// Where the access check stands.
@visibleForTesting
enum PortalAccess {
  checking,
  granted,

  /// The account has no rights here, or has been disabled.
  denied,

  /// The check could not be completed; nothing is known about the account.
  unreachable,
}

/// What a failed profile read says about access: a connection problem leaves
/// it unknown ([PortalAccess.unreachable]); anything else, such as the rules
/// refusing a disabled account, is a refusal.
@visibleForTesting
PortalAccess portalAccessForFailure(Object error) => isConnectionError(error)
    ? PortalAccess.unreachable
    : PortalAccess.denied;

/// Body text of the "no access" card. Worded to be true for an account that
/// was never set up and for one that has been disabled.
@visibleForTesting
String portalNoAccessMessage(String? email) =>
    '${email ?? 'This account'} is not set up for this portal or has been '
    'disabled. Sign in with a different account, or ask an administrator '
    'to grant access.';

class _PortalAccessGateState extends State<PortalAccessGate> {
  /// Longest the profile read may take before it counts as unreachable.
  static const Duration _checkTimeout = Duration(seconds: 20);

  PortalAccess _access = PortalAccess.checking;

  @override
  void initState() {
    super.initState();
    _check();
  }

  @override
  void didUpdateWidget(PortalAccessGate oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user.uid != widget.user.uid) {
      setState(() => _access = PortalAccess.checking);
      _check();
    }
  }

  Future<void> _check() async {
    final uid = widget.user.uid;
    var access = PortalAccess.denied;
    try {
      final userDoc = await widget.bootstrapper.firestore
          .collection('users')
          .doc(uid)
          .get()
          .timeout(_checkTimeout);
      if (userDoc.exists && isUserRecordDisabled(userDoc.data())) {
        await _signOut();
        return;
      }

      final permissions = await widget.permissionService.getUserPermissions(uid);
      final service = widget.permissionService;
      if (permissions.isEmpty) {
        access = PortalAccess.denied;
      } else if (widget.requiredPermissions.isEmpty ||
          service.hasPermission(permissions, 'admin') ||
          widget.requiredPermissions
              .any((p) => service.hasPermission(permissions, p))) {
        access = PortalAccess.granted;
      }
    } catch (e) {
      debugPrint('Portal access check failed: $e');
      access = portalAccessForFailure(e);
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
    setState(() => _access = PortalAccess.checking);
    _check();
  }

  @override
  Widget build(BuildContext context) {
    switch (_access) {
      case PortalAccess.granted:
        return widget.child;
      case PortalAccess.checking:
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
      case PortalAccess.unreachable:
        // Nothing is known about the account yet, so the main action is to
        // try again; signing out stays available.
        return _GateCard(
          icon: Icons.wifi_off_rounded,
          title: 'Could not check your access',
          message: 'Check your connection, then try again.',
          primary: PorcelainPrimaryButton(
            label: 'Check again',
            icon: Icons.refresh_rounded,
            onPressed: _retry,
          ),
          secondary: TextButton(
            onPressed: _signOut,
            child: const Text('Sign out'),
          ),
        );
      case PortalAccess.denied:
        return _GateCard(
          icon: Icons.lock_outline_rounded,
          title: 'No access to the ${widget.portalName} portal',
          message: portalNoAccessMessage(widget.user.email),
          primary: PorcelainPrimaryButton(
            label: 'Sign out',
            icon: Icons.logout_rounded,
            onPressed: _signOut,
          ),
          secondary: TextButton(
            onPressed: _retry,
            child: const Text('Check again'),
          ),
        );
    }
  }
}

/// The centred white card both refusal states are drawn on.
class _GateCard extends StatelessWidget {
  const _GateCard({
    required this.icon,
    required this.title,
    required this.message,
    required this.primary,
    required this.secondary,
  });

  final IconData icon;
  final String title;
  final String message;
  final Widget primary;
  final Widget secondary;

  @override
  Widget build(BuildContext context) {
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
                        child: Icon(icon, size: 28, color: AppTheme.primary),
                      ),
                    ),
                    const SizedBox(height: 20),
                    Text(
                      title,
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
                      message,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 14,
                        height: 1.5,
                        fontWeight: FontWeight.w500,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(height: 26),
                    primary,
                    const SizedBox(height: 4),
                    secondary,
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
