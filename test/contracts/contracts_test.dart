// Shared read contract with the Admin web portal.
//
// contracts/fixtures/models.json lists raw Firestore documents and the
// fields a reader must produce from each. This test runs the fixtures
// through the Flutter models; admin-portal/tests/unit/contracts.test.ts runs
// the same file through the portal's TypeScript readers. If a model changes
// how it reads a document, one of the two fails until the fixture and the
// other side are updated to match.
import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';

/// Turns `{"$timestamp": "<ISO>"}` markers into Firestore Timestamps.
dynamic _revive(dynamic value) {
  if (value is Map) {
    if (value.length == 1 && value.containsKey(r'$timestamp')) {
      return Timestamp.fromDate(DateTime.parse(value[r'$timestamp'] as String));
    }
    return <String, dynamic>{
      for (final entry in value.entries)
        entry.key as String: _revive(entry.value),
    };
  }
  if (value is List) return value.map(_revive).toList();
  return value;
}

/// The comparison form: dates as ISO-8601 UTC, empty strings as null.
Object? _canonical(Object? value) {
  if (value == null) return null;
  if (value is DateTime) return value.toUtc().toIso8601String();
  if (value is String) return value.isEmpty ? null : value;
  if (value is List) return value.map(_canonical).toList();
  if (value is Map) {
    return <String, Object?>{
      for (final entry in value.entries)
        entry.key.toString(): _canonical(entry.value),
    };
  }
  return value;
}

Map<String, Object?> _read(String model, String id, Map<String, dynamic> raw) {
  switch (model) {
    case 'InventoryItem':
      final m = InventoryItem.fromJson(id, raw);
      return {
        'id': m.id,
        'assetId': m.assetId,
        'name': m.name,
        'categoryId': m.categoryId,
        'departmentId': m.departmentId,
        'description': m.description,
        'quantity': m.quantity,
        'status': m.status,
        'locationId': m.locationId,
        'assignedTo': m.assignedTo,
        'purchaseDate': m.purchaseDate,
        'warrantyExpiry': m.warrantyExpiry,
        'lastServicedAt': m.lastServicedAt,
        'tags': m.tags,
        'thumbnailUrl': m.thumbnailUrl,
        'qrCodeUrl': m.qrCodeUrl,
        'customFields': m.customFields,
        'supplier': m.supplier,
        'variants': m.variants,
        'purchasePrice': m.purchasePrice,
        'shelfLifeYears': m.shelfLifeYears,
        'coCd': m.coCd,
        'sapClass': m.sapClass,
        'assetClassDesc': m.assetClassDesc,
        'apcAccount': m.apcAccount,
        'licensePlate': m.licensePlate,
        'vendor': m.vendor,
        'plant': m.plant,
        'owner': m.owner,
        'vehicleId': m.vehicleId,
        'subDepartment': m.subDepartment,
        'isAvailable': m.isAvailable,
        'isTagged': m.isTagged,
        'isWrittenOff': m.isWrittenOff,
        'itemType': m.itemType,
        'modelCode': m.modelCode,
        'modelDesc': m.modelDesc,
        'modelYear': m.modelYear,
        'company': m.company,
        'assetType': m.assetType,
        'warranty': m.warranty,
        'mileage': m.mileage,
        'registrationDate': m.registrationDate,
        'serialNumber': m.serialNumber,
        'lastMaintenanceDate': m.lastMaintenanceDate,
        'nextMaintenanceDate': m.nextMaintenanceDate,
        'maintenanceSchedule': m.maintenanceSchedule,
        'assetNumber': m.assetNumber,
        'createdAt': m.createdAt,
        'updatedAt': m.updatedAt,
      };
    case 'Category':
      final m = Category.fromJson(id, raw);
      return {
        'id': m.id,
        'name': m.name,
        'description': m.description,
        'parentId': m.parentId,
        'sortOrder': m.sortOrder,
        'isActive': m.isActive,
      };
    case 'Department':
      final m = Department.fromJson(id, raw);
      return {
        'id': m.id,
        'name': m.name,
        'code': m.code,
        'description': m.description,
        'managerId': m.managerId,
        'parentDepartmentId': m.parentDepartmentId,
        'createdAt': m.createdAt,
        'updatedAt': m.updatedAt,
        'isActive': m.isActive,
      };
    case 'Location':
      final m = Location.fromJson(id, raw);
      return {
        'id': m.id,
        'name': m.name,
        'address': m.address,
        'notes': m.notes,
        'parentLocationId': m.parentLocationId,
        'isPrimary': m.isPrimary,
      };
    case 'PermissionSet':
      final m = PermissionSet.fromJson(id, raw);
      return {
        'id': m.id,
        'name': m.name,
        'description': m.description,
        'permissions': m.permissions,
      };
    case 'StaffMember':
      final m = StaffMember.fromJson(id, raw);
      return {
        'id': m.id,
        'displayName': m.displayName,
        'email': m.email,
        'role': m.role,
        'phoneNumber': m.phoneNumber,
        'departmentId': m.departmentId,
        'permissionSetId': m.permissionSetId,
        'isActive': m.isActive,
        'photoUrl': m.photoUrl,
        'createdAt': m.createdAt,
        'lastSignIn': m.lastSignIn,
      };
    case 'AppUser':
      final m = AppUser.fromJson(id, raw);
      return {
        'id': m.id,
        'email': m.email,
        'displayName': m.displayName,
        'phoneNumber': m.phoneNumber,
        'departmentId': m.departmentId,
        'subDepartmentId': m.subDepartmentId,
        'permissionSetId': m.permissionSetId,
        'isDisabled': m.isDisabled,
        'photoUrl': m.photoUrl,
        'lastSignIn': m.lastSignIn,
        'createdAt': m.createdAt,
      };
    case 'HistoryEntry':
      final m = HistoryEntry.fromJson(id, raw);
      return {
        'id': m.id,
        'itemId': m.itemId,
        'action': m.action,
        'actorId': m.actorId,
        'notes': m.notes,
        'metadata': m.metadata,
        'timestamp': m.timestamp,
        'signatureUrl': m.signatureUrl,
      };
    case 'Issue':
      final m = Issue.fromJson(id, raw);
      return {
        'id': m.id,
        'itemId': m.itemId,
        'title': m.title,
        'status': m.status,
        'description': m.description,
        'priority': m.priority,
        'reportedBy': m.reportedBy,
        'assignedTo': m.assignedTo,
        'createdAt': m.createdAt,
        'updatedAt': m.updatedAt,
        'closedAt': m.closedAt,
      };
    case 'Comment':
      final m = Comment.fromJson(id, raw);
      return {
        'id': m.id,
        'entityId': m.entityId,
        'entityType': m.entityType,
        'authorId': m.authorId,
        'content': m.content,
        'createdAt': m.createdAt,
        'updatedAt': m.updatedAt,
      };
    case 'SystemSettings':
      final m = SystemSettings.fromJson(id, raw);
      return {
        'id': m.id,
        'companyName': m.companyName,
        'logoUrl': m.logoUrl,
        'defaultTimezone': m.defaultTimezone,
        'supportEmail': m.supportEmail,
        'qrPrefix': m.qrPrefix,
        'assetIdFormat': m.assetIdFormat,
        'additional': m.additional,
      };
    case 'AssetCounter':
      final m = AssetCounter.fromJson(id, raw);
      return {
        'id': m.id,
        'prefix': m.prefix,
        'currentValue': m.currentValue,
        'updatedAt': m.updatedAt,
        'updatedBy': m.updatedBy,
      };
    default:
      throw ArgumentError('Unknown model "$model" in contract fixture');
  }
}

void main() {
  final fixture = jsonDecode(
    File('contracts/fixtures/models.json').readAsStringSync(),
  ) as Map<String, dynamic>;
  final cases = (fixture['cases'] as List).cast<Map<String, dynamic>>();

  test('the fixture has cases', () {
    expect(cases, isNotEmpty);
  });

  for (final c in cases) {
    final model = c['model'] as String;
    test('$model: ${c['name']}', () {
      final raw = _revive(c['raw']) as Map<String, dynamic>;
      final actual = _read(model, c['id'] as String, raw);
      final expected = c['expected'] as Map<String, dynamic>;

      for (final entry in expected.entries) {
        expect(
          actual.containsKey(entry.key),
          isTrue,
          reason: '"${entry.key}" is not a field of $model',
        );
        expect(
          _canonical(actual[entry.key]),
          equals(_canonical(entry.value)),
          reason: 'field "${entry.key}"',
        );
      }
    });
  }
}
