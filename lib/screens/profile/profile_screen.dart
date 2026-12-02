import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../navigation/app_router.dart';
import '../../navigation/available_routes.dart';
import '../../providers/permission_providers.dart';
import '../../providers/service_providers.dart';
import '../../services/auth_session_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/date_formatter.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';
import '../settings/settings_screen.dart';
import 'activity_history_screen.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = FirebaseAuth.instance.currentUser;
    final userDataAsync = ref.watch(currentUserDataProvider);
    final userCreated = user?.metadata.creationTime;
    final lastSignIn = user?.metadata.lastSignInTime;

    final role = userDataAsync.valueOrNull?.role ?? 'Unknown';
    final name =
        user?.displayName ?? (user?.email?.split('@').first ?? 'Operator');

    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        bottom: false,
        child: ListView(
          // The bottom inset clears the floating navigation bar when this
          // page is shown as a tab.
          padding: porcelainPagePadding(context),
          children: [
            const PorcelainSubpageHeader(title: 'Profile'),
            const SizedBox(height: 22),
            _ProfileHeader(
              name: name,
              email: user?.email ?? 'Unknown',
              role: role,
            ),
            if (userCreated != null) ...[
              const SizedBox(height: 14),
              _AccountDetails(
                userId: user?.uid ?? 'Unknown',
                created: userCreated,
                lastSignIn: lastSignIn,
              ),
            ],
            const SizedBox(height: 26),
            PorcelainMenuCard(
              children: [
                PorcelainMenuRow(
                  icon: Icons.history_rounded,
                  title: 'View Activity History',
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                        builder: (_) => const ActivityHistoryScreen()),
                  ),
                ),
                PorcelainMenuRow(
                  icon: Icons.settings_outlined,
                  title: 'Settings',
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const SettingsScreen()),
                  ),
                ),
                // Only where the running app has that page (the Operator
                // app does not).
                if (AvailableRoutes.of(context).has(AppRouter.superAdminRoute))
                  AdminOnly(
                    child: PorcelainMenuRow(
                      icon: Icons.dashboard_customize_outlined,
                      title: 'Super Admin Dashboard',
                      onTap: () => Navigator.of(context)
                          .pushNamed(AppRouter.superAdminRoute),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 26),
            // Quiet on purpose: signing out is not the page's main action.
            OutlinedButton.icon(
              onPressed: () async {
                await signOutAndClearSession(
                  permissionService: ref.read(permissionServiceProvider),
                );
                if (context.mounted) {
                  Navigator.of(context).popUntil((route) => route.isFirst);
                }
              },
              icon: const Icon(Icons.logout_rounded, size: 18),
              label: const Text('Sign Out'),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size.fromHeight(54),
                shape: const StadiumBorder(),
                backgroundColor: AppTheme.lightSurface,
                foregroundColor: AppTheme.primary,
                side: const BorderSide(color: AppTheme.lightBorderStrong),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Avatar, name, email and role, centred on one white card.
class _ProfileHeader extends StatelessWidget {
  const _ProfileHeader({
    required this.name,
    required this.email,
    required this.role,
  });

  final String name;
  final String email;
  final String role;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      padding: const EdgeInsets.fromLTRB(20, 26, 20, 22),
      child: Column(
        children: [
          PorcelainAvatar(name: name, size: 76, solid: true),
          const SizedBox(height: 16),
          Text(
            name,
            textAlign: TextAlign.center,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 22,
              height: 1.2,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.6,
              color: AppTheme.primary,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            email,
            textAlign: TextAlign.center,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w500,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          const SizedBox(height: 12),
          PorcelainPill(role),
        ],
      ),
    );
  }
}

/// User ID and sign-in dates as label/value rows on one white card.
class _AccountDetails extends StatelessWidget {
  const _AccountDetails({
    required this.userId,
    required this.created,
    this.lastSignIn,
  });

  final String userId;
  final DateTime created;
  final DateTime? lastSignIn;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
      child: Column(
        children: [
          _InfoRow(label: 'User ID', value: userId),
          const Divider(height: 1, color: AppTheme.lightBorder),
          _InfoRow(
            label: 'Member since',
            value: DateFormatter.formatDate(created),
          ),
          if (lastSignIn != null) ...[
            const Divider(height: 1, color: AppTheme.lightBorder),
            _InfoRow(
              label: 'Last sign in',
              value: DateFormatter.formatRelative(lastSignIn),
            ),
          ],
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 14),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w500,
              color: AppTheme.lightTextSecondary,
            ),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: SelectableText(
              value,
              textAlign: TextAlign.right,
              maxLines: 2,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: AppTheme.primary,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
