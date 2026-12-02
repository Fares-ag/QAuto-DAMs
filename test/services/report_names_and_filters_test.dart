import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/models/firestore_models.dart';
import 'package:q_auto_inventory/models/item_status.dart';
import 'package:q_auto_inventory/screens/approvals/approval_queue_screen.dart';
import 'package:q_auto_inventory/services/asset_report_service.dart';
import 'package:q_auto_inventory/services/name_directory.dart';
import 'package:q_auto_inventory/services/quarterly_report_service.dart';
import 'package:q_auto_inventory/services/report_filters.dart';

InventoryItem _item(
  String assetId, {
  String departmentId = 'dept-workshop',
  String categoryId = 'cat-electronics',
  String? status,
  String? assignedTo,
}) {
  return InventoryItem(
    id: assetId,
    assetId: assetId,
    name: 'Item $assetId',
    categoryId: categoryId,
    departmentId: departmentId,
    status: status,
    assignedTo: assignedTo,
  );
}

const _names = NameDirectory(
  categories: {'cat-electronics': 'Electronics'},
  departments: {'dept-workshop': 'Workshop', 'dept-old': 'Closed Depot'},
  locations: {'loc-b': 'Building B'},
  staff: {'staff-ahmed': 'Ahmed Ali'},
);

void main() {
  group('ReportFilters.matchesDepartment', () {
    const workshop = Department(id: 'dept-workshop', name: 'Workshop');
    const fleet = Department(id: 'dept-fleet', name: ' Fleet ');

    test('matches the document id', () {
      expect(ReportFilters.matchesDepartment(_item('A'), workshop), isTrue);
      expect(ReportFilters.matchesDepartment(_item('A'), fleet), isFalse);
    });

    test('matches a department stored by name, whatever its case', () {
      expect(
        ReportFilters.matchesDepartment(
            _item('A', departmentId: 'Workshop'), workshop),
        isTrue,
      );
      expect(
        ReportFilters.matchesDepartment(
            _item('A', departmentId: ' fleet'), fleet),
        isTrue,
      );
      expect(
        ReportFilters.matchesDepartment(
            _item('A', departmentId: 'FLEET'), fleet),
        isTrue,
      );
    });

    test('an item with no department matches none', () {
      expect(
        ReportFilters.matchesDepartment(_item('A', departmentId: ''), fleet),
        isFalse,
      );
    });
  });

  group('ReportFilters.matchesStatus', () {
    test('legacy "available" counts as active, ignoring case', () {
      expect(
          ReportFilters.matchesStatus(
              _item('A', status: 'available'), ItemStatus.active),
          isTrue);
      expect(
          ReportFilters.matchesStatus(
              _item('A', status: ' Active '), ItemStatus.active),
          isTrue);
      expect(
          ReportFilters.matchesStatus(
              _item('A', status: 'pending'), ItemStatus.active),
          isFalse);
    });

    test('every real status can be matched', () {
      for (final status in ItemStatus.all) {
        expect(
          ReportFilters.matchesStatus(
              _item('A', status: status.toUpperCase()), status),
          isTrue,
          reason: status,
        );
      }
      expect(
          ReportFilters.matchesStatus(_item('A'), ItemStatus.active), isFalse);
    });
  });

  group('ReportFilters.apply', () {
    const fleet = Department(id: 'dept-fleet', name: 'Fleet');
    final items = [
      _item('BY-ID', departmentId: 'dept-fleet', status: 'active'),
      _item('BY-NAME', departmentId: 'fleet', status: 'available'),
      _item('RETIRED', departmentId: 'Fleet', status: 'retired'),
      _item('OTHER', departmentId: 'dept-workshop', status: 'active'),
    ];

    List<String> ids(List<InventoryItem> list) =>
        list.map((i) => i.assetId).toList();

    test('no filter keeps everything', () {
      expect(ReportFilters.apply(items), hasLength(4));
      expect(ReportFilters.apply(items, status: ''), hasLength(4));
    });

    test('a department includes items that store its name', () {
      expect(ids(ReportFilters.apply(items, department: fleet)),
          ['BY-ID', 'BY-NAME', 'RETIRED']);
    });

    test('department and status together', () {
      expect(
        ids(ReportFilters.apply(items,
            department: fleet, status: ItemStatus.active)),
        ['BY-ID', 'BY-NAME'],
      );
      expect(
        ids(ReportFilters.apply(items, status: ItemStatus.retired)),
        ['RETIRED'],
      );
    });
  });

  group('AssetReportService', () {
    test('rows print the department and assignee names, not ids', () {
      expect(
        AssetReportService.itemRow(
            _item('QA-1', assignedTo: 'staff-ahmed', status: 'active'),
            _names),
        ['QA-1', 'Item QA-1', 'Workshop', 'Ahmed Ali', 'active'],
      );
    });

    test('an inactive department still has its name', () {
      expect(
        AssetReportService.itemRow(_item('QA-1', departmentId: 'dept-old'),
            _names)[2],
        'Closed Depot',
      );
    });

    test('values that are not known ids are printed as stored', () {
      final row = AssetReportService.itemRow(
          _item('QA-1', departmentId: 'fleet', assignedTo: 'Khalid'), _names);
      expect(row[2], 'fleet');
      expect(row[3], 'Khalid');
      expect(
        AssetReportService.itemRow(_item('QA-1', departmentId: ''), _names)
            .sublist(2),
        ['-', '-', '-'],
      );
    });

    test('Active uses the same rule as the quarterly report', () {
      final counts = AssetReportService.summaryCounts([
        _item('A', status: 'active'),
        _item('B', status: 'available'),
        _item('C', status: 'Active'),
        _item('D', status: 'pending', assignedTo: 'staff-ahmed'),
        _item('E', assignedTo: ''),
      ]);
      expect(counts.total, 5);
      expect(counts.active, 3);
      expect(counts.assigned, 1);
    });

    test('builds a PDF with names', () async {
      final bytes = await AssetReportService().buildSummaryReport(
        [_item('QA-1', assignedTo: 'staff-ahmed', status: 'active')],
        names: _names,
      );
      expect(bytes.length, greaterThan(500));
    });
  });

  group('QuarterlyReportService', () {
    test('Assigned To is the staff name, not the staff id', () {
      expect(
        QuarterlyReportService.assigneeLabel(
            _item('A', assignedTo: 'staff-ahmed'), _names),
        'Ahmed Ali',
      );
      expect(
        QuarterlyReportService.assigneeLabel(
            _item('A', assignedTo: 'Khalid'), _names),
        'Khalid',
      );
      expect(QuarterlyReportService.assigneeLabel(_item('A'), _names), '-');
    });

    test('builds a PDF with names', () async {
      final bytes = await QuarterlyReportService().buildQuarterlyReport(
        items: [_item('QA-1', assignedTo: 'staff-ahmed', status: 'available')],
        departments: const [Department(id: 'dept-workshop', name: 'Workshop')],
        categories: const [Category(id: 'cat-electronics', name: 'Electronics')],
        quarter: 4,
        year: 2026,
        names: _names,
      );
      expect(bytes.length, greaterThan(500));
    });
  });

  group('approvalCardDetails', () {
    final item = _item('QA-2025-0001');

    test('shows names in place of the stored ids', () {
      expect(approvalCardDetails(item, _names),
          'QA-2025-0001 · Electronics · Workshop');
    });

    test('shows only the asset id until the names have loaded', () {
      expect(approvalCardDetails(item, null), 'QA-2025-0001');
    });

    test('keeps a name that older data stored where an id belongs', () {
      expect(
        approvalCardDetails(
            _item('QA-1', categoryId: 'Vehicles', departmentId: ''), _names),
        'QA-1 · Vehicles',
      );
    });
  });
}
