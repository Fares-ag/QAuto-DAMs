import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/widgets/porcelain_dashboard.dart';

Widget _host(Widget child, {required double width}) {
  return MaterialApp(
    home: Scaffold(
      body: Align(
        alignment: Alignment.topLeft,
        child: SizedBox(
          width: width,
          child: SingleChildScrollView(child: child),
        ),
      ),
    ),
  );
}

void main() {
  group('PorcelainGrid column rules', () {
    test('stat cards: four wide, two on tablets and phones, one when tiny',
        () {
      expect(PorcelainGrid.statColumns(1180), 4);
      expect(PorcelainGrid.statColumns(860), 4);
      expect(PorcelainGrid.statColumns(700), 2);
      expect(PorcelainGrid.statColumns(350), 2);
      expect(PorcelainGrid.statColumns(260), 1);
    });

    test('menu tiles: three wide, two on tablets, one on phones', () {
      expect(PorcelainGrid.tileColumns(1180), 3);
      expect(PorcelainGrid.tileColumns(700), 2);
      expect(PorcelainGrid.tileColumns(350), 1);
    });
  });

  testWidgets('seven stat cards fill rows of four on a wide screen',
      (tester) async {
    tester.view.physicalSize = const Size(1400, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(_host(
      PorcelainGrid(
        columns: PorcelainGrid.statColumns,
        children: [
          for (var i = 0; i < 7; i++)
            PorcelainStatCard(value: '${i * 1234}', label: 'Stat $i'),
        ],
      ),
      width: 1180,
    ));

    final first = tester.getTopLeft(find.text('Stat 0'));
    final fourth = tester.getTopLeft(find.text('Stat 3'));
    final fifth = tester.getTopLeft(find.text('Stat 4'));
    expect(fourth.dy, first.dy, reason: 'four cards share the first row');
    expect(fifth.dy, greaterThan(first.dy), reason: 'the fifth wraps');
    expect(fifth.dx, first.dx);
    expect(tester.takeException(), isNull);
  });

  testWidgets('cards and tiles do not overflow at phone width',
      (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    var taps = 0;
    await tester.pumpWidget(_host(
      Column(
        children: [
          PorcelainGrid(
            columns: PorcelainGrid.statColumns,
            children: const [
              PorcelainStatCard(
                value: 'QAR 123,456,789.00M',
                label: 'Depreciation on every valued asset in the company',
                caption: '1,934 valued assets across all departments',
              ),
              PorcelainStatCard(value: '12.5%', label: 'Depreciation %'),
            ],
          ),
          const SizedBox(height: 12),
          PorcelainGrid(
            columns: PorcelainGrid.tileColumns,
            children: [
              PorcelainMenuTile(
                icon: Icons.code_outlined,
                label: 'Items Missing SAP Codes and Asset Numbers',
                description:
                    'Complete company code, class and account for each one',
                onTap: () => taps++,
              ),
            ],
          ),
        ],
      ),
      width: 320,
    ));

    expect(tester.takeException(), isNull);
    await tester.tap(find.byType(PorcelainMenuTile));
    expect(taps, 1);
  });

  test('chart palette is greys only and alternates light and dark', () {
    for (final color in PorcelainChart.series) {
      expect(color.r, closeTo(color.g, 0.02));
      expect(color.g, closeTo(color.b, 0.05));
    }
    // Neighbouring series must be told apart by lightness alone.
    for (var i = 0; i + 1 < PorcelainChart.series.length; i++) {
      final a = PorcelainChart.series[i].computeLuminance();
      final b = PorcelainChart.series[i + 1].computeLuminance();
      expect((a - b).abs(), greaterThan(0.08), reason: 'series $i and ${i + 1}');
    }
    expect(PorcelainChart.onSeries(PorcelainChart.series.first), Colors.white);
    expect(PorcelainChart.onSeries(const Color(0xFFE4E4E7)), PorcelainChart.ink);
  });
}
