import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:firebase_auth/firebase_auth.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../services/image_upload_service.dart';
import '../../theme/app_theme.dart';
import '../../widgets/porcelain.dart';
import '../../widgets/porcelain_form.dart';
import '../../widgets/signature_pad.dart';

/// Finance-specific edit screen that only allows editing:
/// - Asset Number
/// - Purchase Price
/// - Current Value
/// - SAP Codes (CoCD, SAP Class, APC Account, Asset Class Description)
/// - Any other cost-related fields
///
/// Note: Finance users can VIEW all asset information in the detail screen,
/// but can only EDIT the fields listed above.
class FinanceEditItemScreen extends StatefulWidget {
  const FinanceEditItemScreen({super.key, required this.item});

  final InventoryItem item;

  @override
  State<FinanceEditItemScreen> createState() => _FinanceEditItemScreenState();
}

class _FinanceEditItemScreenState extends State<FinanceEditItemScreen> {
  late final _formKey = GlobalKey<FormState>();
  late final _assetNumberController =
      TextEditingController(text: widget.item.assetNumber ?? '');
  late final _purchasePriceController =
      TextEditingController(text: widget.item.purchasePrice?.toString() ?? '');
  late final _currentValueController = TextEditingController(
      text: widget.item.customFields?['currentValue']?.toString() ?? '');
  late final _cocdController =
      TextEditingController(text: widget.item.coCd ?? '');
  late final _sapClassController =
      TextEditingController(text: widget.item.sapClass ?? '');
  late final _apcAccountController =
      TextEditingController(text: widget.item.apcAccount ?? '');
  late final _assetClassDescController =
      TextEditingController(text: widget.item.assetClassDesc ?? '');

  bool _isLoading = false;

  Future<void> _saveItem() async {
    if (!_formKey.currentState!.validate()) return;

    // Require signature before saving
    final signatureBytes = await _captureSignature();
    if (signatureBytes == null) {
      // User cancelled signature - don't save
      return;
    }

    if (!mounted) return;
    setState(() => _isLoading = true);

    try {
      final catalog = context.read<CatalogService>();
      final purchasePriceText = _purchasePriceController.text.trim();
      final currentValueText = _currentValueController.text.trim();

      final updates = <String, dynamic>{};

      // Asset Number
      if (_assetNumberController.text.trim().isNotEmpty) {
        updates['assetNumber'] = _assetNumberController.text.trim();
      } else {
        updates['assetNumber'] = null; // Allow clearing
      }

      // Purchase Price
      if (purchasePriceText.isNotEmpty) {
        final price = double.tryParse(purchasePriceText);
        if (price != null) {
          updates['purchasePrice'] = price;
        }
      } else {
        updates['purchasePrice'] = null; // Allow clearing
      }

      // Current Value (stored in customFields)
      // Written as a field path so the rest of customFields (condition,
      // reminders, ...) is never overwritten with a stale copy.
      final currentValue =
          currentValueText.isEmpty ? null : double.tryParse(currentValueText);
      updates['customFields.currentValue'] =
          currentValue ?? FieldValue.delete();

      // SAP Codes
      if (_cocdController.text.trim().isNotEmpty) {
        updates['coCd'] = _cocdController.text.trim();
      } else {
        updates['coCd'] = null; // Allow clearing
      }

      if (_sapClassController.text.trim().isNotEmpty) {
        updates['sapClass'] = _sapClassController.text.trim();
      } else {
        updates['sapClass'] = null; // Allow clearing
      }

      if (_apcAccountController.text.trim().isNotEmpty) {
        updates['apcAcct'] = _apcAccountController.text.trim();
      } else {
        updates['apcAcct'] = null; // Allow clearing
      }

      if (_assetClassDescController.text.trim().isNotEmpty) {
        updates['assetClassDesc'] = _assetClassDescController.text.trim();
      } else {
        updates['assetClassDesc'] = null; // Allow clearing
      }

      // Upload signature first
      String? signatureUrl;
      try {
        final uploadService = ImageUploadService();
        final signaturePath =
            'signatures/${widget.item.id}/finance_edit_${DateTime.now().millisecondsSinceEpoch}.png';
        signatureUrl = await uploadService.uploadBytes(
          signaturePath,
          signatureBytes,
          contentType: ImageUploadService.pngContentType,
        );
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Error uploading signature: $e')),
          );
        }
        return;
      }

      await catalog.updateItem(widget.item.id, updates);

      if (!mounted) return;

      // Record finance edit history with updated fields and signature
      final user = FirebaseAuth.instance.currentUser;
      if (user != null) {
        final historyService = context.read<HistoryService>();
        await historyService.recordFinanceEdit(
          widget.item.id,
          user.uid,
          updates: updates,
          signatureUrl: signatureUrl,
        );
      }

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
              content: Text('Financial information updated successfully')),
        );
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error updating item: $e')),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  Future<Uint8List?> _captureSignature() async {
    return await Navigator.of(context).push<Uint8List>(
      MaterialPageRoute(
        builder: (_) => SignaturePad(
          title: 'Finance Edit Signature',
          onSignatureSaved: (sig) {
            Navigator.of(context).pop(sig);
          },
        ),
      ),
    );
  }

  @override
  void dispose() {
    _assetNumberController.dispose();
    _purchasePriceController.dispose();
    _currentValueController.dispose();
    _cocdController.dispose();
    _sapClassController.dispose();
    _apcAccountController.dispose();
    _assetClassDescController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _formKey,
      child: PorcelainPage(
        title: 'Financial details',
        eyebrow: widget.item.name,
        backEnabled: !_isLoading,
        bottomBar: PorcelainSubmitBar(
          label: 'Save financial information',
          busy: _isLoading,
          onPressed: _saveItem,
        ),
        children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 16),
            child: PorcelainCard(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  PorcelainIconTile(icon: Icons.info_outline_rounded),
                  SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Finance Role: You can view all asset information, '
                      'but can only edit asset number, financial fields, '
                      'and SAP codes.',
                      style: TextStyle(
                        fontSize: 14,
                        height: 1.45,
                        fontWeight: FontWeight.w500,
                        color: AppTheme.lightTextSecondary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          PorcelainFormCard(
            title: 'Asset number',
            children: [
              // Asset Number
              TextFormField(
                controller: _assetNumberController,
                decoration: const InputDecoration(
                  labelText: 'Asset Number',
                  hintText: 'Optional asset number',
                  helperText: 'Additional asset identifier',
                ),
              ),
            ],
          ),
          PorcelainFormCard(
            title: 'Financial information',
            children: [
              // Purchase Price
              TextFormField(
                controller: _purchasePriceController,
                decoration: const InputDecoration(
                  labelText: 'Purchase Price',
                  hintText: '0.00',
                  prefixText: 'QAR ',
                  helperText: 'Original purchase price',
                ),
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                validator: (value) {
                  if (value != null && value.trim().isNotEmpty) {
                    final price = double.tryParse(value);
                    if (price == null) {
                      return 'Please enter a valid number';
                    }
                    if (price < 0) {
                      return 'Price cannot be negative';
                    }
                  }
                  return null;
                },
              ),
              const SizedBox(height: 16),

              // Current Value
              TextFormField(
                controller: _currentValueController,
                decoration: const InputDecoration(
                  labelText: 'Current Value',
                  hintText: '0.00',
                  prefixText: 'QAR ',
                  helperText: 'Current market/depreciated value',
                ),
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                validator: (value) {
                  if (value != null && value.trim().isNotEmpty) {
                    final val = double.tryParse(value);
                    if (val == null) {
                      return 'Please enter a valid number';
                    }
                    if (val < 0) {
                      return 'Value cannot be negative';
                    }
                  }
                  return null;
                },
              ),
            ],
          ),
          PorcelainFormCard(
            title: 'SAP codes',
            children: [
              // CoCD
              TextFormField(
                controller: _cocdController,
                decoration: const InputDecoration(
                  labelText: 'CoCD (Company Code)',
                  hintText: 'e.g., 8000, 8500',
                  helperText: 'SAP Company Code',
                ),
              ),
              const SizedBox(height: 16),

              // SAP Class
              TextFormField(
                controller: _sapClassController,
                decoration: const InputDecoration(
                  labelText: 'SAP Class',
                  hintText: 'e.g., 2600, 3000, 3400',
                  helperText: 'SAP Asset Class',
                ),
              ),
              const SizedBox(height: 16),

              // APC Account
              TextFormField(
                controller: _apcAccountController,
                decoration: const InputDecoration(
                  labelText: 'APC Account',
                  hintText: 'e.g., 110170, 110210',
                  helperText: 'APC Account Code',
                ),
              ),
              const SizedBox(height: 16),

              // Asset Class Description
              TextFormField(
                controller: _assetClassDescController,
                decoration: const InputDecoration(
                  labelText: 'Asset Class Description',
                  hintText: 'e.g., Office Equipment, IT Hardware',
                  helperText: 'Description of the asset class',
                ),
                maxLines: 2,
              ),
            ],
          ),
        ],
      ),
    );
  }
}
