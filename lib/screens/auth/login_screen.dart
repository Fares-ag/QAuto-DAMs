import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:provider/provider.dart';

import '../../services/auth_session_service.dart';
import '../../services/firebase_services.dart';
import '../../services/permission_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/friendly_errors.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_layout.dart';

/// Firebase reports the same failure under different spellings depending on
/// the platform and SDK age ("invalid-credential", "auth/invalid-credential",
/// "INVALID_LOGIN_CREDENTIALS").
String _normaliseAuthCode(String code) {
  var c = code.trim().toLowerCase().replaceAll('_', '-');
  if (c.startsWith('auth/')) c = c.substring(5);
  return c;
}

/// What to tell the user when sign-in fails with Firebase error [code].
/// Never the raw exception text, and never whether it was the email or the
/// password that was wrong.
@visibleForTesting
String signInErrorMessage(String code) {
  switch (_normaliseAuthCode(code)) {
    case 'user-not-found':
    case 'wrong-password':
    case 'invalid-credential':
    case 'invalid-login-credentials':
      return 'Incorrect email or password.';
    case 'invalid-email':
      return 'Enter a valid email address.';
    case 'user-disabled':
      return 'This account has been disabled. Contact your administrator.';
    case 'too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'network-request-failed':
      return 'Could not reach the server. Check your connection and try '
          'again.';
    default:
      return 'Could not sign in. Please try again.';
  }
}

/// How a password-reset request ended, as far as the user may be told.
@visibleForTesting
enum PasswordResetOutcome {
  /// Accepted, or refused in a way that would reveal whether the address
  /// has an account. Both get the same neutral "if an account exists".
  neutral,
  invalidEmail,
  noConnection,
  tooManyRequests,

  /// The request did not go through for some other reason.
  failed,
}

/// Maps the Firebase error [code] of a failed reset request to an outcome.
@visibleForTesting
PasswordResetOutcome passwordResetOutcomeFor(String code) {
  switch (_normaliseAuthCode(code)) {
    // Saying "no such account" (or "disabled") would let anyone probe for
    // registered addresses.
    case 'user-not-found':
    case 'user-disabled':
      return PasswordResetOutcome.neutral;
    case 'invalid-email':
    case 'missing-email':
      return PasswordResetOutcome.invalidEmail;
    case 'network-request-failed':
      return PasswordResetOutcome.noConnection;
    case 'too-many-requests':
      return PasswordResetOutcome.tooManyRequests;
    default:
      return PasswordResetOutcome.failed;
  }
}

/// The snackbar text for a reset request to [email] that ended in [outcome].
@visibleForTesting
String passwordResetMessage(PasswordResetOutcome outcome, String email) {
  switch (outcome) {
    case PasswordResetOutcome.neutral:
      return 'If an account exists for $email, a password reset link has '
          'been sent to it.';
    case PasswordResetOutcome.invalidEmail:
      return 'Enter a valid email address.';
    case PasswordResetOutcome.noConnection:
      return 'The request could not be sent. Check your connection and try '
          'again.';
    case PasswordResetOutcome.tooManyRequests:
      return 'The request could not be sent: too many attempts. Wait a few '
          'minutes, then try again.';
    case PasswordResetOutcome.failed:
      return 'The request could not be sent. Please try again.';
  }
}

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
  bool _isSendingReset = false;
  bool _obscurePassword = true;

  void _showMessage(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _signIn() async {
    if (_isLoading) return;
    if (!_formKey.currentState!.validate()) return;

    setState(() => _isLoading = true);
    try {
      final bootstrapper = context.read<FirebaseBootstrapper>();
      final permissionService = context.read<PermissionService>();
      await bootstrapper.auth.signInWithEmailAndPassword(
        email: _emailController.text.trim(),
        password: _passwordController.text,
      );

      // Signed in. The profile check below is a courtesy (it lets a disabled
      // account be told so here); each app's access gate checks again, so a
      // failure to read the profile is not a sign-in failure.
      final uid = bootstrapper.auth.currentUser?.uid;
      if (uid != null) {
        var disabled = false;
        try {
          final userDoc =
              await bootstrapper.firestore.collection('users').doc(uid).get();
          disabled = userDoc.exists && isUserRecordDisabled(userDoc.data());
        } catch (e) {
          debugPrint('Profile check after sign-in failed: $e');
        }
        if (disabled) {
          await signOutAndClearSession(
            auth: bootstrapper.auth,
            permissionService: permissionService,
          );
          _showMessage(signInErrorMessage('user-disabled'));
          return;
        }
      }

      // No manual navigation here: every app's own StreamBuilder<User?>
      // auth wrapper already reacts to authStateChanges() and swaps in the
      // signed-in UI on its own. A manual push to '/' would just rebuild
      // `home` again (Flutter routes '/' to `home`, never to
      // onGenerateRoute's own '/' case), doubling the initial data load.
    } on FirebaseAuthException catch (e) {
      debugPrint('Sign-in failed: ${e.code}');
      _showMessage(signInErrorMessage(e.code));
    } catch (e) {
      debugPrint('Sign-in failed: $e');
      _showMessage(isConnectionError(e)
          ? signInErrorMessage('network-request-failed')
          : signInErrorMessage(''));
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  /// Emails a password-reset link. When the request goes through, the
  /// message is the same whether or not the address has an account, so it
  /// cannot be used to probe for users. When the request itself fails
  /// (offline, rate limited) the user is told it was not sent.
  Future<void> _resetPassword() async {
    if (_isSendingReset) return;
    final email = _emailController.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      _showMessage('Enter your email above, then tap "Forgot password?"');
      return;
    }
    final auth = context.read<FirebaseBootstrapper>().auth;
    setState(() => _isSendingReset = true);
    var outcome = PasswordResetOutcome.neutral;
    try {
      await auth.sendPasswordResetEmail(email: email);
    } on FirebaseAuthException catch (e) {
      debugPrint('Password reset request failed: ${e.code}');
      outcome = passwordResetOutcomeFor(e.code);
    } catch (e) {
      debugPrint('Password reset request failed: $e');
      outcome = isConnectionError(e)
          ? PasswordResetOutcome.noConnection
          : PasswordResetOutcome.failed;
    } finally {
      if (mounted) setState(() => _isSendingReset = false);
    }
    _showMessage(passwordResetMessage(outcome, email));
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
                            onFieldSubmitted: (_) {
                              if (!_isLoading) _signIn();
                            },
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
                        // Off while a request is on its way, so repeated
                        // taps cannot send repeated emails.
                        onPressed: _isLoading || _isSendingReset
                            ? null
                            : _resetPassword,
                        child: Text(
                          _isSendingReset ? 'Sending…' : 'Forgot password?',
                        ),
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
