import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:provider/provider.dart';

import '../../services/auth_session_service.dart';
import '../../services/firebase_services.dart';
import '../../services/permission_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _isLoading = false;
  bool _obscurePassword = true;

  Future<void> _signIn() async {
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isLoading = true);
    try {
      final bootstrapper = context.read<FirebaseBootstrapper>();
      await bootstrapper.auth.signInWithEmailAndPassword(
        email: _emailController.text.trim(),
        password: _passwordController.text,
      );

      final uid = bootstrapper.auth.currentUser?.uid;
      if (uid != null) {
        final userDoc =
            await bootstrapper.firestore.collection('users').doc(uid).get();
        if (!mounted) return;
        if (userDoc.exists && isUserRecordDisabled(userDoc.data())) {
          await signOutAndClearSession(
            auth: bootstrapper.auth,
            permissionService: context.read<PermissionService>(),
          );
          if (mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(
                content: Text(
                  'This account has been disabled. Contact your administrator.',
                ),
              ),
            );
          }
          return;
        }
      }

      // No manual navigation here: every app's own StreamBuilder<User?>
      // auth wrapper already reacts to authStateChanges() and swaps in the
      // signed-in UI on its own. A manual push to '/' would just rebuild
      // `home` again (Flutter routes '/' to `home`, never to
      // onGenerateRoute's own '/' case), doubling the initial data load.
    } on FirebaseAuthException catch (e) {
      if (mounted) {
        String message = 'Sign in failed';
        switch (e.code) {
          case 'user-not-found':
            message = 'No user found with this email';
            break;
          case 'wrong-password':
            message = 'Incorrect password';
            break;
          case 'invalid-email':
            message = 'Invalid email address';
            break;
          default:
            message = e.message ?? 'Sign in failed';
        }
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(message)),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  /// Emails a password-reset link. The message is the same whether or not
  /// the address has an account, so it cannot be used to probe for users.
  Future<void> _resetPassword() async {
    final email = _emailController.text.trim();
    final messenger = ScaffoldMessenger.of(context);
    if (email.isEmpty || !email.contains('@')) {
      messenger.showSnackBar(
        const SnackBar(
          content: Text('Enter your email above, then tap "Forgot password?"'),
        ),
      );
      return;
    }
    try {
      await context
          .read<FirebaseBootstrapper>()
          .auth
          .sendPasswordResetEmail(email: email);
    } on FirebaseAuthException catch (e) {
      if (e.code == 'invalid-email') {
        messenger.showSnackBar(
          const SnackBar(content: Text('Invalid email address')),
        );
        return;
      }
      debugPrint('Password reset request failed: ${e.code}');
    } catch (e) {
      debugPrint('Password reset request failed: $e');
    }
    messenger.showSnackBar(
      SnackBar(
        content: Text(
          'If an account exists for $email, a password reset link has been '
          'sent to it.',
        ),
      ),
    );
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.lightBg,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 32),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 480),
              child: Form(
                key: _formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        SvgPicture.asset(
                          'assets/QAuto Logo.svg',
                          width: 30,
                          height: 30,
                          excludeFromSemantics: true,
                        ),
                        const SizedBox(width: 10),
                        SvgPicture.asset(
                          'assets/QAuto Word.svg',
                          height: 22,
                          semanticsLabel: 'Q-Auto',
                        ),
                      ],
                    ),
                    const SizedBox(height: 40),
                    const Text(
                      'Q-Auto Inventory',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      'Sign In',
                      style: TextStyle(
                        fontSize: 36,
                        height: 1.1,
                        fontWeight: FontWeight.w800,
                        letterSpacing: -1.3,
                        color: AppTheme.primary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Enter your email and password to sign in!',
                      style: TextStyle(
                        fontSize: 14,
                        height: 1.45,
                        fontWeight: FontWeight.w500,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(height: 26),
                    PorcelainCard(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const PorcelainFieldLabel('Email'),
                          TextFormField(
                            controller: _emailController,
                            decoration: const InputDecoration(
                              hintText: 'Enter your email',
                            ),
                            keyboardType: TextInputType.emailAddress,
                            autofillHints: const [AutofillHints.username],
                            textInputAction: TextInputAction.next,
                            validator: (value) {
                              if (value == null || value.trim().isEmpty) {
                                return 'Please enter your email';
                              }
                              if (!value.contains('@')) {
                                return 'Please enter a valid email';
                              }
                              return null;
                            },
                          ),
                          const SizedBox(height: 18),
                          const PorcelainFieldLabel('Password'),
                          TextFormField(
                            controller: _passwordController,
                            decoration: InputDecoration(
                              hintText: 'Enter Password',
                              suffixIcon: IconButton(
                                tooltip: _obscurePassword
                                    ? 'Show password'
                                    : 'Hide password',
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_off_outlined
                                      : Icons.visibility_outlined,
                                  size: 20,
                                ),
                                onPressed: () => setState(
                                    () => _obscurePassword = !_obscurePassword),
                              ),
                            ),
                            obscureText: _obscurePassword,
                            autofillHints: const [AutofillHints.password],
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => _signIn(),
                            validator: (value) {
                              if (value == null || value.isEmpty) {
                                return 'Please enter your password';
                              }
                              return null;
                            },
                          ),
                        ],
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: _isLoading ? null : _resetPassword,
                        child: const Text('Forgot password?'),
                      ),
                    ),
                    const SizedBox(height: 10),
                    PorcelainPrimaryButton(
                      label: 'Sign In',
                      loading: _isLoading,
                      onPressed: _signIn,
                    ),
                    const SizedBox(height: 22),
                    const Text(
                      'Need an account? Contact your administrator.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: AppTheme.lightTextSecondary,
                      ),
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
