import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../services/user_provisioning_service.dart';
import '../theme/app_theme.dart';

Future<void> showProvisionedUserResultDialog(
  BuildContext context,
  UserProvisioningResult result, {
  required String email,
  String title = 'Account Created',
}) {
  return showDialog<void>(
    context: context,
    builder: (ctx) {
      final theme = Theme.of(ctx);
      final password = result.temporaryPassword;
      return AlertDialog(
        backgroundColor: AppTheme.lightSurface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
        titlePadding: const EdgeInsets.fromLTRB(24, 26, 24, 0),
        contentPadding: const EdgeInsets.fromLTRB(24, 12, 24, 0),
        actionsPadding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
        title: Text(
          title,
          style: theme.textTheme.titleLarge?.copyWith(
            fontSize: 20,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.4,
          ),
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Login email: $email'),
            const SizedBox(height: 8),
            SelectableText('User ID: ${result.uid}'),
            if (password != null) ...[
              const SizedBox(height: 16),
              const Text(
                'Temporary password (share securely):',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                decoration: BoxDecoration(
                  color: AppTheme.lightSurfaceVariant,
                  borderRadius: BorderRadius.circular(18),
                ),
                child: SelectableText(
                  password,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.4,
                  ),
                ),
              ),
            ],
          ],
        ),
        actions: [
          Row(
            children: [
              if (password != null) ...[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: password));
                      ScaffoldMessenger.of(ctx).showSnackBar(
                        const SnackBar(content: Text('Password copied')),
                      );
                    },
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(50),
                      shape: const StadiumBorder(),
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                    ),
                    icon: const Icon(Icons.copy_rounded, size: 18),
                    label: const Text('Copy password'),
                  ),
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: FilledButton(
                  onPressed: () => Navigator.pop(ctx),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(50),
                    shape: const StadiumBorder(),
                  ),
                  child: const Text('Done'),
                ),
              ),
            ],
          ),
        ],
      );
    },
  );
}
