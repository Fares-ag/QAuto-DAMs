import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/firestore_models.dart';
import '../../services/firebase_services.dart';
import '../../theme/app_theme.dart';
import '../../widgets/offline_indicator.dart';
import '../../widgets/swipeable_tab_view.dart';
import '../alerts/alerts_screen.dart';
import '../items/items_screen.dart';
import '../profile/profile_screen.dart';
import '../qr/qr_scanner_screen.dart';
import 'today_screen.dart';

class RootShell extends StatefulWidget {
  const RootShell({super.key});

  @override
  State<RootShell> createState() => _RootShellState();
}

class _RootShellState extends State<RootShell> {
  int _selectedIndex = 0;
  final PageController _pageController = PageController();

  /// Only build tabs the user has visited (or is about to peek via swipe).
  /// Adjacent tabs are eagerly marked so the swipe-preview never shows blank.
  final Set<int> _visitedTabs = {0, 1};
  final Map<int, Widget> _pageCache = {};

  /// Drives the dot on the Alerts tab when a return is overdue.
  late final Stream<List<InventoryItem>> _checkedOut =
      context.read<CatalogService>().watchCheckedOutItems();

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  // 4 tabs split 2 + Scan + 2: [Today, Items] | Scan | [Alerts, Profile]
  static const _tabCount = 4;

  static const List<({IconData icon, IconData activeIcon, String label})>
      _tabs = [
    (
      icon: Icons.home_outlined,
      activeIcon: Icons.home_rounded,
      label: 'Today',
    ),
    (
      icon: Icons.inventory_2_outlined,
      activeIcon: Icons.inventory_2_rounded,
      label: 'Items',
    ),
    (
      icon: Icons.notifications_none_rounded,
      activeIcon: Icons.notifications_rounded,
      label: 'Alerts',
    ),
    (
      icon: Icons.person_outline_rounded,
      activeIcon: Icons.person_rounded,
      label: 'Profile',
    ),
  ];

  Widget _pageForIndex(int index) {
    if (!_visitedTabs.contains(index)) return const SizedBox.shrink();
    return _pageCache.putIfAbsent(index, () => switch (index) {
          0 => const TodayScreen(),
          1 => const ItemsScreen(),
          2 => const AlertsScreen(),
          3 => const ProfileScreen(),
          _ => const TodayScreen(),
        });
  }

  /// Mark [index] and its immediate neighbours as visited so the swipe-peek
  /// frame doesn't render an empty SizedBox while sliding.
  void _markVisited(int index) {
    _visitedTabs.add(index);
    if (index - 1 >= 0) _visitedTabs.add(index - 1);
    if (index + 1 < _tabCount) _visitedTabs.add(index + 1);
  }

  void _onDestinationSelected(int index) {
    setState(() {
      _selectedIndex = index;
      _markVisited(index);
    });
    // Jump (no animation) so far hops don't render every intermediate page.
    _pageController.jumpToPage(index);
  }

  void _onPageChanged(int index) {
    if (_selectedIndex == index) return;
    setState(() {
      _selectedIndex = index;
      _markVisited(index);
    });
  }

  void _openScanner() {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => const QrScannerScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      // Pages scroll underneath the floating bar.
      extendBody: true,
      body: Column(
        children: [
          const OfflineIndicator(),
          Expanded(
            child: SwipeableTabView(
              controller: _pageController,
              itemCount: _tabCount,
              onPageChanged: _onPageChanged,
              itemBuilder: (context, index) => _pageForIndex(index),
            ),
          ),
        ],
      ),
      bottomNavigationBar: SafeArea(
        minimum: const EdgeInsets.only(bottom: 14),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 8),
          child: StreamBuilder<List<InventoryItem>>(
            stream: _checkedOut,
            builder: (context, snapshot) {
              final now = DateTime.now();
              final hasOverdue = (snapshot.data ?? const <InventoryItem>[])
                  .any((item) => item.isOverdueAt(now));
              return _FloatingNavBar(
                selectedIndex: _selectedIndex,
                tabs: _tabs,
                alertsIndex: 2,
                showAlertDot: hasOverdue,
                onSelected: _onDestinationSelected,
                onScan: _openScanner,
              );
            },
          ),
        ),
      ),
    );
  }
}

/// White pill floating above the content: two tabs, the Scan button, two tabs.
class _FloatingNavBar extends StatelessWidget {
  const _FloatingNavBar({
    required this.selectedIndex,
    required this.tabs,
    required this.alertsIndex,
    required this.showAlertDot,
    required this.onSelected,
    required this.onScan,
  });

  final int selectedIndex;
  final List<({IconData icon, IconData activeIcon, String label})> tabs;
  final int alertsIndex;
  final bool showAlertDot;
  final ValueChanged<int> onSelected;
  final VoidCallback onScan;

  @override
  Widget build(BuildContext context) {
    Widget tab(int index) => Expanded(
          child: _NavButton(
            tab: tabs[index],
            selected: index == selectedIndex,
            showDot: index == alertsIndex && showAlertDot,
            onTap: () => onSelected(index),
          ),
        );

    return Container(
      height: 70,
      decoration: BoxDecoration(
        color: AppTheme.lightSurface,
        borderRadius: BorderRadius.circular(35),
        boxShadow: AppTheme.shadowMd,
      ),
      child: Row(
        children: [
          tab(0),
          tab(1),
          Expanded(
            child: Center(
              child: Semantics(
                button: true,
                label: 'Scan an item',
                child: Tooltip(
                  message: 'Scan',
                  child: Material(
                    color: AppTheme.primary,
                    shape: const CircleBorder(),
                    elevation: 6,
                    shadowColor: const Color(0x590A0A0A),
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: onScan,
                      child: const SizedBox(
                        width: 54,
                        height: 54,
                        child: Icon(Icons.qr_code_scanner_rounded,
                            color: Colors.white, size: 24),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
          tab(2),
          tab(3),
        ],
      ),
    );
  }
}

class _NavButton extends StatelessWidget {
  const _NavButton({
    required this.tab,
    required this.selected,
    required this.showDot,
    required this.onTap,
  });

  final ({IconData icon, IconData activeIcon, String label}) tab;
  final bool selected;
  final bool showDot;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? AppTheme.primary : AppTheme.lightTextTertiary;
    return Semantics(
      button: true,
      selected: selected,
      label: showDot ? '${tab.label}, overdue returns' : tab.label,
      excludeSemantics: true,
      child: Tooltip(
        message: tab.label,
        child: InkResponse(
          onTap: onTap,
          radius: 30,
          child: SizedBox(
            height: 56,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Icon(selected ? tab.activeIcon : tab.icon,
                        color: color, size: 24),
                    if (showDot)
                      Positioned(
                        top: -1,
                        right: -2,
                        child: Container(
                          width: 9,
                          height: 9,
                          decoration: BoxDecoration(
                            color: AppTheme.primary,
                            shape: BoxShape.circle,
                            border: Border.all(
                                color: AppTheme.lightSurface, width: 2),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                // The current tab is marked by a small ink dot, not a label.
                AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  width: 5,
                  height: 5,
                  decoration: BoxDecoration(
                    color: selected ? AppTheme.primary : Colors.transparent,
                    shape: BoxShape.circle,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
