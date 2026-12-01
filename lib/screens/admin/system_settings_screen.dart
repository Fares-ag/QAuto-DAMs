import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../widgets/admin_porcelain.dart';
import '../../widgets/permission_guard.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/skeleton_list.dart';

class SystemSettingsScreen extends StatefulWidget {
  const SystemSettingsScreen({super.key});

  @override
  State<SystemSettingsScreen> createState() => _SystemSettingsScreenState();
}

class _SystemSettingsScreenState extends State<SystemSettingsScreen> {
  SystemSettings? _settings;
  bool _loading = true;
  String? _error;

  final TextEditingController _companyCtrl = TextEditingController();
  final TextEditingController _timezoneCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _companyCtrl.dispose();
    _timezoneCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final svc = context.read<SystemSettingsService>();
      final s = await svc.fetchSettings();
      if (!mounted) return;
      setState(() {
        _settings = s;
        _companyCtrl.text = s?.companyName ?? '';
        _timezoneCtrl.text = s?.defaultTimezone ?? '';
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() { _error = e.toString(); _loading = false; });
    }
  }

  Future<void> _save() async {
    final svc = context.read<SystemSettingsService>();
    final newSettings = SystemSettings(
      id: _settings?.id ?? 'config',
      companyName: _companyCtrl.text.trim(),
      defaultTimezone: _timezoneCtrl.text.trim(),
    );
    await svc.updateSettings(newSettings);
    if (!mounted) return;
    await _load();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Settings saved')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final error = _error;
    Widget body;
    if (_loading) {
      body = Padding(
        padding: adminListPadding(context),
        child: const SkeletonList(itemCount: 3, itemHeight: 64),
      );
    } else if (error != null) {
      body = AdminMessage(
        icon: Icons.wifi_off_rounded,
        title: 'Could not load settings',
        message: 'Error: $error',
        action: AdminPrimaryButton(
          label: 'Try again',
          icon: Icons.refresh_rounded,
          onPressed: _load,
        ),
      );
    } else {
      body = ListView(
        padding: adminListPadding(context),
        children: [
          PorcelainCard(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AdminField(
                  label: 'Company name',
                  child: TextField(
                    controller: _companyCtrl,
                    textCapitalization: TextCapitalization.words,
                    decoration: adminFieldDecoration(),
                  ),
                ),
                const SizedBox(height: 16),
                AdminField(
                  label: 'Default timezone',
                  child: TextField(
                    controller: _timezoneCtrl,
                    decoration: adminFieldDecoration(
                        hintText: 'For example, UTC or GMT+3'),
                  ),
                ),
                const SizedBox(height: 22),
                Align(
                  alignment: Alignment.centerLeft,
                  child: AdminPrimaryButton(
                    label: 'Save settings',
                    icon: Icons.check_rounded,
                    onPressed: _save,
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    }

    return AdminPage(
      title: 'Settings',
      eyebrow: 'System',
      maxWidth: 640,
      body: AdminOnly(showError: true, child: body),
    );
  }
}
