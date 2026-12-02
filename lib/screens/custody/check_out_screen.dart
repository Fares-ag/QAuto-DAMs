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

enum _DueChoice { none, today, tomorrow, week, custom }

/// Hands an item over to a staff member: who takes it, when it is due back,
/// and their signature. Pops with `true` once the check-out is saved.
class CheckOutScreen extends StatefulWidget {
  const CheckOutScreen({super.key, required this.item});

  final InventoryItem item;

  /// Opens the form and resolves to true when the item was checked out.
  static Future<bool> open(BuildContext context, InventoryItem item) async {
    final result = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => CheckOutScreen(item: item)),
    );
    return result == true;
  }

  @override
  State<CheckOutScreen> createState() => _CheckOutScreenState();
}

class _CheckOutScreenState extends State<CheckOutScreen> {
  static const _maxVisibleStaff = 8;

  late Future<List<StaffMember>> _staffFuture;
  final _searchController = TextEditingController();
  final _otherNameController = TextEditingController();
  final _notesController = TextEditingController();

  StaffMember? _selectedStaff;
  bool _notListed = false;
  _DueChoice _dueChoice = _DueChoice.none;
  DateTime? _customDue;

  /// True once the operator has made a due-date choice (even "No date"), so
  /// the progress dots only count that step when it was looked at.
  bool _dueTouched = false;
  Uint8List? _signature;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _staffFuture = context.read<StaffService>().listStaff();
  }

  @override
  void dispose() {
    _searchController.dispose();
    _otherNameController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  CheckoutParty? get _party {
    if (_notListed) {
      final name = _otherNameController.text.trim();
      return name.isEmpty ? null : CheckoutParty(name: name);
    }
    final staff = _selectedStaff;
    return staff == null ? null : CheckoutParty.staff(staff);
  }

  DateTime? get _dueBackAt {
    final now = DateTime.now();
    switch (_dueChoice) {
      case _DueChoice.none:
        return null;
      case _DueChoice.today:
        return DueDate.endOfDay(now);
      case _DueChoice.tomorrow:
        return DueDate.endOfDay(now.add(const Duration(days: 1)));
      case _DueChoice.week:
        return DueDate.endOfDay(now.add(const Duration(days: 7)));
      case _DueChoice.custom:
        return _customDue == null ? null : DueDate.endOfDay(_customDue!);
    }
  }

  bool get _canSubmit => !_saving && _party != null && _signature != null;

  // Progress through the three parts: who, due date, signature.
  bool get _whoDone => _party != null;
  bool get _dueDone => _whoDone && (_dueTouched || _signature != null);
  bool get _signDone => _whoDone && _signature != null;

  String get _progressLabel {
    if (_signDone) return 'Hand-over · ready to confirm';
    final step = !_whoDone ? 1 : (!_dueDone ? 2 : 3);
    return 'Hand-over · step $step of 3';
  }

  void _retryStaff() {
    setState(() {
      _staffFuture = context.read<StaffService>().listStaff();
    });
  }

  /// A new person must sign for themselves, so changing who takes the item
  /// throws away any signature already captured.
  void _selectStaff(StaffMember? staff) {
    setState(() {
      _selectedStaff = staff;
      _signature = null;
      _searchController.clear();
    });
  }

  void _chooseDue(_DueChoice choice) {
    setState(() {
      _dueChoice = choice;
      _dueTouched = true;
    });
  }

  Future<void> _pickCustomDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _customDue ?? now.add(const Duration(days: 1)),
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: DateTime(now.year + 5, now.month, now.day),
      helpText: 'Due back on',
    );
    if (picked != null && mounted) {
      setState(() {
        _customDue = picked;
        _dueChoice = _DueChoice.custom;
        _dueTouched = true;
      });
    }
  }

  Future<void> _submit() async {
    final party = _party;
    final signature = _signature;
    if (party == null || signature == null) return;

    final messenger = ScaffoldMessenger.of(context);
    final history = context.read<HistoryService>();
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      messenger.showSnackBar(
        const SnackBar(content: Text('Please sign in to check out items')),
      );
      return;
    }

    setState(() => _saving = true);
    try {
      if (!await NetworkUtils.hasInternetConnection()) {
        messenger.showSnackBar(const SnackBar(
          content: Text('You are offline. A signed hand-over needs a '
              'connection. Nothing was saved; try again when you are back '
              'online.'),
        ));
        return;
      }
      final signatureUrl = await ImageUploadService().uploadBytes(
        'signatures/${widget.item.id}/checkout_'
        '${DateTime.now().millisecondsSinceEpoch}.png',
        signature,
        contentType: ImageUploadService.pngContentType,
      );
      final notes = _notesController.text.trim();
      await history.recordCheckOut(
        widget.item.id,
        user.uid,
        notes: notes.isEmpty ? null : notes,
        signatureUrl: signatureUrl,
        to: party,
        dueBackAt: _dueBackAt,
      );
      messenger.showSnackBar(
        SnackBar(content: Text('Checked out to ${party.name}')),
      );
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
            : 'Could not check out. Nothing was saved; please try again.'),
      ));
      debugPrint('Check-out failed: $e');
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
    final party = _party;

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            HandoverHeader(
              steps: [_whoDone, _dueDone, _signDone],
              enabled: !_saving,
            ),
            Expanded(
              // A short, fixed form: built in full (not lazily) so every
              // field exists as soon as the screen opens.
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(22, 22, 22, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      _progressLabel,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    if (party == null)
                      const HandoverHeadline(strong: 'Who is taking it?')
                    else
                      HandoverHeadline(
                        lead: 'Hand the phone to',
                        strong: party.name,
                      ),
                    const SizedBox(height: 20),
                    _ItemSummary(item: widget.item),
                    const SizedBox(height: 22),
                    const HandoverLabel('Hand over to'),
                    const SizedBox(height: 10),
                    _buildRecipient(theme),
                    const SizedBox(height: 22),
                    const HandoverLabel('Due back'),
                    const SizedBox(height: 10),
                    _buildDueChips(),
                    const SizedBox(height: 22),
                    SignatureCaptureField(
                      signature: _signature,
                      signerName: party?.name,
                      enabled: party != null && !_saving,
                      onChanged: (bytes) => setState(() => _signature = bytes),
                    ),
                    const SizedBox(height: 12),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      child: HandoverHint(
                        party == null
                            ? 'Choose who is taking the item first.'
                            : 'By signing, ${party.name} confirms the item '
                                'was received in working condition.',
                      ),
                    ),
                    const SizedBox(height: 22),
                    const HandoverLabel('Notes (optional)'),
                    const SizedBox(height: 10),
                    PorcelainNotesField(
                      controller: _notesController,
                      enabled: !_saving,
                      hintText: 'Condition, accessories handed over…',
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
          label: Text(
            _saving
                ? 'Saving…'
                : party == null
                    ? 'Check out'
                    : 'Check out to ${party.name}',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ),
    );
  }

  Widget _buildRecipient(ThemeData theme) {
    if (_notListed) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          PorcelainPillField(
            controller: _otherNameController,
            hintText: 'Full name',
            icon: Icons.person_outline_rounded,
            enabled: !_saving,
            autofocus: true,
            textCapitalization: TextCapitalization.words,
            // A different name needs a fresh signature.
            onChanged: (_) => setState(() => _signature = null),
          ),
          const SizedBox(height: 4),
          TextButton.icon(
            onPressed: _saving
                ? null
                : () => setState(() {
                      _notListed = false;
                      _otherNameController.clear();
                      _signature = null;
                    }),
            icon: const Icon(Icons.list_alt_rounded, size: 18),
            label: const Text('Choose from the staff list'),
          ),
        ],
      );
    }

    final selected = _selectedStaff;
    if (selected != null) {
      return PorcelainCard(
        padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
        child: Row(
          children: [
            PorcelainAvatar(name: selected.displayName, solid: true),
            const SizedBox(width: 12),
            Expanded(
              child: _NameAndDetail(
                name: selected.displayName,
                detail: selected.email,
              ),
            ),
            TextButton(
              onPressed: _saving ? null : () => _selectStaff(null),
              child: const Text('Change'),
            ),
          ],
        ),
      );
    }

    return FutureBuilder<List<StaffMember>>(
      future: _staffFuture,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator()),
          );
        }
        if (snapshot.hasError) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Could not load the staff list.',
                  style: theme.textTheme.bodyMedium
                      ?.copyWith(color: theme.colorScheme.error)),
              Wrap(
                spacing: 8,
                children: [
                  TextButton.icon(
                    onPressed: _retryStaff,
                    icon: const Icon(Icons.refresh, size: 18),
                    label: const Text('Retry'),
                  ),
                  _notListedButton(),
                ],
              ),
            ],
          );
        }

        final staff = snapshot.data ?? const <StaffMember>[];
        final query = _searchController.text.trim().toLowerCase();
        final matches = query.isEmpty
            ? staff
            : staff
                .where((s) =>
                    s.displayName.toLowerCase().contains(query) ||
                    s.email.toLowerCase().contains(query))
                .toList();
        final visible = matches.take(_maxVisibleStaff).toList();
        final hidden = matches.length - visible.length;

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (staff.isNotEmpty)
              PorcelainPillField(
                controller: _searchController,
                hintText: 'Search staff by name',
                icon: Icons.search_rounded,
                onChanged: (_) => setState(() {}),
              ),
            if (staff.isEmpty)
              Text(
                'No staff have been added yet. An admin can add them in '
                'Staff Management, or type the person’s name below.',
                style: theme.textTheme.bodyMedium,
              )
            else if (matches.isEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: Text(
                    'No staff match "${_searchController.text.trim()}".',
                    style: theme.textTheme.bodyMedium),
              ),
            if (visible.isNotEmpty) ...[
              const SizedBox(height: 10),
              PorcelainCard(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    for (var i = 0; i < visible.length; i++) ...[
                      if (i > 0)
                        const Divider(height: 1, indent: 68, endIndent: 16),
                      _StaffRow(
                        staff: visible[i],
                        onTap: () => _selectStaff(visible[i]),
                      ),
                    ],
                  ],
                ),
              ),
            ],
            if (hidden > 0)
              Padding(
                padding: const EdgeInsets.only(top: 10, left: 2),
                child: HandoverHint(
                    '$hidden more. Type a name to narrow the list.'),
              ),
            const SizedBox(height: 4),
            _notListedButton(),
          ],
        );
      },
    );
  }

  Widget _notListedButton() {
    return TextButton.icon(
      onPressed: _saving
          ? null
          : () => setState(() {
                _notListed = true;
                _selectedStaff = null;
                _signature = null;
              }),
      icon: const Icon(Icons.person_add_alt_1_outlined, size: 18),
      label: const Text('Someone not in the list'),
    );
  }

  Widget _buildDueChips() {
    Widget chip(_DueChoice choice, String label) {
      return HandoverChoicePill(
        label: label,
        selected: _dueChoice == choice,
        onTap: _saving ? null : () => _chooseDue(choice),
      );
    }

    final custom = _customDue;
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        chip(_DueChoice.none, 'No date'),
        chip(_DueChoice.today, 'Today'),
        chip(_DueChoice.tomorrow, 'Tomorrow'),
        chip(_DueChoice.week, 'In 1 week'),
        HandoverChoicePill(
          icon: Icons.event_rounded,
          label: _dueChoice == _DueChoice.custom && custom != null
              ? formatShortDate(custom)
              : 'Pick a date',
          selected: _dueChoice == _DueChoice.custom,
          onTap: _saving ? null : _pickCustomDate,
        ),
      ],
    );
  }
}

/// The item being handed over: icon tile, name and asset ID on a white card.
class _ItemSummary extends StatelessWidget {
  const _ItemSummary({required this.item});

  final InventoryItem item;

  @override
  Widget build(BuildContext context) {
    return PorcelainCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(
        children: [
          const HandoverIconTile(icon: Icons.inventory_2_outlined),
          const SizedBox(width: 12),
          Expanded(
            child: _NameAndDetail(name: item.name, detail: item.assetId),
          ),
        ],
      ),
    );
  }
}

/// Bold name over a grey detail line; both truncate rather than wrap.
class _NameAndDetail extends StatelessWidget {
  const _NameAndDetail({required this.name, required this.detail});

  final String name;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          name,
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
}

class _StaffRow extends StatelessWidget {
  const _StaffRow({required this.staff, required this.onTap});

  final StaffMember staff;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 64),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            children: [
              PorcelainAvatar(name: staff.displayName),
              const SizedBox(width: 12),
              Expanded(
                child: _NameAndDetail(
                  name: staff.displayName,
                  detail: staff.email,
                ),
              ),
              const Icon(Icons.chevron_right_rounded,
                  size: 20, color: AppTheme.lightTextTertiary),
            ],
          ),
        ),
      ),
    );
  }
}
