// lib/services/asset_report_service.dart

import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../models/firestore_models.dart';
import '../models/item_status.dart';
import 'name_directory.dart';

class AssetReportService {
  /// Builds the Complete (or one department's) assets PDF.
  ///
  /// [names] turns the department and assignee ids an item stores into the
  /// names people know; without it the stored values are printed.
  Future<Uint8List> buildSummaryReport(
    List<InventoryItem> items, {
    NameDirectory names = NameDirectory.empty,
  }) async {
    final doc = pw.Document();

    doc.addPage(
      pw.MultiPage(
        pageFormat: PdfPageFormat.a4,
        margin: const pw.EdgeInsets.all(24),
        // Default is 20 pages (~650 rows); large inventories need more.
        maxPages: 10000,
        build: (context) => [
          pw.Text('Inventory Summary',
              style: pw.TextStyle(
                fontSize: 20,
                fontWeight: pw.FontWeight.bold,
              )),
          pw.SizedBox(height: 12),
          _buildSummary(items),
          pw.SizedBox(height: 24),
          pw.Text('Items',
              style: pw.TextStyle(
                fontSize: 16,
                fontWeight: pw.FontWeight.bold,
              )),
          pw.SizedBox(height: 12),
          // Tables go straight into the MultiPage list so they can span pages.
          // Wrapping them in a Column makes layout loop forever once a table
          // is taller than one page.
          ..._buildItemsTables(items, names),
        ],
      ),
    );

    return doc.save();
  }

  /// The three totals at the top of the report.
  ///
  /// "Active" uses [ItemStatus.isActive], the same rule as the quarterly
  /// report, so legacy "available" and "Active" count too.
  static ({int total, int active, int assigned}) summaryCounts(
    List<InventoryItem> items,
  ) {
    return (
      total: items.length,
      active: items.where((item) => ItemStatus.isActive(item.status)).length,
      assigned: items
          .where((item) => (item.assignedTo ?? '').trim().isNotEmpty)
          .length,
    );
  }

  /// One table row: asset id, name, department, assigned to, status.
  static List<String> itemRow(InventoryItem item, NameDirectory names) {
    return [
      item.assetId,
      item.name,
      names.department(item.departmentId, fallback: '-'),
      names.assignee(item.assignedTo, fallback: '-'),
      item.status ?? '-',
    ];
  }

  pw.Widget _buildSummary(List<InventoryItem> items) {
    final counts = summaryCounts(items);

    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.start,
      children: [
        pw.Bullet(text: 'Total items: ${counts.total}'),
        pw.Bullet(text: 'Active: ${counts.active}'),
        pw.Bullet(text: 'Assigned: ${counts.assigned}'),
      ],
    );
  }

  List<pw.Widget> _buildItemsTables(
    List<InventoryItem> items,
    NameDirectory names,
  ) {
    const int chunkSize = 250;
    final List<List<String>> data =
        items.map((item) => itemRow(item, names)).toList();

    return [
      for (int i = 0; i < data.length; i += chunkSize)
        pw.TableHelper.fromTextArray(
          headers: const [
            'Asset ID',
            'Name',
            'Department',
            'Assigned To',
            'Status'
          ],
          data: data.skip(i).take(chunkSize).toList(),
          headerStyle: pw.TextStyle(fontWeight: pw.FontWeight.bold),
          cellAlignment: pw.Alignment.centerLeft,
          headerDecoration: const pw.BoxDecoration(color: PdfColors.grey300),
          cellAlignments: const {
            0: pw.Alignment.centerLeft,
            1: pw.Alignment.centerLeft,
            2: pw.Alignment.centerLeft,
            3: pw.Alignment.centerLeft,
            4: pw.Alignment.centerLeft,
          },
        ),
    ];
  }
}
