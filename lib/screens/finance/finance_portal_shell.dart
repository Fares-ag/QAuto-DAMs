import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../theme/app_theme.dart';
import '../../widgets/offline_indicator.dart';
import '../../widgets/swipeable_tab_view.dart';
import '../items/items_screen.dart';
import '../qr/qr_scanner_screen.dart';
import 'finance_dashboard_screen.dart';

/// Finance Portal Shell - Custom navigation for finance users.
///
/// On a wide screen the two sections sit in a left rail; on a phone they are
/// in the same floating white bar the operator app uses, with Scan in the
/// middle.
class FinancePortalShell extends StatefulWidget {
  const FinancePortalShell({super.key});

  @override
  State<FinancePortalShell> createState() => _FinancePortalShellState();
}

class _FinancePortalShellState extends State<FinancePortalShell> {
  static const int _tabCount = 2;

  /// From this width up, navigation moves to the left rail.
  static const double _railBreakpoint = 900;

  static const List<({IconData icon, IconData activeIcon, String label})>
      _tabs = [
    (
      icon: Icons.account_balance_outlined,
      activeIcon: Icons.account_balance_rounded,
      label: 'Finance',
    ),
    (
      icon: Icons.inventory_2_outlined,
      activeIcon: Icons.inventory_2_rounded,
      label: 'Items',
    ),
  ];

  int _selectedIndex = 0;
  final PageController _pageController = PageController();

  /// Only build tabs after first visit. Adjacent tabs are pre-marked so the
  /// swipe-peek frame never renders an empty SizedBox while sliding.
  final Set<int> _visitedTabs = {0, 1};
  final Map<int, Widget> _pageCache = {};

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  Widget _pageForIndex(int index) {
    if (!_visitedTabs.contains(index)) {
      return const SizedBox.shrink();
    }
    return _pageCache.putIfAbsent(index, () {
      switch (index) {
        case 0:
          return const FinanceDashboardScreen();
        case 1:
          return const ItemsScreen();
        default:
          return const FinanceDashboardScreen();
      }
    });
  }

  void _markVisited(int index) {
    _visitedTabs.add(index);
    if (index - 1 >= 0) _visitedTabs.add(index - 1);
    if (index + 1 < _tabCount) _visitedTabs.add(index + 1);
  }

  void _onItemTapped(int index) {
    setState(() {
      _selectedIndex = index;
      _markVisited(index);
    });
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
    final wide = MediaQuery.sizeOf(context).width >= _railBreakpoint;

    final pages = Column(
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
    );

    // One tree for both layouts, with the pages keyed, so resizing the window
    // across the breakpoint keeps the open tab and its scroll position.
    return Scaffold(
      // On a phone, pages scroll underneath the floating bar.
      extendBody: !wide,
      body: Row(
        children: [
          if (wide)
            _FinanceRail(
              tabs: _tabs,
              selectedIndex: _selectedIndex,
              onSelected: _onItemTapped,
              onScan: _openScanner,
            ),
          Expanded(key: const ValueKey('finance-pages'), child: pages),
        ],
      ),
      bottomNavigationBar: wide
          ? null
          : SafeArea(
              minimum: const EdgeInsets.only(bottom: 14),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(18, 8, 18, 8),
                child: _FinanceFloatingBar(
                  tabs: _tabs,
                  selectedIndex: _selectedIndex,
                  onSelected: _onItemTapped,
                  onScan: _openScanner,
                ),
              ),
            ),
    );
  }
}

/// Left rail for wide screens: logo, pill-shaped sections, Scan at the foot.
class _FinanceRail extends StatelessWidget {
  const _FinanceRail({
    required this.tabs,
    required this.selectedIndex,
    required this.onSelected,
    required this.onScan,
  });

  final List<({IconData icon, IconData activeIcon, String label})> tabs;
  final int selectedIndex;
  final ValueChanged<int> onSelected;
  final VoidCallback onScan;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      right: false,
      child: SizedBox(
        width: 232,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 28, 12, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.only(left: 8),
                child: Row(
                  children: [
                    SvgPicture.asset('assets/QAuto Logo.svg',
                        width: 28, height: 28, excludeFromSemantics: true),
                    const SizedBox(width: 10),
                    SvgPicture.asset('assets/QAuto Word.svg',
                        height: 20, semanticsLabel: 'Q-Auto'),
                  ],
                ),
              ),
              const Padding(
                padding: EdgeInsets.fromLTRB(8, 10, 0, 28),
                child: Text(
                  'Finance portal',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.lightTextSecondary,
                  ),
                ),
              ),
              for (var i = 0; i < tabs.length; i++) ...[
                if (i > 0) const SizedBox(height: 6),
                _RailItem(
                  icon: i == selectedIndex ? tabs[i].activeIcon : tabs[i].icon,
                  label: tabs[i].label,
                  selected: i == selectedIndex,
                  onTap: () => onSelected(i),
                ),
              ],
              const Spacer(),
              _RailItem(
                icon: Icons.qr_code_scanner_rounded,
                label: 'Scan QR code',
                selected: false,
                onTap: onScan,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RailItem extends StatelessWidget {
  const _RailItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final foreground = selected ? Colors.white : AppTheme.primary;
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? AppTheme.primary : Colors.transparent,
        shape: const StadiumBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            height: 48,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                children: [
                  Icon(icon, size: 20, color: foreground),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight:
                            selected ? FontWeight.w800 : FontWeight.w600,
                        color: foreground,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// White pill floating above the content: Finance, the Scan button, Items.
class _FinanceFloatingBar extends StatelessWidget {
  const _FinanceFloatingBar({
    required this.tabs,
    required this.selectedIndex,
    required this.onSelected,
    required this.onScan,
  });

  final List<({IconData icon, IconData activeIcon, String label})> tabs;
  final int selectedIndex;
  final ValueChanged<int> onSelected;
  final VoidCallback onScan;

  @override
  Widget build(BuildContext context) {
    Widget tab(int index) => Expanded(
          child: _NavigationButton(
            tab: tabs[index],
            selected: index == selectedIndex,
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
          Semantics(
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
          tab(1),
        ],
      ),
    );
  }
}

class _NavigationButton extends StatelessWidget {
  const _NavigationButton({
    required this.tab,
    required this.selected,
    required this.onTap,
  });

  final ({IconData icon, IconData activeIcon, String label}) tab;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? AppTheme.primary : AppTheme.lightTextTertiary;
    return Semantics(
      button: true,
      selected: selected,
      child: InkResponse(
        onTap: onTap,
        radius: 44,
        child: SizedBox(
          height: 56,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(selected ? tab.activeIcon : tab.icon,
                  color: color, size: 22),
              const SizedBox(width: 8),
              Text(
                tab.label,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                  color: color,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
