import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../models/firestore_models.dart';
import '../services/firebase_services.dart';
import '../utils/dispose_later.dart';
import 'porcelain_form.dart';
import 'styled_action_dialog.dart';

class ItemActionDialogs {
  /// What to tell the user when a save fails: the reason when it is one they
  /// can act on, never a raw exception.
  static String _saveFailed(Object error) {
    if (error is ItemStateException) return error.message;
    debugPrint('Item action failed: $error');
    if (error is FirebaseException && error.code == 'permission-denied') {
      return 'Your account is not allowed to change this item.';
    }
    return 'Could not save. Check your connection and try again.';
  }

  static Future<void> showEditShelfLifeDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    final storedShelfLife =
        item.customFields?['shelfLife']?.toString().trim() ?? '';
    final shelfLifeController = TextEditingController(
      text: storedShelfLife.isNotEmpty
          ? storedShelfLife
          : (item.shelfLifeYears != null
              ? '${item.shelfLifeYears} years'
              : ''),
    );
    final expiryDateController = TextEditingController(
      text: item.customFields?['expiryDate']?.toString() ?? '',
    );
    DateTime? expiryDate;

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Edit Shelf Life',
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: shelfLifeController,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'Shelf Life (e.g., 2 years, 6 months)',
            ),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: expiryDateController,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'Expiry Date',
              suffixIcon: const Icon(Icons.calendar_today),
            ),
            readOnly: true,
            onTap: () async {
              final picked = await showDatePicker(
                context: context,
                initialDate: DateTime.now(),
                firstDate: DateTime.now(),
                lastDate: DateTime.now().add(const Duration(days: 365 * 10)),
              );
              if (picked != null) {
                expiryDate = picked;
                expiryDateController.text =
                    '${picked.day}/${picked.month}/${picked.year}';
              }
            },
          ),
        ],
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: const Text('Save'),
        ),
      ],
    );

    if (result == true) {
      if (!context.mounted) return;
      try {
        final catalog = context.read<CatalogService>();
        // Field paths: only these keys are written, so other customFields
        // edited since this screen opened are left alone.
        await catalog.updateItem(item.id, {
          'customFields.shelfLife': shelfLifeController.text.trim(),
          if (expiryDate != null)
            'customFields.expiryDate': expiryDate!.toIso8601String(),
        });
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Shelf life updated')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
      } finally {
        disposeAfterClosing([shelfLifeController]);
        disposeAfterClosing([expiryDateController]);
      }
    } else {
      disposeAfterClosing([shelfLifeController]);
      disposeAfterClosing([expiryDateController]);
    }
  }

  /// Inline edit dialog for the "SAP Finance Code" field, stored in
  /// customFields['sapFinanceCode']. Mirrors the shelf-life dialog pattern
  /// so behaviour and styling stay consistent.
  /// Returns `true` if the value was saved to Firestore successfully.
  static Future<bool> showEditSapFinanceCodeDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    final controller = TextEditingController(
      text: item.customFields?['sapFinanceCode']?.toString() ?? '',
    );

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Edit SAP Finance Code',
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: controller,
            autofocus: true,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'SAP Finance Code',
              hintText: 'e.g., 100200, FIN-2026-001',
              helperText: 'SAP-specific finance/ledger code for this asset',
              prefixIcon: const Icon(Icons.account_balance_wallet_outlined),
            ),
            textCapitalization: TextCapitalization.characters,
          ),
        ],
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: const Text('Save'),
        ),
      ],
    );

    if (result == true) {
      if (!context.mounted) {
        disposeAfterClosing([controller]);
        return false;
      }
      try {
        final catalog = context.read<CatalogService>();
        final value = controller.text.trim();
        await catalog.updateItem(item.id, {
          // An empty value really clears the code.
          'customFields.sapFinanceCode':
              value.isEmpty ? FieldValue.delete() : value,
        });
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('SAP Finance Code updated')),
          );
        }
        return true;
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
        return false;
      } finally {
        disposeAfterClosing([controller]);
      }
    } else {
      disposeAfterClosing([controller]);
      return false;
    }
  }

  static Future<void> showEditConditionDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    const conditions = {
      'excellent': 'Excellent',
      'good': 'Good',
      'fair': 'Fair',
      'poor': 'Poor',
      'damaged': 'Damaged',
    };
    final conditionController = TextEditingController(
      text: item.customFields?['conditionNotes']?.toString() ?? '',
    );
    final storedCondition =
        item.customFields?['condition']?.toString().trim() ?? '';
    // Stored values are matched ignoring case ("Good" set in the admin
    // portal is "good" here).
    String? selectedCondition = storedCondition.isEmpty
        ? null
        : (conditions.containsKey(storedCondition.toLowerCase())
            ? storedCondition.toLowerCase()
            : storedCondition);

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Edit Condition',
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          DropdownButtonFormField<String>(
            initialValue: selectedCondition,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'Condition',
            ),
            items: [
              for (final entry in conditions.entries)
                DropdownMenuItem(value: entry.key, child: Text(entry.value)),
              // A condition typed elsewhere that is not in the list stays
              // selectable instead of leaving the field blank.
              if (selectedCondition != null &&
                  !conditions.containsKey(selectedCondition))
                DropdownMenuItem(
                  value: selectedCondition,
                  child: Text(selectedCondition),
                ),
            ],
            onChanged: (value) => selectedCondition = value,
          ),
          const SizedBox(height: 16),
          TextField(
            controller: conditionController,
            decoration: StyledActionDialog.fieldDecoration(
              labelText: 'Notes',
            ),
            maxLines: 3,
          ),
        ],
      ),
      actions: [
        OutlinedButton(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: const Text('Save'),
        ),
      ],
    );

    if (result == true) {
      if (!context.mounted) return;
      try {
        final catalog = context.read<CatalogService>();
        final notes = conditionController.text.trim();
        await catalog.updateItem(item.id, {
          if (selectedCondition != null)
            'customFields.condition': selectedCondition,
          'customFields.conditionNotes':
              notes.isEmpty ? FieldValue.delete() : notes,
        });
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Condition updated')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
      } finally {
        disposeAfterClosing([conditionController]);
      }
    } else {
      disposeAfterClosing([conditionController]);
    }
  }

  static Future<void> showWarrantyDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    final providerController = TextEditingController(
      text: item.customFields?['warrantyProvider']?.toString() ?? '',
    );
    DateTime? warrantyExpiry = item.warrantyExpiry;

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Set/Update Warranty',
      content: StatefulBuilder(
        builder: (context, setState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: providerController,
              decoration: StyledActionDialog.fieldDecoration(
                labelText: 'Warranty Provider',
              ),
            ),
            const SizedBox(height: 16),
            PorcelainDateField(
              label: 'Warranty Expiry',
              value: warrantyExpiry,
              onClear: () => setState(() => warrantyExpiry = null),
              onTap: () async {
                final picked = await showDatePicker(
                  context: context,
                  initialDate: warrantyExpiry ?? DateTime.now(),
                  firstDate: DateTime(2000),
                  lastDate: DateTime.now().add(const Duration(days: 365 * 10)),
                );
                if (picked != null) {
                  setState(() => warrantyExpiry = picked);
                }
              },
            ),
            const SizedBox(height: 24),
            StyledActionDialog.actionsRow([
              OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Save'),
              ),
            ]),
          ],
        ),
      ),
      actions: const [],
    );

    if (result == true) {
      if (!context.mounted) return;
      try {
        final catalog = context.read<CatalogService>();
        final updates = <String, dynamic>{
          'customFields.warrantyProvider': providerController.text.trim(),
        };
        updates['warrantyExpiry'] = warrantyExpiry ?? FieldValue.delete();
        await catalog.updateItem(item.id, updates);
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Warranty updated')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
      } finally {
        disposeAfterClosing([providerController]);
      }
    } else {
      disposeAfterClosing([providerController]);
    }
  }

  static Future<void> showMaintenanceDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    final notesController = TextEditingController();
    DateTime? nextMaintenance;

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Schedule Maintenance',
      content: StatefulBuilder(
        builder: (context, setState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            PorcelainDateField(
              label: 'Next Maintenance Date',
              value: nextMaintenance,
              onClear: () => setState(() => nextMaintenance = null),
              onTap: () async {
                final picked = await showDatePicker(
                  context: context,
                  initialDate: nextMaintenance ?? DateTime.now(),
                  firstDate: DateTime.now(),
                  lastDate: DateTime.now().add(const Duration(days: 365 * 5)),
                );
                if (picked != null) {
                  setState(() => nextMaintenance = picked);
                }
              },
            ),
            const SizedBox(height: 16),
            TextField(
              controller: notesController,
              decoration: StyledActionDialog.fieldDecoration(
                labelText: 'Maintenance Notes',
              ),
              maxLines: 3,
            ),
            const SizedBox(height: 24),
            StyledActionDialog.actionsRow([
              OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: nextMaintenance == null
                    ? null
                    : () => Navigator.pop(context, true),
                child: const Text('Schedule'),
              ),
            ]),
          ],
        ),
      ),
      actions: const [],
    );

    if (result == true) {
      if (!context.mounted) return;
      try {
        final catalog = context.read<CatalogService>();
        final notes = notesController.text.trim();
        final updates = <String, dynamic>{
          'nextMaintenanceDate': nextMaintenance,
          // Replaced by the field above; an old text copy would only confuse.
          'customFields.nextMaintenance': FieldValue.delete(),
          if (notes.isNotEmpty) 'customFields.maintenanceNotes': notes,
        };
        await catalog.updateItem(item.id, updates);
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Maintenance scheduled')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
      } finally {
        disposeAfterClosing([notesController]);
      }
    } else {
      disposeAfterClosing([notesController]);
    }
  }

  static Future<void> showAddReminderDialog(
    BuildContext context,
    InventoryItem item,
  ) async {
    final titleController = TextEditingController();
    final notesController = TextEditingController();
    DateTime? reminderDate;

    final result = await StyledActionDialog.show<bool>(
      context: context,
      title: 'Add Reminder',
      content: StatefulBuilder(
        builder: (context, setState) => Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: titleController,
              onChanged: (_) => setState(() {}),
              decoration: StyledActionDialog.fieldDecoration(
                labelText: 'Reminder Title *',
              ),
            ),
            const SizedBox(height: 16),
            PorcelainDateField(
              label: 'Reminder Date',
              value: reminderDate,
              onTap: () async {
                final picked = await showDatePicker(
                  context: context,
                  initialDate: reminderDate ?? DateTime.now(),
                  firstDate: DateTime.now(),
                  lastDate: DateTime.now().add(const Duration(days: 365 * 2)),
                );
                if (picked != null) {
                  setState(() => reminderDate = picked);
                }
              },
            ),
            const SizedBox(height: 16),
            TextField(
              controller: notesController,
              decoration: StyledActionDialog.fieldDecoration(
                labelText: 'Notes',
              ),
              maxLines: 2,
            ),
            const SizedBox(height: 24),
            StyledActionDialog.actionsRow([
              OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: titleController.text.trim().isEmpty
                    ? null
                    : () => Navigator.pop(context, true),
                child: const Text('Add'),
              ),
            ]),
          ],
        ),
      ),
      actions: const [],
    );

    if (result == true && titleController.text.trim().isNotEmpty) {
      if (!context.mounted) return;
      try {
        final catalog = context.read<CatalogService>();
        // arrayUnion appends server-side, so reminders added by someone
        // else (or earlier on this screen) are never overwritten.
        await catalog.updateItem(item.id, {
          'customFields.reminders': FieldValue.arrayUnion([
            {
              'title': titleController.text.trim(),
              'date': reminderDate?.toIso8601String(),
              'notes': notesController.text.trim(),
              'createdAt': DateTime.now().toIso8601String(),
            }
          ]),
        });
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Reminder added')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(_saveFailed(e))),
          );
        }
      } finally {
        disposeAfterClosing([titleController]);
        disposeAfterClosing([notesController]);
      }
    } else {
      disposeAfterClosing([titleController]);
      disposeAfterClosing([notesController]);
    }
  }
}
