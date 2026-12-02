import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../services/image_upload_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/due_date.dart';
import '../../utils/network_utils.dart';
import '../../widgets/handover_widgets.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/signature_capture_field.dart';

/// Takes an item back: who returned it, their signature (optional, since
/// items are sometimes found rather than handed back) and notes. Pops with
/// `true` once the check-in is saved.
class CheckInScreen extends StatefulWidget {
  const CheckInScreen({super.key, required this.item});

  final InventoryItem item;

  /// Opens the form and resolves to true when the item was checked in.
  static Future<bool> open(BuildContext context, InventoryItem item) async {
    final result = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => CheckInScreen(item: item)),
    );
    return result == true;
  }

  @override
  State<CheckInScreen> createState() => _CheckInScreenState();
}

class _CheckInScreenState extends State<CheckInScreen> {
  final _otherNameController = TextEditingController();
  final _notesController = TextEditingController();

  late bool _someoneElse;
  Uint8List? _signature;
  bool _saving = false;

  String? get _holderName {
    final name = widget.item.checkedOutToName?.trim() ?? '';
    return name.isEmpty ? null : name;
  }

  /// Name of the person handing the item back, if known.
  String? get _returnerName {
    if (_someoneElse) {
      final typed = _otherNameController.text.trim();
      return typed.isEmpty ? null : typed;
    }
    return _holderName;
  }

  /// "Someone other than <holder>" was switched on but nobody is named yet.
  /// Saving like that would record the return under the holder's name.
  bool get _returnerNameMissing =>
      _holderName != null &&
      _someoneElse &&
      _otherNameController.text.trim().isEmpty;

  bool get _canSubmit => !_saving && !_returnerNameMissing;

  @override
  void initState() {
    super.initState();
    // With no recorded holder there is nobody to default to.
    _someoneElse = _holderName == null;
  }

  @override
  void dispose() {
    _otherNameController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_canSubmit) return;
    final messenger = ScaffoldMessenger.of(context);
    final history = context.read<HistoryService>();
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Please sign in to check in items')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      if (!await NetworkUtils.hasInternetConnection()) {
        messenger.showSnackBar(const SnackBar(
          content: Text('You are offline. Nothing was saved; try again when '
              'you are back online.'),
        ));
        return;
      }
      String? signatureUrl;
      final signature = _signature;
      if (signature != null) {
        signatureUrl = await ImageUploadService().uploadBytes(
          'signatures/${widget.item.id}/checkin_'
          '${DateTime.now().millisecondsSinceEpoch}.png',
          signature,
          contentType: ImageUploadService.pngContentType,
        );
      }
      final notes = _notesController.text.trim();
      await history.recordCheckIn(
        widget.item.id,
        user.uid,
        notes: notes.isEmpty ? null : notes,
        signatureUrl: signatureUrl,
        returnedByName: _returnerName,
      );
      messenger.showSnackBar(const SnackBar(content: Text('Item checked in')));
      // Only this form is closed, and only if it is still the one on
      // screen; popping a captured navigator after the form had gone would
      // close the item page underneath instead.
      if (mounted) Navigator.of(context).pop(true);
    } on ItemStateException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } catch (e) {
      messenger.showSnackBar(SnackBar(
        content: Text(NetworkUtils.isNetworkError(e)
            ? 'Connection lost. Nothing was saved; please try again.'
            : 'Could not check in. Nothing was saved; please try again.'),
      ));
      debugPrint('Check-in failed: $e');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Leaving is blocked while the save is in flight: the system or browser
    // back button would otherwise close the form mid-save.
    return PopScope(canPop: !_saving, child: _buildForm(context));
  }

  Widget _buildForm(BuildContext context) {
    final theme = Theme.of(context);
    final holder = _holderName;

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            HandoverHeader(enabled: !_saving),
            Expanded(
              // A short, fixed form: built in full (not lazily) so every
              // field exists as soon as the screen opens.
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(22, 22, 22, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Return',
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    if (holder == null)
                      const HandoverHeadline(strong: 'Check this item in')
                    else
                      HandoverHeadline(lead: 'Check in from', strong: holder),
                    const SizedBox(height: 20),
                    _ReturnSummary(item: widget.item, holder: holder),
                    const SizedBox(height: 22),
                    const HandoverLabel('Returned by'),
                    const SizedBox(height: 10),
                    if (holder != null)
                      PorcelainCard(
                        padding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Someone other than $holder',
                                style: theme.textTheme.titleSmall,
                              ),
                            ),
                            Switch(
                              value: _someoneElse,
                              onChanged: _saving
                                  ? null
                                  : (value) => setState(() {
                                        _someoneElse = value;
                                        // A different person signs for
                                        // themselves.
                                        _signature = null;
                                      }),
                            ),
                          ],
                        ),
                      ),
                    if (_someoneElse) ...[
                      if (holder != null) const SizedBox(height: 10),
                      PorcelainPillField(
                        controller: _otherNameController,
                        hintText:
                            holder == null ? 'Name (optional)' : 'Full name',
                        icon: Icons.person_outline_rounded,
                        enabled: !_saving,
                        textCapitalization: TextCapitalization.words,
                        onChanged: (_) => setState(() => _signature = null),
                      ),
                      if (_returnerNameMissing)
                        const Padding(
                          padding: EdgeInsets.only(top: 8, left: 2, right: 2),
                          child: HandoverHint(
                            'Enter the name of the person returning the '
                            'item, or switch this off.',
                          ),
                        ),
                    ],
                    const SizedBox(height: 22),
                    SignatureCaptureField(
                      signature: _signature,
                      signerName: _returnerName,
                      enabled: !_saving,
                      onChanged: (bytes) => setState(() => _signature = bytes),
                    ),
                    const SizedBox(height: 12),
                    const Padding(
                      padding: EdgeInsets.symmetric(horizontal: 2),
                      child: HandoverHint(
                        'Optional. The person returning the item signs to '
                        'confirm the hand-back.',
                      ),
                    ),
                    const SizedBox(height: 22),
                    const HandoverLabel('Notes (optional)'),
                    const SizedBox(height: 10),
                    PorcelainNotesField(
                      controller: _notesController,
                      enabled: !_saving,
                      hintText: 'Condition on return, anything missing…',
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: HandoverSubmitBar(
        active: _canSubmit,
        child: FilledButton.icon(
          onPressed: _canSubmit ? _submit : null,
          style: handoverSubmitStyle(),
          icon: _saving
              ? const HandoverButtonSpinner()
              : const Icon(Icons.check_rounded),
          label: Text(_saving ? 'Saving…' : 'Check in'),
        ),
      ),
    );
  }
}

/// The item and who has it: two rows on one card. The custody row turns to
/// a solid black pill when the return is late.
class _ReturnSummary extends StatelessWidget {
  const _ReturnSummary({required this.item, required this.holder});

  final InventoryItem item;
  final String? holder;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final now = DateTime.now();
    final due = item.dueBackAt;
    final overdue = item.isOverdueAt(now);
    final holder = this.holder;
    final since = item.checkedOutAt;

    Widget texts(String title, String detail) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.titleSmall?.copyWith(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.2,
            ),
          ),
          if (detail.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              detail,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall
                  ?.copyWith(color: AppTheme.lightTextSecondary),
            ),
          ],
        ],
      );
    }

    return PorcelainCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 4),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Row(
              children: [
                const HandoverIconTile(icon: Icons.inventory_2_outlined),
                const SizedBox(width: 12),
                Expanded(child: texts(item.name, item.assetId)),
              ],
            ),
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Row(
              children: [
                if (holder == null)
                  const HandoverIconTile(icon: Icons.person_outline_rounded)
                else
                  PorcelainAvatar(name: holder, size: 44, solid: true),
                const SizedBox(width: 12),
                Expanded(
                  child: texts(
                    holder == null ? 'Checked out' : 'With $holder',
                    since != null
                        ? 'Since ${formatShortDate(since)}'
                        : (holder == null ? 'Holder not recorded' : ''),
                  ),
                ),
                if (due != null) ...[
                  const SizedBox(width: 8),
                  PorcelainPill(
                    DueDate.label(due, now),
                    tone: overdue
                        ? PorcelainPillTone.solid
                        : PorcelainPillTone.soft,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
