// lib/services/asset_report_service.dart

import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../models/firestore_models.dart';

class AssetReportService {
  Future<Uint8List> buildSummaryReport(List<InventoryItem> items) async {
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
          ..._buildItemsTables(items),
        ],
      ),
    );

    return doc.save();
  }

  pw.Widget _buildSummary(List<InventoryItem> items) {
    final total = items.length;
    final active = items.where((item) => item.status == 'active').length;
    final assigned = items.where((item) => item.assignedTo != null).length;

    return pw.Column(
      crossAxisAlignment: pw.CrossAxisAlignment.start,
      children: [
        pw.Bullet(text: 'Total items: $total'),
        pw.Bullet(text: 'Active: $active'),
        pw.Bullet(text: 'Assigned: $assigned'),
      ],
    );
  }

  List<pw.Widget> _buildItemsTables(List<InventoryItem> items) {
    const int chunkSize = 250;
    final List<List<String>> data = items
        .map((item) => [
              item.assetId,
              item.name,
              item.departmentId,
              item.assignedTo ?? '-',
              item.status ?? '-',
            ])
        .toList();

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
