import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/services/firebase_services.dart';

void main() {
  // The live roster: records with the name under `name` and no displayName.
  // A query sorted by displayName returned none of them, which left the
  // check-out screen with nobody to hand an item to.
  final roster = [
    StaffMember.fromJson('zz9', {'name': 'omar Aziz', 'isActive': true}),
    StaffMember.fromJson('aa1', {'name': 'Mona Saleh', 'isActive': true}),
    StaffMember.fromJson('mm5', {'displayName': 'Lina Haddad'}),
    StaffMember.fromJson('kk3', {'name': 'Adel Noor', 'isActive': false}),
  ];

  test('keeps records that have no displayName field, in name order', () {
    final names =
        StaffService.arrangeStaff(roster).map((s) => s.displayName).toList();
    expect(names, ['Lina Haddad', 'Mona Saleh', 'omar Aziz']);
  });

  test('a record with no isActive field counts as active', () {
    final ids = StaffService.arrangeStaff(roster).map((s) => s.id);
    expect(ids, contains('mm5'));
  });

  test('includes inactive people when asked for everyone', () {
    final names = StaffService.arrangeStaff(roster, activeOnly: false)
        .map((s) => s.displayName)
        .toList();
    expect(names, ['Adel Noor', 'Lina Haddad', 'Mona Saleh', 'omar Aziz']);
  });

  test('people with the same name keep a stable order', () {
    final twins = [
      StaffMember.fromJson('b', {'name': 'Sara Noor'}),
      StaffMember.fromJson('a', {'name': 'Sara Noor'}),
    ];
    expect(StaffService.arrangeStaff(twins).map((s) => s.id), ['a', 'b']);
  });
}
