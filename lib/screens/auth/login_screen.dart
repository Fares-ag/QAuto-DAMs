import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

import '../../services/auth_session_service.dart';
import '../../services/firebase_services.dart';
import '../../services/permission_service.dart';

const _kInkWhite = Color(0xFFFFFFFF);
const _kSubtitleLight = Color(0xFFE0E0E0);
const _kMutedGray = Color(0xFF999999);
const _kBorderGray = Color(0xFFD9D9D9);
const _kPlaceholderGray = Color(0xFFB3B3B3);
const _kRequiredRed = Color(0xFFF04438);
const _kButtonHoverGrey = Color(0xFFE0E0E0);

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

  Widget _fieldLabel(String label) {
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: label,
            style: GoogleFonts.montserrat(
              fontSize: 14,
              fontWeight: FontWeight.w500,
              color: _kInkWhite,
            ),
          ),
          TextSpan(
            text: ' *',
            style: GoogleFonts.montserrat(
              fontSize: 14,
              fontWeight: FontWeight.w500,
              color: _kRequiredRed,
            ),
          ),
        ],
      ),
    );
  }

  InputDecoration _fieldDecoration(String hint, {Widget? suffixIcon}) {
    const border = OutlineInputBorder(
      borderRadius: BorderRadius.zero,
      borderSide: BorderSide(color: _kBorderGray),
    );
    return InputDecoration(
      hintText: hint,
      hintStyle: GoogleFonts.montserrat(fontSize: 14, color: _kPlaceholderGray),
      filled: true,
      fillColor: Colors.white,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      border: border,
      enabledBorder: border,
      focusedBorder: const OutlineInputBorder(
        borderRadius: BorderRadius.zero,
        borderSide: BorderSide(color: Colors.black),
      ),
      errorBorder: const OutlineInputBorder(
        borderRadius: BorderRadius.zero,
        borderSide: BorderSide(color: _kRequiredRed),
      ),
      suffixIcon: suffixIcon,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        fit: StackFit.expand,
        children: [
          const _LoginBackground(),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding:
                    const EdgeInsets.symmetric(vertical: 32, horizontal: 16),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 600),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 40,
                      vertical: 40,
                    ),
                    child: Form(
                      key: _formKey,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              SvgPicture.asset(
                                'assets/Q-Auto Logo White.svg',
                                width: 32,
                                height: 32,
                              ),
                              const SizedBox(width: 4),
                              SvgPicture.asset(
                                'assets/Q-Auto White.svg',
                                height: 32,
                              ),
                            ],
                          ),
                          const SizedBox(height: 20),
                          Text(
                            'Growing Stronger, Progressing Together',
                            textAlign: TextAlign.center,
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              color: _kSubtitleLight,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Q-Auto Inventory',
                            textAlign: TextAlign.center,
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                              color: _kInkWhite,
                            ),
                          ),
                          const SizedBox(height: 44),
                          Text(
                            'Sign In',
                            style: GoogleFonts.montserrat(
                              fontSize: 36,
                              height: 44 / 36,
                              fontWeight: FontWeight.w600,
                              color: _kInkWhite,
                            ),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Enter your email and password to sign in!',
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              color: _kMutedGray,
                            ),
                          ),
                          const SizedBox(height: 24),
                          _fieldLabel('Email'),
                          const SizedBox(height: 6),
                          TextFormField(
                            controller: _emailController,
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              color: Colors.black,
                            ),
                            decoration: _fieldDecoration('Enter your email'),
                            keyboardType: TextInputType.emailAddress,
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
                          const SizedBox(height: 20),
                          _fieldLabel('Password'),
                          const SizedBox(height: 6),
                          TextFormField(
                            controller: _passwordController,
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              color: Colors.black,
                            ),
                            decoration: _fieldDecoration(
                              'Enter Password',
                              suffixIcon: IconButton(
                                icon: Icon(
                                  _obscurePassword
                                      ? Icons.visibility_off_outlined
                                      : Icons.visibility_outlined,
                                  size: 20,
                                  color: _kMutedGray,
                                ),
                                onPressed: () => setState(
                                    () => _obscurePassword = !_obscurePassword),
                              ),
                            ),
                            obscureText: _obscurePassword,
                            textInputAction: TextInputAction.done,
                            onFieldSubmitted: (_) => _signIn(),
                            validator: (value) {
                              if (value == null || value.isEmpty) {
                                return 'Please enter your password';
                              }
                              return null;
                            },
                          ),
                          Align(
                            alignment: Alignment.centerRight,
                            child: TextButton(
                              onPressed: _isLoading ? null : _resetPassword,
                              style: TextButton.styleFrom(
                                foregroundColor: _kInkWhite,
                              ),
                              child: const Text('Forgot password?'),
                            ),
                          ),
                          const SizedBox(height: 8),
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton(
                              onPressed: _isLoading ? null : _signIn,
                              style: ButtonStyle(
                                backgroundColor:
                                    WidgetStateProperty.resolveWith((states) {
                                  if (states.contains(WidgetState.hovered) ||
                                      states.contains(WidgetState.pressed)) {
                                    return _kButtonHoverGrey;
                                  }
                                  return _kInkWhite;
                                }),
                                foregroundColor:
                                    const WidgetStatePropertyAll(Colors.black),
                                elevation: const WidgetStatePropertyAll(0),
                                shape: const WidgetStatePropertyAll(
                                  RoundedRectangleBorder(
                                    borderRadius: BorderRadius.zero,
                                  ),
                                ),
                                padding: const WidgetStatePropertyAll(
                                  EdgeInsets.symmetric(vertical: 12),
                                ),
                              ),
                              child: _isLoading
                                  ? const SizedBox(
                                      width: 20,
                                      height: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: Colors.black,
                                      ),
                                    )
                                  : Text(
                                      'Sign In',
                                      style: GoogleFonts.montserrat(
                                        fontSize: 14,
                                        color: Colors.black,
                                      ),
                                    ),
                            ),
                          ),
                          const SizedBox(height: 20),
                          Text(
                            'Need an account? Contact your administrator.',
                            textAlign: TextAlign.center,
                            style: GoogleFonts.montserrat(
                              fontSize: 14,
                              color: _kSubtitleLight,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Solid black backdrop with the hollow (outline-only) Q-Auto mark pattern
/// bleeding off the bottom-right corner, matching the design system's
/// dark-screen background treatment.
class _LoginBackground extends StatelessWidget {
  const _LoginBackground();

  @override
  Widget build(BuildContext context) {
    final logoWidth = MediaQuery.of(context).size.width * 2;
    return Container(
      color: Colors.black,
      child: Stack(
        clipBehavior: Clip.hardEdge,
        children: [
          Positioned(
            top: -200,
            right: -550,
            child: Opacity(
              opacity: 0.7,
              child: SizedBox(
                width: logoWidth,
                height: logoWidth / 1.489,
                child: SvgPicture.asset(
                  'assets/Login Background Pattern.svg',
                  fit: BoxFit.contain,
                  alignment: Alignment.topRight,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
