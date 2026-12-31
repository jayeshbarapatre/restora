import 'package:flutter/material.dart';
import '../services/api_client.dart';

class HomeShell extends StatefulWidget {
  final RestoraMobileClient client;
  final VoidCallback onSignedOut;

  const HomeShell({
    super.key,
    required this.client,
    required this.onSignedOut,
  });

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _tabIndex = 0;
  List<Map<String, dynamic>> _restaurants = [];
  List<Map<String, dynamic>> _branches = [];
  String? _restaurantId;
  String? _branchId;

  Map<String, dynamic>? _dashboard;
  List<Map<String, dynamic>> _orders = [];
  List<Map<String, dynamic>> _kitchenOrders = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _bootstrapContext();
  }

  Future<void> _bootstrapContext() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      if (widget.client.isSuperAdmin) {
        _restaurants = await widget.client.getPlatformRestaurants();
      } else {
        final seen = <String, Map<String, dynamic>>{};
        for (final a in widget.client.assignments) {
          final rid = a['restaurantId'] as String;
          seen[rid] = {'id': rid, 'name': a['restaurantName']};
        }
        _restaurants = seen.values.toList();
      }
      if (_restaurants.isNotEmpty) {
        _restaurantId = _restaurants.first['id'] as String;
        _branches = await widget.client.getBranches(_restaurantId!);
        if (_branches.isNotEmpty) {
          _branchId = _branches.first['id'] as String;
        }
      }
      await _refreshData();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _refreshData() async {
    setState(() => _error = null);
    try {
      if (widget.client.isSuperAdmin && _branchId == null) {
        _dashboard = await widget.client.getPlatformDashboard();
      } else if (_restaurantId != null && _branchId != null) {
        _dashboard = await widget.client.getBranchDashboard(
          _restaurantId!,
          _branchId!,
        );
        if (widget.client.hasPermission(
          'order.online:read',
          restaurantId: _restaurantId,
          branchId: _branchId,
        )) {
          _orders = await widget.client.getBranchOrders(
            _restaurantId!,
            _branchId!,
          );
        }
        if (widget.client.hasPermission(
          'order.kitchen:progress',
          restaurantId: _restaurantId,
          branchId: _branchId,
        )) {
          _kitchenOrders = await widget.client.getKitchenOrders(
            _restaurantId!,
            _branchId!,
          );
        }
      }
      if (mounted) setState(() {});
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _verifyUpiDialog(Map<String, dynamic> order) async {
    final utrCtrl = TextEditingController(
      text: (order['latestPayment']?['utrNumber'] as String?) ?? '',
    );
    final decision = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Verify UPI #${order['orderNumber']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Amount: ₹${order['totalAmount']}'),
            const SizedBox(height: 12),
            TextField(
              controller: utrCtrl,
              decoration: const InputDecoration(
                labelText: 'UTR Reference',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, 'REJECTED'),
            child: const Text('Reject'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, 'VERIFIED'),
            child: const Text('Verify Paid'),
          ),
        ],
      ),
    );
    if (decision != null && _restaurantId != null && _branchId != null) {
      try {
        await widget.client.verifyUpiPayment(
          _restaurantId!,
          _branchId!,
          order['id'] as String,
          decision,
          utrNumber: utrCtrl.text.trim(),
        );
        await _refreshData();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
      }
    }
  }

  Future<void> _dispatchDialog(Map<String, dynamic> order) async {
    String partner = 'PORTER';
    final refCtrl = TextEditingController();
    final riderCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text('Dispatch #${order['orderNumber']}'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                initialValue: partner,
                items: const ['PORTER', 'RAPIDO', 'UBER', 'SELF']
                    .map((p) => DropdownMenuItem(value: p, child: Text(p)))
                    .toList(),
                onChanged: (v) => setDialogState(() => partner = v ?? 'PORTER'),
                decoration: const InputDecoration(labelText: 'Partner'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: refCtrl,
                decoration: const InputDecoration(labelText: 'Booking Reference *'),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: riderCtrl,
                decoration: const InputDecoration(labelText: 'Rider Name'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Dispatch'),
            ),
          ],
        ),
      ),
    );
    if (ok == true &&
        refCtrl.text.trim().isNotEmpty &&
        _restaurantId != null &&
        _branchId != null) {
      try {
        await widget.client.dispatchOrder(
          _restaurantId!,
          _branchId!,
          order['id'] as String,
          partner: partner,
          bookingReference: refCtrl.text.trim(),
          riderName: riderCtrl.text.trim(),
        );
        await _refreshData();
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString())),
          );
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final userName = (widget.client.me?['user']?['fullName'] as String?) ?? 'User';

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Restora', style: TextStyle(fontWeight: FontWeight.w800)),
            Text(userName, style: const TextStyle(fontSize: 12)),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _refreshData,
            icon: const Icon(Icons.refresh),
            tooltip: 'Refresh',
          ),
          IconButton(
            onPressed: () async {
              await widget.client.logout();
              widget.onSignedOut();
            },
            icon: const Icon(Icons.logout),
            tooltip: 'Logout',
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_branches.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                    child: DropdownButtonFormField<String>(
                      initialValue: _branchId,
                      decoration: const InputDecoration(
                        labelText: 'Active Branch',
                        border: OutlineInputBorder(),
                        isDense: true,
                      ),
                      items: _branches
                          .map(
                            (b) => DropdownMenuItem<String>(
                              value: b['id'] as String,
                              child: Text('${b['name']} (${b['status']})'),
                            ),
                          )
                          .toList(),
                      onChanged: (val) {
                        setState(() => _branchId = val);
                        _refreshData();
                      },
                    ),
                  ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _error!,
                      style: const TextStyle(color: Colors.red),
                    ),
                  ),
                Expanded(child: _buildTabBody()),
              ],
            ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.dashboard), label: 'Dashboard'),
          NavigationDestination(icon: Icon(Icons.receipt_long), label: 'Orders'),
          NavigationDestination(icon: Icon(Icons.restaurant), label: 'Kitchen'),
          NavigationDestination(icon: Icon(Icons.local_shipping), label: 'Dispatch'),
        ],
      ),
    );
  }

  Widget _buildTabBody() {
    switch (_tabIndex) {
      case 0:
        return _buildDashboard();
      case 1:
        return _buildOrders();
      case 2:
        return _buildKitchen();
      default:
        return _buildDispatch();
    }
  }

  Widget _buildDashboard() {
    if (_dashboard == null) {
      return const Center(child: Text('No dashboard data available.'));
    }
    if (widget.client.isSuperAdmin && _dashboard!.containsKey('totals')) {
      final t = _dashboard!['totals'] as Map<String, dynamic>;
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _metricCard('Restaurants Active', '${t['restaurantsActive']}'),
          _metricCard('Branches Active', '${t['branchesActive']}'),
          _metricCard('Total Users', '${t['usersTotal']}'),
          const Card(
            child: ListTile(
              leading: Icon(Icons.lock_outline),
              title: Text('Financial Privacy Active'),
              subtitle: Text(
                'Super Admin sees operational metadata only unless granted.',
              ),
            ),
          ),
        ],
      );
    }

    final hasFin = _dashboard!['financialAccess'] == true;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        _metricCard(
          'Sales Today',
          hasFin ? '₹${_dashboard!['salesToday'] ?? '0.00'}' : 'Restricted',
        ),
        _metricCard(
          'Expenses Today',
          hasFin ? '₹${_dashboard!['expensesToday'] ?? '0.00'}' : 'Restricted',
        ),
        _metricCard('Orders Today', '${_dashboard!['ordersCount'] ?? 0}'),
        _metricCard('Pending Orders', '${_dashboard!['pendingOrdersCount'] ?? 0}'),
        _metricCard(
          'Inventory Alerts',
          '${_dashboard!['inventoryAlertsCount'] ?? 0}',
        ),
      ],
    );
  }

  Widget _metricCard(String title, String value) {
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        title: Text(title, style: const TextStyle(fontSize: 13)),
        trailing: Text(
          value,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
      ),
    );
  }

  Widget _buildOrders() {
    if (_orders.isEmpty) {
      return const Center(child: Text('No branch orders yet.'));
    }
    final canVerify = widget.client.hasPermission(
      'payment.upi:verify',
      restaurantId: _restaurantId,
      branchId: _branchId,
    );
    final canAccept = widget.client.hasPermission(
      'order.status:accept_dispatch',
      restaurantId: _restaurantId,
      branchId: _branchId,
    );

    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: _orders.length,
      itemBuilder: (ctx, idx) {
        final o = _orders[idx];
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      '#${o['orderNumber']} · ${o['status']}',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    Text(
                      '₹${o['totalAmount']}',
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text('${o['customerName']} (${o['customerPhone']}) · UPI: ${o['paymentStatus']}'),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: [
                    if (o['status'] == 'NEW' && canAccept)
                      FilledButton.tonal(
                        onPressed: () async {
                          await widget.client.updateOrderStatus(
                            _restaurantId!,
                            _branchId!,
                            o['id'] as String,
                            'ACCEPTED',
                          );
                          await _refreshData();
                        },
                        child: const Text('Accept'),
                      ),
                    if (o['paymentStatus'] != 'VERIFIED' && canVerify)
                      OutlinedButton(
                        onPressed: () => _verifyUpiDialog(o),
                        child: const Text('Verify UPI'),
                      ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildKitchen() {
    if (_kitchenOrders.isEmpty) {
      return const Center(child: Text('Kitchen queue is clear.'));
    }
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: _kitchenOrders.length,
      itemBuilder: (ctx, idx) {
        final o = _kitchenOrders[idx];
        final items = (o['items'] as List).cast<Map<String, dynamic>>();
        final status = o['status'] as String;
        final nextStatus = status == 'ACCEPTED'
            ? 'PREPARING'
            : status == 'PREPARING'
                ? 'READY'
                : null;
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '#${o['orderNumber']} — $status',
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 6),
                ...items.map(
                  (i) => Text('${i['quantity']}x ${i['itemNameSnapshot']}'),
                ),
                if (o['specialInstructions'] != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text(
                      'Note: ${o['specialInstructions']}',
                      style: const TextStyle(
                        color: Color(0xFFB45309),
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                if (nextStatus != null) ...[
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: () async {
                      await widget.client.updateOrderStatus(
                        _restaurantId!,
                        _branchId!,
                        o['id'] as String,
                        nextStatus,
                      );
                      await _refreshData();
                    },
                    child: Text('Move to $nextStatus'),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildDispatch() {
    final readyOrDispatched = _orders
        .where((o) => o['status'] == 'READY' || o['status'] == 'DISPATCHED')
        .toList();
    if (readyOrDispatched.isEmpty) {
      return const Center(child: Text('No orders awaiting dispatch.'));
    }
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: readyOrDispatched.length,
      itemBuilder: (ctx, idx) {
        final o = readyOrDispatched[idx];
        return Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: ListTile(
            title: Text('#${o['orderNumber']} (${o['status']})'),
            subtitle: Text('${o['customerName']} · ₹${o['totalAmount']}'),
            trailing: o['status'] == 'READY'
                ? FilledButton(
                    onPressed: () => _dispatchDialog(o),
                    child: const Text('Dispatch'),
                  )
                : OutlinedButton(
                    onPressed: () async {
                      await widget.client.updateOrderStatus(
                        _restaurantId!,
                        _branchId!,
                        o['id'] as String,
                        'COMPLETED',
                      );
                      await _refreshData();
                    },
                    child: const Text('Complete'),
                  ),
          ),
        );
      },
    );
  }
}
