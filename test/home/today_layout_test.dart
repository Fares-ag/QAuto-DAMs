import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:q_auto_inventory/screens/home/today_screen.dart';

void main() {
  group('untilNextMinute', () {
    test('runs to the start of the next minute', () {
      expect(untilNextMinute(DateTime(2026, 12, 10, 14, 30)),
          const Duration(minutes: 1));
      expect(untilNextMinute(DateTime(2026, 12, 10, 14, 30, 59, 500)),
          const Duration(milliseconds: 500));
      expect(untilNextMinute(DateTime(2026, 12, 10, 23, 59, 30)),
          const Duration(seconds: 30));
    });

    test('is never zero or negative, so the timer cannot spin', () {
      for (var second = 0; second < 60; second++) {
        final wait =
            untilNextMinute(DateTime(2026, 12, 10, 9, 0, second, 999, 999));
        expect(wait > Duration.zero, isTrue, reason: 'second $second');
        expect(wait <= const Duration(minutes: 1), isTrue);
      }
    });
  });

  group('TodayScanHero', () {
    // The page gives the card the screen width less 22px each side.
    Future<void> pumpHero(
      WidgetTester tester, {
      required double width,
      required double textScale,
    }) async {
      tester.view.physicalSize = Size(width, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(MaterialApp(
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context)
              .copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
        home: Scaffold(
          body: ListView(
            padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 16),
            children: [TodayScanHero(onTap: () {})],
          ),
        ),
      ));
      await tester.pump();
    }

    Rect circleRect(WidgetTester tester) => tester.getRect(find
        .ancestor(
          of: find.byIcon(Icons.qr_code_scanner_rounded),
          matching: find.byType(Container),
        )
        .first);

    for (final width in [320.0, 360.0, 412.0]) {
      for (final scale in [1.0, 1.15, 1.3, 2.0]) {
        testWidgets('nothing overflows or overlaps at $width px, text x$scale',
            (tester) async {
          await pumpHero(tester, width: width, textScale: scale);

          expect(tester.takeException(), isNull,
              reason: 'no "BOTTOM OVERFLOWED" error');

          final hero = tester.getRect(find.byType(TodayScanHero));
          final circle = circleRect(tester);
          final title = tester.getRect(find.text('Scan an item'));
          final subtitle =
              tester.getRect(find.textContaining('Check out'));

          expect(hero.height, greaterThanOrEqualTo(160));
          expect(circle.size, const Size(60, 60));
          // Pinned 24px in from the bottom-right corner, fully inside.
          expect(circle.right, moreOrLessEquals(hero.right - 24));
          expect(circle.bottom, moreOrLessEquals(hero.bottom - 24));
          expect(circle.top, greaterThanOrEqualTo(hero.top + 24));
          // The text stays inside the card and clear of the circle.
          expect(subtitle.bottom, lessThanOrEqualTo(hero.bottom - 24 + 0.01));
          expect(circle.overlaps(subtitle), isFalse);
          expect(circle.overlaps(title), isFalse);
        });
      }
    }

    testWidgets('keeps its 160px height at the normal text size',
        (tester) async {
      await pumpHero(tester, width: 412, textScale: 1);

      expect(tester.getSize(find.byType(TodayScanHero)).height, 160);
    });

    testWidgets('tapping anywhere on it opens the scanner', (tester) async {
      var taps = 0;
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: ListView(children: [TodayScanHero(onTap: () => taps++)]),
        ),
      ));

      await tester.tap(find.text('Scan an item'));
      await tester.tap(find.byIcon(Icons.qr_code_scanner_rounded));

      expect(taps, 2);
    });
  });
}
