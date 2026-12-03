// Data models reconstructed from Firebase collection names.
// The actual field lists may need adjustment once we inspect live documents.

import 'package:cloud_firestore/cloud_firestore.dart';

/// Helper mixin for Firestore models that are backed by a document reference.
abstract class FirestoreModel {
  const FirestoreModel({required this.id});

  final String id;

  Map<String, dynamic> toJson();
}

DateTime? _parseTimestamp(dynamic value) {
  if (value == null) return null;
  if (value is Timestamp) return value.toDate();
  if (value is DateTime) return value;
  if (value is String) {
    return DateTime.tryParse(value);
  }
  if (value is int) {
    return DateTime.fromMillisecondsSinceEpoch(value);
  }
  return null;
}

String? _stringFromUnknown(dynamic value) {
  if (value == null) return null;
  if (value is String) return value.isEmpty ? null : value;
  if (value is Map) {
    // If it's a Map, try to extract a meaningful string value
    // Common patterns: {'name': '...'}, {'id': '...'}, {'displayName': '...'}
    if (value.containsKey('name')) return value['name']?.toString();
    if (value.containsKey('id')) return value['id']?.toString();
    if (value.containsKey('displayName')) return value['displayName']?.toString();
    if (value.containsKey('email')) return value['email']?.toString();
    // If no common key found, return null
    return null;
  }
  return value.toString();
}

/// A person's name, or null when the field is missing or blank.
String? _nameFromUnknown(dynamic value) {
  final text = _stringFromUnknown(value)?.trim();
  return text == null || text.isEmpty ? null : text;
}

/// A number, however it was stored: 1500, 1500.0 or "1,500".
num? _numFromUnknown(dynamic value) {
  if (value is num) return value;
  if (value is String) {
    final cleaned = value.replaceAll(RegExp(r'[,\s]'), '');
    return cleaned.isEmpty ? null : num.tryParse(cleaned);
  }
  return null;
}

bool? _boolFromUnknown(dynamic value) {
  if (value is bool) return value;
  if (value is String) {
    final lower = value.trim().toLowerCase();
    if (lower == 'true' || lower == 'yes') return true;
    if (lower == 'false' || lower == 'no') return false;
  }
  return null;
}

Map<String, dynamic>? _mapFromUnknown(dynamic value) {
  if (value is Map<String, dynamic>) return value;
  if (value is Map) {
    return value.map((key, entry) => MapEntry(key.toString(), entry));
  }
  return null;
}

List<String> _stringListFromUnknown(dynamic value) {
  if (value == null) return const <String>[];
  if (value is List) {
    return value.map((e) => e?.toString() ?? '').where((e) => e.isNotEmpty).toList();
  }
  if (value is Map) {
    // Accept either {perm: true} maps or arbitrary maps; collect keys with truthy value, or all keys if non-bool values
    final Map<dynamic, dynamic> m = value;
    final List<String> keys = <String>[];
    m.forEach((k, v) {
      final key = k?.toString() ?? '';
      if (key.isEmpty) return;
      if (v is bool) {
        if (v) keys.add(key);
      } else {
        keys.add(key);
      }
    });
    return keys;
  }
  if (value is String) return value.isEmpty ? const <String>[] : <String>[value];
  return const <String>[];
}

class AssetCounter extends FirestoreModel {
  const AssetCounter({
    required super.id,
    required this.prefix,
    required this.currentValue,
    this.updatedAt,
    this.updatedBy,
  });

  final String prefix;
  final int currentValue;
  final DateTime? updatedAt;
  final String? updatedBy;

  factory AssetCounter.fromJson(String id, Map<String, dynamic> json) {
    return AssetCounter(
      id: id,
      prefix: json['prefix'] as String? ?? 'ASSET',
      currentValue: (json['currentValue'] as num?)?.toInt() ?? 0,
      updatedAt: _parseTimestamp(json['updatedAt']),
      updatedBy: json['updatedBy'] as String?,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'prefix': prefix,
      'currentValue': currentValue,
      if (updatedAt != null) 'updatedAt': Timestamp.fromDate(updatedAt!),
      if (updatedBy != null) 'updatedBy': updatedBy,
    };
  }
}

class Category extends FirestoreModel {
  const Category({
    required super.id,
    required this.name,
    this.description,
    this.parentId,
    this.sortOrder,
    this.isActive = true,
  });

  final String name;
  final String? description;
  final String? parentId;
  final int? sortOrder;
  final bool isActive;

  factory Category.fromJson(String id, Map<String, dynamic> json) {
    return Category(
      id: id,
      name: _stringFromUnknown(json['name']) ?? id,
      description: json['description'] as String?,
      parentId: json['parentId'] as String?,
      sortOrder: (json['sortOrder'] as num?)?.toInt(),
      isActive: json['isActive'] as bool? ?? true,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'name': name,
      if (description != null) 'description': description,
      if (parentId != null) 'parentId': parentId,
      if (sortOrder != null) 'sortOrder': sortOrder,
      'isActive': isActive,
    };
  }
}

class Comment extends FirestoreModel {
  const Comment({
    required super.id,
    required this.entityId,
    required this.entityType,
    required this.authorId,
    required this.content,
    this.authorName,
    this.createdAt,
    this.updatedAt,
  });

  final String entityId;
  final String entityType;
  final String authorId;

  /// The author's name as it was when they wrote the comment. Stored on the
  /// comment because other people's profiles are not readable by everyone.
  final String? authorName;
  final String content;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  factory Comment.fromJson(String id, Map<String, dynamic> json) {
    return Comment(
      id: id,
      entityId: json['entityId'] as String? ?? '',
      entityType: json['entityType'] as String? ?? 'item',
      authorId: json['authorId'] as String? ?? '',
      authorName: _stringFromUnknown(json['authorName']),
      content: json['content'] as String? ?? '',
      createdAt: _parseTimestamp(json['createdAt']),
      updatedAt: _parseTimestamp(json['updatedAt']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'entityId': entityId,
      'entityType': entityType,
      'authorId': authorId,
      if (authorName != null && authorName!.trim().isNotEmpty)
        'authorName': authorName!.trim(),
      'content': content,
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
      if (updatedAt != null) 'updatedAt': Timestamp.fromDate(updatedAt!),
    };
  }
}

class Department extends FirestoreModel {
  const Department({
    required super.id,
    required this.name,
    this.code,
    this.description,
    this.managerId,
    this.parentDepartmentId,
    this.createdAt,
    this.updatedAt,
    this.isActive = true,
  });

  final String name;
  final String? code;
  final String? description;
  final String? managerId;
  final String? parentDepartmentId;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final bool isActive;

  factory Department.fromJson(String id, Map<String, dynamic> json) {
    return Department(
      id: id,
      name: _stringFromUnknown(json['name']) ?? id,
      code: json['code'] as String?,
      description: json['description'] as String?,
      managerId: json['managerId'] as String?,
      parentDepartmentId: json['parentDepartmentId'] as String?,
      createdAt: _parseTimestamp(json['createdAt']),
      updatedAt: _parseTimestamp(json['updatedAt']),
      isActive: json['isActive'] as bool? ?? true,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'name': name,
      if (code != null) 'code': code,
      if (description != null) 'description': description,
      if (managerId != null) 'managerId': managerId,
      if (parentDepartmentId != null)
        'parentDepartmentId': parentDepartmentId,
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
      if (updatedAt != null) 'updatedAt': Timestamp.fromDate(updatedAt!),
      'isActive': isActive,
    };
  }
}

class HistoryEntry extends FirestoreModel {
  const HistoryEntry({
    required super.id,
    required this.itemId,
    required this.action,
    required this.actorId,
    this.notes,
    this.metadata,
    this.timestamp,
    this.signatureUrl,
  });

  final String itemId;
  final String action;
  final String actorId;
  final String? notes;
  final Map<String, dynamic>? metadata;
  final DateTime? timestamp;
  final String? signatureUrl;

  factory HistoryEntry.fromJson(String id, Map<String, dynamic> json) {
    return HistoryEntry(
      id: id,
      itemId: json['itemId'] as String? ?? '',
      action: json['action'] as String? ?? 'update',
      actorId: json['actorId'] as String? ?? '',
      notes: json['notes'] as String?,
      metadata: (json['metadata'] as Map<String, dynamic>?),
      timestamp: _parseTimestamp(json['timestamp']),
      signatureUrl: _stringFromUnknown(json['signatureUrl']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'itemId': itemId,
      'action': action,
      'actorId': actorId,
      if (notes != null) 'notes': notes,
      if (metadata != null) 'metadata': metadata,
      if (timestamp != null) 'timestamp': Timestamp.fromDate(timestamp!),
      if (signatureUrl != null) 'signatureUrl': signatureUrl,
    };
  }
}

const _monthAbbreviations = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/// "5 Dec 2026". Kept here so models need no formatting dependency.
String formatShortDate(DateTime date) =>
    '${date.day} ${_monthAbbreviations[date.month - 1]} ${date.year}';

/// Who an item is handed to at check-out: a staff record, or a typed name
/// for someone who is not in the staff list.
class CheckoutParty {
  const CheckoutParty({this.staffId, required this.name});

  factory CheckoutParty.staff(StaffMember staff) =>
      CheckoutParty(staffId: staff.id, name: staff.displayName);

  final String? staffId;
  final String name;
}

List<String>? _fieldKeysFromHistoryMetadata(Map<String, dynamic>? m) {
  if (m == null) return null;
  final fields = m['fields'];
  if (fields is List && fields.isNotEmpty) {
    return fields.map((e) => e.toString()).toList();
  }
  final updatedFields = m['updatedFields'];
  if (updatedFields is List && updatedFields.isNotEmpty) {
    return updatedFields.map((e) => e.toString()).toList();
  }
  final rawUpdates = m['updates'];
  if (rawUpdates is Map) {
    final keys = rawUpdates.keys
        .map((e) => e.toString())
        .where((k) => k != 'updatedAt')
        .toList();
    if (keys.isNotEmpty) return keys;
  }
  return null;
}

extension HistoryEntryDisplay on HistoryEntry {
  /// User-facing title (avoid raw codes like "update" / "STATUS_UPDATE").
  String get displayTitle {
    final a = action.toLowerCase().trim();
    switch (a) {
      case 'create':
        return 'Item created';
      case 'update':
        return 'Item updated';
      case 'upsert':
        return 'Item saved';
      case 'delete':
        return 'Item removed';
      case 'status_update':
        return 'Status changed';
      case 'check_in':
        final from = staffName;
        return from == null ? 'Checked in' : 'Returned by $from';
      case 'check_out':
        final to = staffName;
        return to == null ? 'Checked out' : 'Checked out to $to';
      case 'finance_edit':
        return 'Finance edit';
      default:
        if (a.isEmpty) return 'Activity';
        final spaced = a.replaceAll('_', ' ');
        return spaced[0].toUpperCase() + spaced.substring(1);
    }
  }

  /// Person the item was handed to (check-out) or who returned it
  /// (check-in), when the entry recorded one.
  String? get staffName {
    final m = metadata;
    if (m == null) return null;
    final returnedBy = m['returnedByName'];
    if (returnedBy != null && returnedBy.toString().trim().isNotEmpty) {
      return returnedBy.toString().trim();
    }
    final name = m['staffName'];
    if (name != null && name.toString().trim().isNotEmpty) {
      return name.toString().trim();
    }
    return null;
  }

  /// Due-back date recorded with a check-out, if any.
  DateTime? get dueBackAt => _parseTimestamp(metadata?['dueBackAt']);

  /// Second line for list tiles: notes, field list, asset name, etc.
  String? get displaySubtitle {
    final a = action.toLowerCase().trim();
    if (a == 'check_out' || a == 'check_in') {
      final parts = <String>[];
      final due = dueBackAt;
      if (a == 'check_out' && due != null) {
        parts.add('Due back ${formatShortDate(due)}');
      }
      if (a == 'check_in' && metadata?['wasOverdue'] == true) {
        parts.add('Returned late');
      }
      if (notes != null && notes!.trim().isNotEmpty) parts.add(notes!.trim());
      return parts.isEmpty ? null : parts.join(' · ');
    }
    if (notes != null && notes!.trim().isNotEmpty) return notes!.trim();
    final keys = _fieldKeysFromHistoryMetadata(metadata);
    if (keys != null && keys.isNotEmpty) {
      return keys
          .map(
            (k) => k.replaceAllMapped(
              RegExp(r'([a-z])([A-Z])'),
              (m) => '${m[1]} ${m[2]}',
            ),
          )
          .map((k) => k.replaceAll('_', ' '))
          .join(', ');
    }
    final m = metadata;
    if (m != null) {
      final status = m['status'];
      if (status != null && status.toString().isNotEmpty) {
        return 'Status: $status';
      }
      final name = m['name'];
      final assetId = m['assetId'];
      final parts = <String>[];
      if (name != null && name.toString().isNotEmpty) {
        parts.add(name.toString());
      }
      if (assetId != null && assetId.toString().isNotEmpty) {
        parts.add(assetId.toString());
      }
      if (parts.isNotEmpty) return parts.join(' · ');
    }
    return null;
  }
}

class Issue extends FirestoreModel {
  const Issue({
    required super.id,
    required this.itemId,
    required this.title,
    required this.status,
    this.description,
    this.priority,
    this.reportedBy,
    this.assignedTo,
    this.createdAt,
    this.updatedAt,
    this.closedAt,
  });

  final String itemId;
  final String title;
  final String status;
  final String? description;
  final String? priority;
  final String? reportedBy;
  final String? assignedTo;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final DateTime? closedAt;

  factory Issue.fromJson(String id, Map<String, dynamic> json) {
    return Issue(
      id: id,
      itemId: json['itemId'] as String? ?? '',
      title: json['title'] as String? ?? 'Issue',
      status: json['status'] as String? ?? 'open',
      description: json['description'] as String?,
      priority: json['priority'] as String?,
      reportedBy: json['reportedBy'] as String?,
      assignedTo: json['assignedTo'] as String?,
      createdAt: _parseTimestamp(json['createdAt']),
      updatedAt: _parseTimestamp(json['updatedAt']),
      closedAt: _parseTimestamp(json['closedAt']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'itemId': itemId,
      'title': title,
      'status': status,
      if (description != null) 'description': description,
      if (priority != null) 'priority': priority,
      if (reportedBy != null) 'reportedBy': reportedBy,
      if (assignedTo != null) 'assignedTo': assignedTo,
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
      if (updatedAt != null) 'updatedAt': Timestamp.fromDate(updatedAt!),
      if (closedAt != null) 'closedAt': Timestamp.fromDate(closedAt!),
    };
  }
}

class InventoryItem extends FirestoreModel {
  const InventoryItem({
    required super.id,
    required this.assetId,
    required this.name,
    required this.categoryId,
    required this.departmentId,
    this.description,
    this.quantity,
    this.status,
    this.locationId,
    this.assignedTo,
    this.purchaseDate,
    this.warrantyExpiry,
    this.lastServicedAt,
    this.tags = const [],
    this.thumbnailUrl,
    this.qrCodeUrl,
    this.customFields,
    this.supplier,
    this.variants,
    this.purchasePrice,
    this.shelfLifeYears,
    this.coCd,
    this.sapClass,
    this.assetClassDesc,
    this.apcAccount,
    this.licensePlate,
    this.vendor,
    this.plant,
    this.owner,
    this.vehicleId,
    this.subDepartment,
    this.isAvailable,
    this.isTagged,
    this.isWrittenOff,
    this.itemType,
    this.modelCode,
    this.modelDesc,
    this.modelYear,
    this.company,
    this.assetType,
    this.warranty,
    this.mileage,
    this.registrationDate,
    this.serialNumber,
    this.lastMaintenanceDate,
    this.nextMaintenanceDate,
    this.maintenanceSchedule,
    this.assetNumber,
    this.createdAt,
    this.updatedAt,
    this.checkedOutBy,
    this.checkedOutAt,
    this.checkedOutToId,
    this.checkedOutToName,
    this.dueBackAt,
  });

  final String assetId;
  final String name;
  final String categoryId;
  final String departmentId;
  final String? description;
  final int? quantity;
  final String? status;
  final String? locationId;
  final String? assignedTo;
  final DateTime? purchaseDate;
  final DateTime? warrantyExpiry;
  final DateTime? lastServicedAt;
  final List<String> tags;
  final String? thumbnailUrl;
  final String? qrCodeUrl;
  final Map<String, dynamic>? customFields;
  final String? supplier;
  final String? variants;
  final double? purchasePrice;
  final int? shelfLifeYears;
  final String? coCd;
  final String? sapClass;
  final String? assetClassDesc;
  final String? apcAccount;
  final String? licensePlate;
  final String? vendor;
  final String? plant;
  final String? owner;
  final String? vehicleId;
  final String? subDepartment;
  final bool? isAvailable;
  final bool? isTagged;
  final bool? isWrittenOff;
  final String? itemType;
  final String? modelCode;
  final String? modelDesc;
  final String? modelYear;
  final String? company;
  final String? assetType;
  final String? warranty;
  final int? mileage;
  final DateTime? registrationDate;
  final String? serialNumber;
  final DateTime? lastMaintenanceDate;
  final DateTime? nextMaintenanceDate;
  final String? maintenanceSchedule;
  final String? assetNumber;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  // Check-out state. Written only by HistoryService in a transaction, so
  // these are read here and deliberately left out of [toJson].
  /// Uid of the operator who handed the item over.
  final String? checkedOutBy;
  final DateTime? checkedOutAt;

  /// Staff record the item was handed to (null for a free-text name or for
  /// check-outs made before staff hand-over existed).
  final String? checkedOutToId;
  final String? checkedOutToName;

  /// When the item is expected back (end of the chosen day), if a date was set.
  final DateTime? dueBackAt;

  bool get isCheckedOut => checkedOutBy != null && checkedOutBy!.isNotEmpty;

  bool isOverdueAt(DateTime now) =>
      isCheckedOut && dueBackAt != null && dueBackAt!.isBefore(now);

  bool get isOverdue => isOverdueAt(DateTime.now());

  /// Whole days until the item is due (negative when overdue), or null when
  /// it is not checked out or has no due date.
  int? daysUntilDue(DateTime now) {
    if (!isCheckedOut || dueBackAt == null) return null;
    final today = DateTime(now.year, now.month, now.day);
    final due = DateTime(dueBackAt!.year, dueBackAt!.month, dueBackAt!.day);
    return due.difference(today).inDays;
  }

  factory InventoryItem.fromJson(String id, Map<String, dynamic> json) {
    return InventoryItem(
      id: json['id'] as String? ?? id,
      assetId: _stringFromUnknown(json['assetId']) ?? _stringFromUnknown(json['qrCodeId']) ?? id,
      name: _stringFromUnknown(json['name']) ?? id,
      categoryId: _stringFromUnknown(json['categoryId']) ?? _stringFromUnknown(json['category']) ?? '',
      departmentId: _stringFromUnknown(json['departmentId']) ?? _stringFromUnknown(json['department']) ?? '',
      description: _stringFromUnknown(json['description']),
      quantity: _numFromUnknown(json['quantity'])?.toInt(),
      status: _stringFromUnknown(json['status']),
      locationId: _stringFromUnknown(json['locationId']) ?? _stringFromUnknown(json['location']),
      assignedTo: _stringFromUnknown(json['assignedTo']) ?? _stringFromUnknown(json['assignedStaff']),
      purchaseDate: _parseTimestamp(json['purchaseDate']),
      warrantyExpiry: _parseTimestamp(json['warrantyExpiry']),
      lastServicedAt: _parseTimestamp(json['lastServicedAt']),
      tags: _stringListFromUnknown(json['tags']),
      thumbnailUrl: _stringFromUnknown(json['thumbnailUrl']) ??
          _stringFromUnknown(json['imageUrl']) ??
          ((json['imageUrls'] as List?)?.isNotEmpty == true
              ? _stringFromUnknown((json['imageUrls'] as List).first)
              : null),
      qrCodeUrl: _stringFromUnknown(json['qrCodeUrl']),
      customFields: _mapFromUnknown(json['customFields']),
      supplier: _stringFromUnknown(json['supplier']) ??
          _stringFromUnknown(json['vendor']),
      variants: _stringFromUnknown(json['variants']),
      purchasePrice: _numFromUnknown(json['purchasePrice'])?.toDouble(),
      shelfLifeYears: _numFromUnknown(json['shelfLifeYears'])?.toInt(),
      coCd: _stringFromUnknown(json['coCd']) ?? _stringFromUnknown(json['cocd']),
      sapClass: _stringFromUnknown(json['sapClass']),
      assetClassDesc: _stringFromUnknown(json['assetClassDesc']),
      apcAccount: _stringFromUnknown(json['apcAcct']) ?? _stringFromUnknown(json['apcAccount']),
      licensePlate: _stringFromUnknown(json['licPlate']) ?? _stringFromUnknown(json['licensePlate']),
      vendor: _stringFromUnknown(json['vendor']),
      plant: _stringFromUnknown(json['plnt']) ?? _stringFromUnknown(json['plant']),
      owner: _stringFromUnknown(json['owner']),
      vehicleId: _stringFromUnknown(json['vehicleIdNumber']) ??
          _stringFromUnknown(json['vehicleIdNo']) ??
          _stringFromUnknown(json['vehicleId']),
      // Additional Firestore fields
      subDepartment: _stringFromUnknown(json['subDepartment']),
      isAvailable: _boolFromUnknown(json['isAvailable']),
      isTagged: _boolFromUnknown(json['isTagged']),
      isWrittenOff: _boolFromUnknown(json['isWrittenOff']),
      itemType: _stringFromUnknown(json['itemType']),
      modelCode: _stringFromUnknown(json['modelCode']),
      modelDesc: _stringFromUnknown(json['modelDesc']),
      modelYear: _stringFromUnknown(json['modelYear']),
      company: _stringFromUnknown(json['company']),
      assetType: _stringFromUnknown(json['assetType']),
      warranty: _stringFromUnknown(json['warranty']),
      mileage: _numFromUnknown(json['mileage'])?.toInt(),
      registrationDate: _parseTimestamp(json['registrationDate']),
      serialNumber: _stringFromUnknown(json['serialNumber']),
      lastMaintenanceDate: _parseTimestamp(json['lastMaintenanceDate']),
      nextMaintenanceDate: _parseTimestamp(json['nextMaintenanceDate']),
      maintenanceSchedule: _stringFromUnknown(json['maintenanceSchedule']),
      assetNumber: _stringFromUnknown(json['assetNumber']),
      createdAt: _parseTimestamp(json['createdAt']),
      updatedAt: _parseTimestamp(json['updatedAt']),
      checkedOutBy: _stringFromUnknown(json['checkedOutBy']),
      checkedOutAt: _parseTimestamp(json['checkedOutAt']),
      checkedOutToId: _stringFromUnknown(json['checkedOutToId']),
      checkedOutToName: _stringFromUnknown(json['checkedOutToName']),
      dueBackAt: _parseTimestamp(json['dueBackAt']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'assetId': assetId,
      'name': name,
      'categoryId': categoryId,
      'departmentId': departmentId,
      if (description != null) 'description': description,
      if (quantity != null) 'quantity': quantity,
      if (status != null) 'status': status,
      if (locationId != null) 'locationId': locationId,
      if (assignedTo != null) 'assignedTo': assignedTo,
      if (purchaseDate != null)
        'purchaseDate': Timestamp.fromDate(purchaseDate!),
      if (warrantyExpiry != null)
        'warrantyExpiry': Timestamp.fromDate(warrantyExpiry!),
      if (lastServicedAt != null)
        'lastServicedAt': Timestamp.fromDate(lastServicedAt!),
      if (tags.isNotEmpty) 'tags': tags,
      if (thumbnailUrl != null) 'thumbnailUrl': thumbnailUrl,
      if (qrCodeUrl != null) 'qrCodeUrl': qrCodeUrl,
      if (customFields != null) 'customFields': customFields,
      if (supplier != null) 'supplier': supplier,
      if (variants != null) 'variants': variants,
      if (purchasePrice != null) 'purchasePrice': purchasePrice,
      if (shelfLifeYears != null) 'shelfLifeYears': shelfLifeYears,
      if (coCd != null) 'coCd': coCd,
      if (sapClass != null) 'sapClass': sapClass,
      if (assetClassDesc != null) 'assetClassDesc': assetClassDesc,
      if (apcAccount != null) 'apcAcct': apcAccount,
      if (licensePlate != null) 'licPlate': licensePlate,
      if (vendor != null) 'vendor': vendor,
      if (plant != null) 'plnt': plant,
      if (owner != null) 'owner': owner,
      if (vehicleId != null) 'vehicleIdNumber': vehicleId,
      // Additional Firestore fields
      if (subDepartment != null) 'subDepartment': subDepartment,
      if (isAvailable != null) 'isAvailable': isAvailable,
      if (isTagged != null) 'isTagged': isTagged,
      if (isWrittenOff != null) 'isWrittenOff': isWrittenOff,
      if (itemType != null) 'itemType': itemType,
      if (modelCode != null) 'modelCode': modelCode,
      if (modelDesc != null) 'modelDesc': modelDesc,
      if (modelYear != null) 'modelYear': modelYear,
      if (company != null) 'company': company,
      if (assetType != null) 'assetType': assetType,
      if (warranty != null) 'warranty': warranty,
      if (mileage != null) 'mileage': mileage,
      if (registrationDate != null) 'registrationDate': Timestamp.fromDate(registrationDate!),
      if (serialNumber != null) 'serialNumber': serialNumber,
      if (lastMaintenanceDate != null) 'lastMaintenanceDate': Timestamp.fromDate(lastMaintenanceDate!),
      if (nextMaintenanceDate != null) 'nextMaintenanceDate': Timestamp.fromDate(nextMaintenanceDate!),
      if (maintenanceSchedule != null) 'maintenanceSchedule': maintenanceSchedule,
      if (assetNumber != null) 'assetNumber': assetNumber,
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
      if (updatedAt != null) 'updatedAt': Timestamp.fromDate(updatedAt!),
    };
  }

  /// [toJson] plus the check-out state, for the on-device list cache only.
  /// Never write this to Firestore: check-out state belongs to the
  /// check-in/out transaction.
  Map<String, dynamic> toCacheJson() {
    return {
      ...toJson(),
      if (checkedOutBy != null) 'checkedOutBy': checkedOutBy,
      if (checkedOutAt != null)
        'checkedOutAt': Timestamp.fromDate(checkedOutAt!),
      if (checkedOutToId != null) 'checkedOutToId': checkedOutToId,
      if (checkedOutToName != null) 'checkedOutToName': checkedOutToName,
      if (dueBackAt != null) 'dueBackAt': Timestamp.fromDate(dueBackAt!),
    };
  }
}

class Location extends FirestoreModel {
  const Location({
    required super.id,
    required this.name,
    this.address,
    this.notes,
    this.parentLocationId,
    this.isPrimary = false,
  });

  final String name;
  final String? address;
  final String? notes;
  final String? parentLocationId;
  final bool isPrimary;

  factory Location.fromJson(String id, Map<String, dynamic> json) {
    return Location(
      id: id,
      name: _stringFromUnknown(json['name']) ?? id,
      address: json['address'] as String?,
      notes: json['notes'] as String?,
      parentLocationId: json['parentLocationId'] as String?,
      isPrimary: json['isPrimary'] as bool? ?? false,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'name': name,
      if (address != null) 'address': address,
      if (notes != null) 'notes': notes,
      if (parentLocationId != null) 'parentLocationId': parentLocationId,
      'isPrimary': isPrimary,
    };
  }
}

class PermissionSet extends FirestoreModel {
  const PermissionSet({
    required super.id,
    required this.name,
    this.description,
    this.permissions = const [],
  });

  final String name;
  final String? description;
  final List<String> permissions;

  factory PermissionSet.fromJson(String id, Map<String, dynamic> json) {
    return PermissionSet(
      id: id,
      name: _stringFromUnknown(json['name']) ?? id,
      description: json['description'] as String?,
      permissions: _stringListFromUnknown(json['permissions']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'name': name,
      if (description != null) 'description': description,
      if (permissions.isNotEmpty) 'permissions': permissions,
    };
  }
}

class StaffMember extends FirestoreModel {
  const StaffMember({
    required super.id,
    required this.displayName,
    required this.email,
    this.role,
    this.phoneNumber,
    this.departmentId,
    this.permissionSetId,
    this.isActive = true,
    this.photoUrl,
    this.createdAt,
    this.lastSignIn,
  });

  final String displayName;
  final String email;
  final String? role;
  final String? phoneNumber;
  final String? departmentId;
  final String? permissionSetId;
  final bool isActive;
  final String? photoUrl;
  final DateTime? createdAt;
  final DateTime? lastSignIn;

  factory StaffMember.fromJson(String id, Map<String, dynamic> json) {
    // The roster holds records written by older tools, which keep the name
    // under `name`, the department under `department` and the phone under
    // `phone`. Showing the email beats showing the document id.
    final email = _stringFromUnknown(json['email']) ?? '';
    return StaffMember(
      id: id,
      displayName: _nameFromUnknown(json['displayName']) ??
          _nameFromUnknown(json['name']) ??
          _nameFromUnknown(json['fullName']) ??
          (email.trim().isEmpty ? id : email.trim()),
      email: email,
      role: _stringFromUnknown(json['role']),
      phoneNumber: _stringFromUnknown(json['phoneNumber']) ??
          _stringFromUnknown(json['phone']),
      departmentId: _stringFromUnknown(json['departmentId']) ??
          _stringFromUnknown(json['department']),
      permissionSetId: _stringFromUnknown(json['permissionSetId']),
      isActive: _boolFromUnknown(json['isActive']) ?? true,
      photoUrl: _stringFromUnknown(json['photoUrl']),
      createdAt: _parseTimestamp(json['createdAt']),
      lastSignIn: _parseTimestamp(json['lastSignIn']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'displayName': displayName,
      'email': email,
      if (role != null) 'role': role,
      if (phoneNumber != null) 'phoneNumber': phoneNumber,
      if (departmentId != null) 'departmentId': departmentId,
      if (permissionSetId != null) 'permissionSetId': permissionSetId,
      'isActive': isActive,
      if (photoUrl != null) 'photoUrl': photoUrl,
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
      if (lastSignIn != null) 'lastSignIn': Timestamp.fromDate(lastSignIn!),
    };
  }
}

class SubDepartment extends FirestoreModel {
  const SubDepartment({
    required super.id,
    required this.departmentId,
    required this.name,
    this.code,
    this.description,
    this.managerId,
    this.isActive = true,
  });

  final String departmentId;
  final String name;
  final String? code;
  final String? description;
  final String? managerId;
  final bool isActive;

  factory SubDepartment.fromJson(String id, Map<String, dynamic> json) {
    return SubDepartment(
      id: id,
      departmentId: json['departmentId'] as String? ?? '',
      name: _stringFromUnknown(json['name']) ?? id,
      code: json['code'] as String?,
      description: json['description'] as String?,
      managerId: json['managerId'] as String?,
      isActive: json['isActive'] as bool? ?? true,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'departmentId': departmentId,
      'name': name,
      if (code != null) 'code': code,
      if (description != null) 'description': description,
      if (managerId != null) 'managerId': managerId,
      'isActive': isActive,
    };
  }
}

class SystemSettings extends FirestoreModel {
  const SystemSettings({
    required super.id,
    this.companyName,
    this.logoUrl,
    this.defaultTimezone,
    this.supportEmail,
    this.qrPrefix,
    this.assetIdFormat,
    this.additional,
  });

  final String? companyName;
  final String? logoUrl;
  final String? defaultTimezone;
  final String? supportEmail;
  final String? qrPrefix;
  final String? assetIdFormat;
  final Map<String, dynamic>? additional;

  factory SystemSettings.fromJson(String id, Map<String, dynamic> json) {
    return SystemSettings(
      id: id,
      companyName: json['companyName'] as String?,
      logoUrl: json['logoUrl'] as String?,
      defaultTimezone: json['defaultTimezone'] as String?,
      supportEmail: json['supportEmail'] as String?,
      qrPrefix: json['qrPrefix'] as String?,
      assetIdFormat: json['assetIdFormat'] as String?,
      additional: (json['additional'] as Map<String, dynamic>?),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      if (companyName != null) 'companyName': companyName,
      if (logoUrl != null) 'logoUrl': logoUrl,
      if (defaultTimezone != null) 'defaultTimezone': defaultTimezone,
      if (supportEmail != null) 'supportEmail': supportEmail,
      if (qrPrefix != null) 'qrPrefix': qrPrefix,
      if (assetIdFormat != null) 'assetIdFormat': assetIdFormat,
      if (additional != null) 'additional': additional,
    };
  }
}

class AppUser extends FirestoreModel {
  const AppUser({
    required super.id,
    required this.email,
    required this.displayName,
    this.phoneNumber,
    this.departmentId,
    this.subDepartmentId,
    this.permissionSetId,
    this.isDisabled = false,
    this.photoUrl,
    this.lastSignIn,
    this.createdAt,
  });

  final String email;
  final String displayName;
  final String? phoneNumber;
  final String? departmentId;
  final String? subDepartmentId;
  final String? permissionSetId;
  final bool isDisabled;
  final String? photoUrl;
  final DateTime? lastSignIn;
  final DateTime? createdAt;

  factory AppUser.fromJson(String id, Map<String, dynamic> json) {
    // Handle both Firestore field names: 'name'/'displayName', 'department'/'departmentId', 'roleId'/'role'/'permissionSetId', 'isActive'/'isDisabled'
    // An account code means nothing to an admin; the email at least names
    // the person.
    final displayName = _nameFromUnknown(json['name']) ??
        _nameFromUnknown(json['displayName']) ??
        _nameFromUnknown(json['email']) ??
        id;
    final departmentId = json['department'] as String? ?? json['departmentId'] as String?;
    final roleId = json['roleId'] as String? ?? json['role'] as String? ?? json['permissionSetId'] as String?;
    final isActive = json['isActive'] as bool?;
    final isDisabled = isActive != null ? !isActive : (json['isDisabled'] as bool? ?? false);
    
    return AppUser(
      id: id,
      email: json['email'] as String? ?? '',
      displayName: displayName,
      phoneNumber: json['phoneNumber'] as String?,
      departmentId: departmentId,
      subDepartmentId: json['subDepartmentId'] as String?,
      permissionSetId: roleId,
      isDisabled: isDisabled,
      photoUrl: json['photoUrl'] as String?,
      lastSignIn: _parseTimestamp(json['lastSignIn']),
      createdAt: _parseTimestamp(json['createdAt']),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'email': email,
      'displayName': displayName,
      if (phoneNumber != null) 'phoneNumber': phoneNumber,
      if (departmentId != null) 'departmentId': departmentId,
      if (subDepartmentId != null) 'subDepartmentId': subDepartmentId,
      if (permissionSetId != null) 'permissionSetId': permissionSetId,
      'isDisabled': isDisabled,
      if (photoUrl != null) 'photoUrl': photoUrl,
      if (lastSignIn != null) 'lastSignIn': Timestamp.fromDate(lastSignIn!),
      if (createdAt != null) 'createdAt': Timestamp.fromDate(createdAt!),
    };
  }
}

class VehicleCheckInOut extends FirestoreModel {
  const VehicleCheckInOut({
    required super.id,
    required this.vehicleId,
    required this.userId,
    required this.action, // checkin or checkout
    this.odometer,
    this.notes,
    this.timestamp,
    this.expectedReturn,
    this.completed = false,
  });

  final String vehicleId;
  final String userId;
  final String action;
  final double? odometer;
  final String? notes;
  final DateTime? timestamp;
  final DateTime? expectedReturn;
  final bool completed;

  factory VehicleCheckInOut.fromJson(String id, Map<String, dynamic> json) {
    return VehicleCheckInOut(
      id: id,
      vehicleId: json['vehicleId'] as String? ?? '',
      userId: json['userId'] as String? ?? '',
      action: json['action'] as String? ?? 'checkout',
      odometer: (json['odometer'] as num?)?.toDouble(),
      notes: json['notes'] as String?,
      timestamp: _parseTimestamp(json['timestamp']),
      expectedReturn: _parseTimestamp(json['expectedReturn']),
      completed: json['completed'] as bool? ?? false,
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'vehicleId': vehicleId,
      'userId': userId,
      'action': action,
      if (odometer != null) 'odometer': odometer,
      if (notes != null) 'notes': notes,
      if (timestamp != null) 'timestamp': Timestamp.fromDate(timestamp!),
      if (expectedReturn != null)
        'expectedReturn': Timestamp.fromDate(expectedReturn!),
      'completed': completed,
    };
  }
}

class VehicleMaintenance extends FirestoreModel {
  const VehicleMaintenance({
    required super.id,
    required this.vehicleId,
    required this.type,
    required this.scheduledDate,
    this.completedDate,
    this.vendor,
    this.cost,
    this.notes,
    this.mileage,
  });

  final String vehicleId;
  final String type;
  final DateTime scheduledDate;
  final DateTime? completedDate;
  final String? vendor;
  final double? cost;
  final String? notes;
  final double? mileage;

  factory VehicleMaintenance.fromJson(String id, Map<String, dynamic> json) {
    return VehicleMaintenance(
      id: id,
      vehicleId: json['vehicleId'] as String? ?? '',
      type: json['type'] as String? ?? 'general',
      scheduledDate:
          _parseTimestamp(json['scheduledDate']) ?? DateTime.now(),
      completedDate: _parseTimestamp(json['completedDate']),
      vendor: json['vendor'] as String?,
      cost: (json['cost'] as num?)?.toDouble(),
      notes: json['notes'] as String?,
      mileage: (json['mileage'] as num?)?.toDouble(),
    );
  }

  @override
  Map<String, dynamic> toJson() {
    return {
      'vehicleId': vehicleId,
      'type': type,
      'scheduledDate': Timestamp.fromDate(scheduledDate),
      if (completedDate != null)
        'completedDate': Timestamp.fromDate(completedDate!),
      if (vendor != null) 'vendor': vendor,
      if (cost != null) 'cost': cost,
      if (notes != null) 'notes': notes,
      if (mileage != null) 'mileage': mileage,
    };
  }
}
