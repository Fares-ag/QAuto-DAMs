import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:cloud_firestore/cloud_firestore.dart' show Timestamp;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:provider/provider.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../models/firestore_models.dart';
import '../../models/item_status.dart';
import '../../providers/permission_providers.dart';
import '../../services/firebase_services.dart';
import '../../services/name_directory.dart';
import '../../services/qr_download_service.dart';
import '../../services/qr_generation_service.dart';
import '../../theme/app_theme.dart';
import '../../utils/date_formatter.dart';
import '../../widgets/comments_section.dart';
import '../../widgets/confirmation_dialog.dart';
import '../../widgets/custody_card.dart';
import '../../widgets/issues_section.dart';
import '../../widgets/image_upload_widget.dart';
import '../../widgets/item_action_dialogs.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/transaction_history_section.dart';
import '../../services/permission_service.dart';
import '../../services/offline_queue_service.dart';
import '../../utils/network_utils.dart';
import 'package:firebase_auth/firebase_auth.dart';
import '../custody/check_in_screen.dart';
import '../custody/check_out_screen.dart';
import 'edit_item_screen.dart';
import 'finance_edit_item_screen.dart';

class ItemDetailScreen extends ConsumerStatefulWidget {
  const ItemDetailScreen({super.key, required this.item});

  final InventoryItem item;

  @override
  ConsumerState<ItemDetailScreen> createState() => _ItemDetailScreenState();
}

class _ItemDetailScreenState extends ConsumerState<ItemDetailScreen> {
  late InventoryItem _item;
  StreamSubscription<InventoryItem?>? _itemSubscription;

  /// Set once this screen is closing because the item is gone, so a second
  /// "deleted" event cannot pop the route underneath it.
  bool _closing = false;

  /// 0 = Overview, 1 = Details, 2 = Activity.
  int _tab = 0;

  /// Names for the ids the item stores; until loaded, the stored values show.
  NameDirectory _names = NameDirectory.empty;

  final GlobalKey<IssuesSectionState> _issuesKey =
      GlobalKey<IssuesSectionState>();

  @override
  void initState() {
    super.initState();
    _item = widget.item;
    unawaited(_loadNames());
    // Keep the page live: a check-out, an edit or a status change made here
    // or on another device shows up without reopening the item.
    _itemSubscription =
        context.read<CatalogService>().watchItem(widget.item.id).listen(
      (fresh) {
        if (!mounted || _closing) return;
        if (fresh == null) {
          _closing = true;
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('This item was deleted.')),
          );
          Navigator.of(context).pop(true);
          return;
        }
        setState(() => _item = fresh);
      },
      onError: (Object e) {
        // Not fatal: the page keeps the last data it had.
        debugPrint('Live item updates stopped: $e');
      },
    );
  }

  Future<void> _loadNames() async {
    final names = await NameDirectory.load(
      catalog: context.read<CatalogService>(),
      departments: context.read<DepartmentService>(),
      staff: context.read<StaffService>(),
    );
    if (mounted) setState(() => _names = names);
  }

  @override
  void dispose() {
    _itemSubscription?.cancel();
    super.dispose();
  }

  /// Opens the financial form (price, current value, SAP codes). Admins used
  /// to be sent to the general edit form, which has none of those fields.
  Future<void> _handleFinancialEdit(BuildContext context) async {
    final result = await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => FinanceEditItemScreen(item: _item),
      ),
    );
    if (result == true && mounted) {
      await _reloadItemFromServer();
    }
  }

  Future<void> _reloadItemFromServer() async {
    try {
      final catalog = context.read<CatalogService>();
      final fresh = await catalog.getItem(_item.id);
      if (fresh != null && mounted) {
        setState(() => _item = fresh);
      }
    } catch (_) {}
  }

  Future<void> _handleEdit(BuildContext context) async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;

    final permissionService = context.read<PermissionService>();
    final isFinance = await permissionService.isFinance(user.uid);
    final isAdmin = await permissionService.isAdmin(user.uid);

    if (!context.mounted) return;
    // The page is live, so a saved edit shows here straight away: stay on
    // the item instead of dropping the user back on the list.
    final result = await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => isFinance && !isAdmin
            ? FinanceEditItemScreen(item: _item)
            : EditItemScreen(item: _item),
      ),
    );
    if (result == true && mounted) {
      await _reloadItemFromServer();
    }
  }

  Future<void> _handleDelete(BuildContext context) async {
    final confirmed = await ConfirmationDialog.showDelete(
      context,
      itemName: _item.name,
    );
    if (confirmed && context.mounted) {
      try {
        final catalog = context.read<CatalogService>();
        final queue = context.read<OfflineQueueService>();
        final online = await NetworkUtils.hasInternetConnection();
        // This screen closes itself below; stop the live
        // listener from also reacting to the deletion.
        _closing = true;
        await catalog.deleteItem(_item.id);
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                online || queue.queuedCount == 0
                    ? 'Item deleted'
                    : 'Offline: delete queued to sync',
              ),
            ),
          );
          Navigator.of(context).pop();
        }
      } catch (e) {
        _closing = false;
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Error deleting item: $e')),
          );
        }
      }
    }
  }

  /// Opens the "Report issue" form. The issues list only exists while the
  /// Activity tab is showing, so switch to it first.
  Future<void> _reportIssue() async {
    if (_tab != 2) setState(() => _tab = 2);
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted) return;
    await _issuesKey.currentState?.reportIssue();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    // Single Riverpod call replaces 3 separate FutureBuilders.
    // The result is cached for the session — no re-fire on rebuild.
    final permsAsync = ref.watch(itemPermissionsProvider(_item.id));

    final canEdit = permsAsync.valueOrNull?.canEdit ?? false;
    final canDelete = permsAsync.valueOrNull?.canDelete ?? false;
    final canEditFinancial = permsAsync.valueOrNull?.canEditFinancial ?? false;

    final topInset = MediaQuery.paddingOf(context).top;

    final List<Widget> sections;
    switch (_tab) {
      case 1:
        sections =
            _detailSections(context, theme, canEditFinancial, canEdit);
      case 2:
        sections = _activitySections(context, theme, canEditFinancial);
      default:
        sections =
            _overviewSections(context, theme, canEditFinancial, canEdit);
    }

    return Scaffold(
      body: Stack(
        children: [
          ListView(
            padding: EdgeInsets.zero,
            children: [
              _ItemHero(item: _item, topInset: topInset),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _ItemHeading(item: _item, names: _names),
                    const SizedBox(height: 18),
                    CustodyCard(item: _item),
                    const SizedBox(height: 12),
                    _KeyFacts(item: _item, names: _names),
                    const SizedBox(height: 20),
                    _SegmentedTabs(
                      labels: const ['Overview', 'Details', 'Activity'],
                      index: _tab,
                      onChanged: (i) => setState(() => _tab = i),
                    ),
                    const SizedBox(height: 16),
                    ...sections,
                  ],
                ),
              ),
            ],
          ),
          // Header buttons stay put while the page scrolls underneath.
          Positioned(
            top: topInset + 12,
            left: 16,
            right: 16,
            child: Row(
              children: [
                PorcelainIconButton(
                  icon: Icons.arrow_back_rounded,
                  tooltip: 'Back',
                  onPressed: () => Navigator.of(context).maybePop(),
                ),
                const Spacer(),
                if (permsAsync.isLoading)
                  const SizedBox(
                    width: 44,
                    height: 44,
                    child: Center(
                      child: SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                    ),
                  )
                else ...[
                  if (canEdit)
                    PorcelainIconButton(
                      icon: Icons.edit_outlined,
                      tooltip: 'Edit Item',
                      onPressed: () => _handleEdit(context),
                    ),
                  if (canEdit && canDelete) const SizedBox(width: 8),
                  if (canDelete)
                    PorcelainIconButton(
                      icon: Icons.delete_outline_rounded,
                      tooltip: 'Delete Item',
                      onPressed: () => _handleDelete(context),
                    ),
                ],
              ],
            ),
          ),
        ],
      ),
      bottomNavigationBar: canEdit
          ? _ActionBar(item: _item, onReportIssue: _reportIssue)
          : null,
    );
  }

  /// Photo, label, condition and upkeep: what an operator needs day to day.
  ///
  /// The buttons that change the item are shown only with [canEdit]: the
  /// rules refuse those writes for anyone else.
  List<Widget> _overviewSections(
    BuildContext context,
    ThemeData theme,
    bool canEditFinancial,
    bool canEdit,
  ) {
    return [
      _SectionCard(
        title: 'Item Image',
        child: ImageUploadWidget(
          itemId: _item.id,
          currentImageUrl: _item.thumbnailUrl,
          readOnly: !canEdit,
          // The page listens for changes, so the new photo appears by itself.
          onImageUploaded: (_) => _reloadItemFromServer(),
        ),
      ),
      _SectionCard(
        title: 'QR Code',
        child: _QrCodeSection(qrItem: _item, canGenerate: canEdit),
      ),
      _SectionCard(
        title: 'Condition & Status',
        subtitle: 'Current condition and status flags',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _TwoColumnRows(rows: [
              _RowValue('Condition', _valueFrom([_item.customFields?['condition']])),
              _RowValue('Tagged', _item.isTagged != null ? (_item.isTagged! ? 'Yes' : 'No') : (_item.qrCodeUrl != null ? 'Yes' : 'No')),
              _RowValue('Written Off', _item.isWrittenOff != null ? (_item.isWrittenOff! ? 'Yes' : 'No') : _valueFrom([_item.customFields?['isWrittenOff'], _item.customFields?['writtenOff']])),
            ]),
            if (canEdit) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  await ItemActionDialogs.showEditConditionDialog(
                      context, _item);
                  if (!mounted) return;
                  await _reloadItemFromServer();
                },
                icon: const Icon(Icons.edit),
                label: const Text('Edit Condition'),
              ),
            ],
          ],
        ),
      ),
      _SectionCard(
        title: 'Maintenance',
        subtitle: 'Maintenance schedule and history',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _TwoColumnRows(rows: [
              _RowValue(
                  'Last Maintenance',
                  _valueFrom([
                    _dateText(_item.lastMaintenanceDate),
                    _dateText(_item.lastServicedAt),
                    _dateText(_item.customFields?['lastMaintenanceDate']),
                    _dateText(_item.customFields?['lastMaintenance']),
                  ])),
              _RowValue(
                  'Next Maintenance',
                  _valueFrom([
                    _dateText(_item.nextMaintenanceDate),
                    _dateText(_item.customFields?['nextMaintenanceDate']),
                    _dateText(_item.customFields?['nextMaintenance']),
                  ])),
              _RowValue(
                  'Maintenance Schedule',
                  _valueFrom([_item.maintenanceSchedule, _item.customFields?['maintenanceSchedule']])),
            ]),
            if (canEdit) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  await ItemActionDialogs.showMaintenanceDialog(context, _item);
                  if (!mounted) return;
                  await _reloadItemFromServer();
                },
                icon: const Icon(Icons.build),
                label: const Text('Schedule Maintenance'),
              ),
            ],
          ],
        ),
      ),
      _SectionCard(
        title: 'Warranty Information',
        subtitle: 'View and manage warranty details',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _TwoColumnRows(rows: [
              _RowValue(
                  'Warranty',
                  _valueFrom([_item.warranty, _item.customFields?['warranty']])),
              _RowValue(
                  'Warranty Provider',
                  _item.customFields?['warrantyProvider']?.toString() ??
                      'N/A'),
              _RowValue(
                  'Expires On',
                  _valueFrom([
                    _dateText(_item.warrantyExpiry),
                    _dateText(_item.customFields?['warrantyExpiry']),
                  ])),
            ]),
            if (canEdit) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  await ItemActionDialogs.showWarrantyDialog(context, _item);
                  if (!mounted) return;
                  await _reloadItemFromServer();
                },
                icon: const Icon(Icons.edit_calendar),
                label: const Text('Set/Update Warranty'),
              ),
            ],
          ],
        ),
      ),
      _SectionCard(
        title: 'Reminders',
        subtitle: 'Scheduled reminders for this item',
        child: _RemindersSection(
          invItem: _item,
          canAdd: canEdit,
          onChanged: _reloadItemFromServer,
        ),
      ),
    ];
  }

  /// Identification, organisation, specifications and finance records.
  List<Widget> _detailSections(
    BuildContext context,
    ThemeData theme,
    bool canEditFinancial,
    bool canEdit,
  ) {
    return [
      _SectionCard(
        title: 'Basic Information',
        subtitle: 'Item identification and classification',
        child: _TwoColumnRows(rows: [
          _RowValue('Asset ID', _item.assetId),
          _RowValue('Asset Number', _valueFrom([_item.assetNumber])),
          _RowValue('Category',
              _valueFrom([_names.category(_item.categoryId)])),
          _RowValue('Item Type', _valueFrom([_item.itemType, _item.customFields?['itemType']])),
          _RowValue('Asset Type', _valueFrom([_item.assetType, _item.customFields?['assetType']])),
          _RowValue('Status',
              _item.status == null ? 'N/A' : ItemStatus.label(_item.status)),
          _RowValue('Available', _item.isAvailable != null ? (_item.isAvailable! ? 'Yes' : 'No') : 'N/A'),
          _RowValue('Company', _valueFrom([_item.company, _item.customFields?['company']])),
        ]),
      ),
      _SectionCard(
        title: 'Department & Location',
        subtitle: 'Organizational assignment',
        child: _TwoColumnRows(rows: [
          _RowValue('Department',
              _valueFrom([_names.department(_item.departmentId)])),
          _RowValue('Sub Department', _valueFrom([_item.subDepartment, _item.customFields?['subDepartment']])),
          _RowValue(
              'Location',
              _valueFrom([
                _names.location(_item.locationId),
                _item.customFields?['location'],
              ])),
          _RowValue(
              'Assigned To',
              _valueFrom([
                _names.assignee(_item.assignedTo),
                _item.customFields?['assignedStaff'],
              ])),
          _RowValue('Owner', _valueFrom([_item.owner, _item.customFields?['owner']])),
        ]),
      ),
      _SectionCard(
        title: 'Technical Specifications',
        subtitle: 'Technical details and specifications',
        child: _TwoColumnRows(rows: [
          _RowValue('Model Code', _valueFrom([_item.modelCode, _item.customFields?['modelCode']])),
          _RowValue('Model Description', _valueFrom([_item.modelDesc, _item.customFields?['modelDesc']])),
          _RowValue('Model Year', _valueFrom([_item.modelYear, _item.customFields?['modelYear']])),
          _RowValue('Serial Number', _valueFrom([_item.serialNumber, _item.customFields?['serialNumber']])),
          _RowValue('Variants', _valueFrom([_item.variants, _item.customFields?['variants']])),
        ]),
      ),
      _SectionCard(
        title: 'Vehicle Information',
        subtitle: 'Vehicle-specific details (if applicable)',
        child: _TwoColumnRows(rows: [
          _RowValue('License Plate', _valueFrom([_item.licensePlate, _item.customFields?['licPlate'], _item.customFields?['licensePlate']])),
          _RowValue('Vehicle ID', _valueFrom([_item.vehicleId, _item.customFields?['vehicleIdNumber'], _item.customFields?['vehicleIdNo'], _item.customFields?['vehicleId']])),
          _RowValue('Registration Date', _item.registrationDate != null ? DateFormatter.formatDate(_item.registrationDate) : 'N/A'),
          _RowValue('Mileage', _item.mileage != null ? '${_item.mileage} km' : 'N/A'),
        ]),
      ),
      _SectionCard(
        title: 'Purchase Details',
        subtitle: 'Supplier and purchase information',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _TwoColumnRows(
              rows: [
                _RowValue('Purchase Date',
                    DateFormatter.formatDate(_item.purchaseDate)),
                _RowValue(
                    'Supplier',
                    _valueFrom(
                        [_item.supplier, _item.customFields?['supplier']])),
                _RowValue(
                    'Purchase Price',
                    _valueFrom([
                      _item.purchasePrice,
                      _item.customFields?['purchasePrice']
                    ])),
                _RowValue('Current Value',
                    _item.customFields?['currentValue']?.toString() ?? 'N/A'),
              ],
            ),
            const SizedBox(height: 12),
            if (canEditFinancial)
              OutlinedButton.icon(
                onPressed: () => _handleFinancialEdit(context),
                icon: const Icon(Icons.edit_rounded),
                label: const Text('Edit Financial Information'),
              ),
          ],
        ),
      ),
      _SectionCard(
        title: 'SAP Details',
        subtitle: 'ERP-specific asset metadata',
        child: _TwoColumnRows(
          rows: [
            _RowValue(
                'CoCD',
                _valueFrom([
                  _item.coCd,
                  _item.customFields?['coCd'],
                  _item.customFields?['cocd']
                ])),
            _RowValue(
                'SAP Class',
                _valueFrom(
                    [_item.sapClass, _item.customFields?['sapClass']])),
            _RowValue(
                'Asset Class Desc',
                _valueFrom([
                  _item.assetClassDesc,
                  _item.customFields?['assetClass'],
                  _item.customFields?['assetClassDesc']
                ])),
            _RowValue(
                'APC Account',
                _valueFrom([
                  _item.apcAccount,
                  _item.customFields?['apcAcct'],
                  _item.customFields?['apcAccount']
                ])),
            _RowValue(
                'License Plate',
                _valueFrom([
                  _item.licensePlate,
                  _item.customFields?['licensePlate'],
                  _item.customFields?['licPlate']
                ])),
            _RowValue(
                'Vendor',
                _valueFrom([
                  _item.vendor,
                  _item.supplier,
                  _item.customFields?['vendor'],
                  _item.customFields?['supplier']
                ])),
            _RowValue(
                'Plant',
                _valueFrom([
                  _item.plant,
                  _item.customFields?['plant'],
                  _item.customFields?['plnt']
                ])),
            _RowValue('Owner',
                _valueFrom([_item.owner, _item.customFields?['owner']])),
            _RowValue(
                'Vehicle ID',
                _valueFrom([
                  _item.vehicleId,
                  _item.customFields?['vehicleIdNumber'],
                  _item.customFields?['vehicleId']
                ])),
          ],
        ),
      ),
      _SectionCard(
        title: 'SAP Finance Code',
        subtitle: 'SAP-specific finance/ledger code for this asset',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _valueFrom([_item.customFields?['sapFinanceCode']]),
              style: theme.textTheme.titleMedium,
            ),
            if (canEdit || canEditFinancial) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  final saved =
                      await ItemActionDialogs.showEditSapFinanceCodeDialog(
                          context, _item);
                  if (!mounted) return;
                  if (saved) await _reloadItemFromServer();
                },
                icon: const Icon(Icons.edit_rounded),
                label: const Text('Edit SAP Finance Code'),
              ),
            ],
          ],
        ),
      ),
      _SectionCard(
        title: 'Shelf Life',
        subtitle: 'Shelf life information and expiration',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
                // The text set from "Edit Shelf Life" wins: it is the newer,
                // more specific value ("2 years, 6 months").
                _valueFrom([
                  _item.customFields?['shelfLife'],
                  if (_item.shelfLifeYears != null)
                    '${_item.shelfLifeYears} years',
                  _item.customFields?['shelfLifeYears'],
                ]),
                style: theme.textTheme.titleMedium),
            if (canEdit || canEditFinancial) ...[
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: () async {
                  await ItemActionDialogs.showEditShelfLifeDialog(
                      context, _item);
                  if (!mounted) return;
                  await _reloadItemFromServer();
                },
                icon: const Icon(Icons.edit),
                label: const Text('Edit Shelf Life'),
              ),
            ],
          ],
        ),
      ),
    ];
  }

  /// Issues, comments and the check-out / edit history.
  List<Widget> _activitySections(
    BuildContext context,
    ThemeData theme,
    bool canEditFinancial,
  ) {
    return [
      _SectionCard(
        title: 'Issues',
        subtitle: 'Reported problems for this item',
        child: IssuesSection(key: _issuesKey, itemId: _item.id),
      ),
      _SectionCard(
        title: 'Comments',
        subtitle: 'View and add comments for this item',
        child: CommentsSection(itemId: _item.id),
      ),
      _SectionCard(
        title: 'History',
        subtitle: 'Check-outs, returns, signatures and edits',
        child: TransactionHistorySection(itemId: _item.id),
      ),
    ];
  }

}

/// Photo (or a neutral icon) on a pale block with rounded bottom corners.
class _ItemHero extends StatelessWidget {
  const _ItemHero({required this.item, required this.topInset});

  final InventoryItem item;
  final double topInset;

  bool get _looksLikeVehicle {
    final type = '${item.itemType ?? ''} ${item.assetType ?? ''} '
            '${item.categoryId}'
        .toLowerCase();
    return (item.licensePlate?.isNotEmpty ?? false) ||
        (item.vehicleId?.isNotEmpty ?? false) ||
        type.contains('vehicle') ||
        type.contains('fleet');
  }

  @override
  Widget build(BuildContext context) {
    final url = item.thumbnailUrl;
    final placeholder = Center(
      child: Padding(
        padding: EdgeInsets.only(top: topInset),
        child: Icon(
          _looksLikeVehicle
              ? Icons.directions_car_outlined
              : Icons.inventory_2_outlined,
          size: 96,
          color: const Color(0xFFA1A1AA),
        ),
      ),
    );
    return Container(
      height: 270 + topInset,
      clipBehavior: Clip.antiAlias,
      decoration: const BoxDecoration(
        color: Color(0xFFE9E9EC),
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(40)),
      ),
      child: url == null || url.isEmpty
          ? placeholder
          : CachedNetworkImage(
              imageUrl: url,
              fit: BoxFit.cover,
              width: double.infinity,
              height: double.infinity,
              placeholder: (context, url) => placeholder,
              errorWidget: (context, url, error) => placeholder,
            ),
    );
  }
}

/// Category pill, asset ID, name and where the item belongs.
class _ItemHeading extends StatelessWidget {
  const _ItemHeading({required this.item, required this.names});

  final InventoryItem item;
  final NameDirectory names;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final category =
        _valueFrom([names.category(item.categoryId), item.itemType]);
    final place = [
      names.location(item.locationId),
      names.department(item.departmentId),
    ].where((v) => v.trim().isNotEmpty).map((v) => v.trim()).join(' \u00b7 ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            if (category != 'N/A') ...[
              Flexible(child: PorcelainPill(category)),
              const SizedBox(width: 8),
            ],
            Text(
              item.assetId,
              style: theme.textTheme.bodySmall?.copyWith(
                color: AppTheme.lightTextSecondary,
                fontWeight: FontWeight.w700,
                fontFeatures: const [FontFeature.tabularFigures()],
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Text(
          item.name,
          style: theme.textTheme.headlineLarge
              ?.copyWith(fontSize: 30, height: 1.1, letterSpacing: -1.0),
        ),
        if (place.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            place,
            style: theme.textTheme.bodyMedium?.copyWith(
              color: AppTheme.lightTextSecondary,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ],
    );
  }
}

/// Up to three small stat cards with facts the item really has.
class _KeyFacts extends StatelessWidget {
  const _KeyFacts({required this.item, required this.names});

  final InventoryItem item;
  final NameDirectory names;

  @override
  Widget build(BuildContext context) {
    final facts = <_RowValue>[
      _RowValue('Status', ItemStatus.label(item.status)),
      if (item.locationId?.trim().isNotEmpty ?? false)
        _RowValue('Location', names.location(item.locationId))
      else if (item.departmentId.trim().isNotEmpty)
        _RowValue('Department', names.department(item.departmentId)),
      if (item.nextMaintenanceDate != null)
        _RowValue('Next service',
            DateFormatter.formatDate(item.nextMaintenanceDate)),
      if (item.serialNumber?.trim().isNotEmpty ?? false)
        _RowValue('Serial no.', item.serialNumber!.trim()),
      if (item.mileage != null) _RowValue('Mileage', '${item.mileage} km'),
      if (item.quantity != null) _RowValue('Quantity', '${item.quantity}'),
    ].take(3).toList();

    final theme = Theme.of(context);
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        for (var i = 0; i < facts.length; i++) ...[
          if (i > 0) const SizedBox(width: 10),
          Expanded(
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppTheme.lightSurface,
                borderRadius: BorderRadius.circular(20),
                boxShadow: AppTheme.shadowSm,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    facts[i].value,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleLarge?.copyWith(
                      fontSize: 18,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    facts[i].label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontSize: 12,
                      color: AppTheme.lightTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ],
    );
  }
}

/// White pill holding the section switcher; the current one is solid black.
class _SegmentedTabs extends StatelessWidget {
  const _SegmentedTabs({
    required this.labels,
    required this.index,
    required this.onChanged,
  });

  final List<String> labels;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 52,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(26),
        boxShadow: AppTheme.shadowSm,
      ),
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++)
            Expanded(
              child: Semantics(
                button: true,
                selected: i == index,
                child: Material(
                  color: i == index ? AppTheme.primary : Colors.transparent,
                  borderRadius: BorderRadius.circular(22),
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () => onChanged(i),
                    child: Center(
                      child: Text(
                        labels[i],
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight:
                              i == index ? FontWeight.w800 : FontWeight.w700,
                          color: i == index
                              ? Colors.white
                              : AppTheme.lightTextSecondary,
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

/// The one primary action for the item, pinned to the bottom of the page:
/// check out when it is available, check in when it is out.
class _ActionBar extends StatelessWidget {
  const _ActionBar({required this.item, required this.onReportIssue});

  final InventoryItem item;
  final VoidCallback onReportIssue;

  @override
  Widget build(BuildContext context) {
    final out = item.isCheckedOut;
    final holder = item.checkedOutToName?.trim() ?? '';
    final firstName = holder.split(RegExp(r'\s+')).first;
    final label = !out
        ? 'Check out'
        : firstName.isEmpty
            ? 'Check in'
            : 'Check in from $firstName';

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 16),
        child: Row(
          children: [
            Expanded(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(29),
                  boxShadow: AppTheme.shadowInk,
                ),
                child: FilledButton.icon(
                  onPressed: () => out
                      ? CheckInScreen.open(context, item)
                      : CheckOutScreen.open(context, item),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(58),
                    textStyle: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.w800),
                  ),
                  icon: Icon(
                      out ? Icons.login_rounded : Icons.logout_rounded,
                      size: 20),
                  label: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            DecoratedBox(
              decoration: const BoxDecoration(
                color: AppTheme.lightSurface,
                shape: BoxShape.circle,
                boxShadow: AppTheme.shadowSm,
              ),
              child: IconButton(
                icon: const Icon(Icons.report_problem_outlined,
                    size: 22, color: AppTheme.primary),
                tooltip: 'Report an issue',
                onPressed: onReportIssue,
                constraints:
                    const BoxConstraints.tightFor(width: 58, height: 58),
                padding: EdgeInsets.zero,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({required this.title, this.subtitle, required this.child});

  final String title;
  final String? subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: PorcelainCard(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: theme.textTheme.titleMedium
                  ?.copyWith(fontWeight: FontWeight.w800),
            ),
            if (subtitle != null) ...[
              const SizedBox(height: 2),
              Text(
                subtitle!,
                style: theme.textTheme.bodySmall?.copyWith(
                  fontSize: 12,
                  color: AppTheme.lightTextSecondary,
                ),
              ),
            ],
            const SizedBox(height: 14),
            child,
          ],
        ),
      ),
    );
  }
}

/// Label / value rows with hairlines between them. Empty values show as a
/// quiet dash instead of "N/A".
class _TwoColumnRows extends StatelessWidget {
  const _TwoColumnRows({required this.rows});

  final List<_RowValue> rows;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      children: [
        for (var i = 0; i < rows.length; i++) ...[
          if (i > 0) const Divider(height: 1, color: AppTheme.lightBorder),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 11),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  flex: 2,
                  child: Text(
                    rows[i].label,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall
                        ?.copyWith(color: AppTheme.lightTextSecondary),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  flex: 3,
                  child: Text(
                    rows[i].value == 'N/A' ? '\u2014' : rows[i].value,
                    maxLines: 6,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.end,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: rows[i].value == 'N/A'
                          ? AppTheme.lightTextTertiary
                          : null,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

/// A stored date in any of the shapes the apps have written (a date, a
/// Firestore timestamp, ISO text such as "2026-12-02T00:00:00.000") as a
/// plain date. Text that is not a date is shown as it is.
String? _dateText(dynamic value) {
  if (value == null) return null;
  if (value is DateTime) return DateFormatter.formatDate(value);
  if (value is Timestamp) return DateFormatter.formatDate(value.toDate());
  if (value is String) {
    final text = value.trim();
    if (text.isEmpty) return null;
    final parsed = DateTime.tryParse(text);
    return parsed == null ? text : DateFormatter.formatDate(parsed);
  }
  return value.toString();
}

String _valueFrom(List<dynamic> values) {
  for (final value in values) {
    if (value == null) continue;
    if (value is String) {
      if (value.trim().isEmpty) continue;
      return value;
    }
    if (value is num) {
      return value.toString();
    }
    final text = value.toString();
    if (text.isNotEmpty) return text;
  }
  return 'N/A';
}

class _RowValue {
  const _RowValue(this.label, this.value);

  final String label;
  final String value;
}

class _QrCodeSection extends StatefulWidget {
  const _QrCodeSection({required this.qrItem, required this.canGenerate});

  final InventoryItem qrItem;

  /// Whether this account may create the label (it writes to the item).
  final bool canGenerate;

  @override
  State<_QrCodeSection> createState() => _QrCodeSectionState();
}

class _QrCodeSectionState extends State<_QrCodeSection> {
  bool _isGenerating = false;

  Future<void> _generateQrCode() async {
    setState(() => _isGenerating = true);
    try {
      final catalog = context.read<CatalogService>();

      // Generate QR code and upload to Firebase Storage
      final qrCodeUrl =
          await QrGenerationService.generateAndUploadQrCode(widget.qrItem);

      // Update item with QR code URL
      await catalog.updateItem(widget.qrItem.id, {
        'qrCodeUrl': qrCodeUrl,
      });

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('QR Code generated successfully')),
        );
        // No need to leave the page: it listens for the change and shows
        // the new code by itself.
      }
    } catch (e) {
      debugPrint('Generating the QR code failed: $e');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(NetworkUtils.isNetworkError(e)
                ? 'Could not create the QR code: check your connection '
                    'and try again.'
                : 'Could not create the QR code. Please try again.'),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isGenerating = false);
      }
    }
  }

  Future<void> _downloadQrCode() async {
    try {
      final qrData = QrGenerationService.generateQrCodeData(widget.qrItem);
      await QrDownloadService.downloadQrCode(qrData, widget.qrItem.assetId);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('QR Code shared successfully')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error downloading QR code: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final hasQrCode =
        widget.qrItem.qrCodeUrl != null && widget.qrItem.qrCodeUrl!.isNotEmpty;

    return Column(
      children: [
        SizedBox(
          width: double.infinity,
          child: Column(
            children: [
              if (hasQrCode)
                QrImageView(
                  data: QrGenerationService.generateQrCodeData(widget.qrItem),
                  version: QrVersions.auto,
                  size: 200,
                  backgroundColor: Colors.white,
                )
              else
                const Icon(Icons.qr_code_2, size: 120, color: Color(0xFFC4C4CC)),
              const SizedBox(height: 16),
              Text(
                widget.qrItem.assetId,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
              ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 12,
                runSpacing: 12,
                alignment: WrapAlignment.center,
                children: [
                  if (!hasQrCode && widget.canGenerate)
                    OutlinedButton.icon(
                      onPressed: _isGenerating ? null : _generateQrCode,
                      icon: _isGenerating
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.qr_code),
                      label: const Text('Generate QR'),
                    ),
                  if (hasQrCode)
                    OutlinedButton.icon(
                      onPressed: _downloadQrCode,
                      icon: const Icon(Icons.download),
                      label: const Text('Download QR Code'),
                    ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _RemindersSection extends StatelessWidget {
  const _RemindersSection({
    required this.invItem,
    required this.canAdd,
    required this.onChanged,
  });

  final InventoryItem invItem;

  /// Whether this account may add reminders (they are saved on the item).
  final bool canAdd;

  /// Called after a reminder is added so the parent can reload the item.
  final Future<void> Function() onChanged;

  @override
  Widget build(BuildContext context) {
    final reminders = (invItem.customFields?['reminders'] as List?) ?? [];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (reminders.isEmpty)
          Text('No reminders for this item.',
              style: Theme.of(context).textTheme.bodyMedium)
        else
          ...reminders.map((reminder) {
            final Map<dynamic, dynamic> reminderData =
                reminder is Map ? reminder : const <String, dynamic>{};
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              decoration: BoxDecoration(
                color: AppTheme.lightBg,
                borderRadius: BorderRadius.circular(16),
              ),
              child: ListTile(
                leading: const Icon(Icons.notifications_outlined),
                title: Text(reminderData['title']?.toString() ?? 'Reminder'),
                subtitle: Text(reminderData['notes']?.toString() ?? ''),
                trailing: Text(
                  _dateText(reminderData['date']) ?? '',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            );
          }),
        if (canAdd) ...[
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: () async {
              await ItemActionDialogs.showAddReminderDialog(context, invItem);
              await onChanged();
            },
            icon: const Icon(Icons.add_alert_outlined),
            label: const Text('Add Reminder'),
          ),
        ],
      ],
    );
  }
}
