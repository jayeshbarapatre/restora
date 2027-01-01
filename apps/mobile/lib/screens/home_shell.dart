import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../services/api_client.dart';
import '../services/push_service.dart';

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

  final PushService _push = PushService();
  late final AppLifecycleListener _lifecycle;

  /// Branch of a tapped alert that arrived before the branch list loaded.
  String? _alertBranchId;

  @override
  void initState() {
    super.initState();
    _bootstrapContext();
    // Catches up on anything that changed while the app was in the background.
    _lifecycle = AppLifecycleListener(
      onResume: () {
        if (!_loading) _refreshData();
      },
    );
    _push.start(widget.client, onAlert: _showAlert, onOpened: _openAlert);
  }

  @override
  void dispose() {
    _push.stop();
    _lifecycle.dispose();
    super.dispose();
  }

  void _showAlert(RemoteMessage message) {
    if (!mounted) return;
    final title = message.notification?.title ?? 'New order';
    final body = message.notification?.body ?? '';
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('$title\n$body'),
        duration: const Duration(seconds: 8),
        action: SnackBarAction(
          label: 'View',
          onPressed: () => _openAlert(message),
        ),
      ),
    );
    if (!_loading) _refreshData();
  }

  void _openAlert(RemoteMessage message) {
    if (!mounted) return;
    final branchId = message.data['branchId'] as String?;
    setState(() {
      _tabIndex = 1;
      if (_loading) {
        _alertBranchId = branchId;
      } else if (_branches.any((b) => b['id'] == branchId)) {
        _branchId = branchId;
      }
    });
    if (!_loading) _refreshData();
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
          _branchId = _branches.any((b) => b['id'] == _alertBranchId)
              ? _alertBranchId
              : _branches.first['id'] as String;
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
          NavigationDestination(icon: Icon(Icons.store_mall_directory), label: 'Branch'),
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
      case 3:
        return _buildDispatch();
      default:
        return _buildBranchSettings();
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

  Widget _buildBranchSettings() {
    if (_restaurantId == null || _branchId == null) {
      return const Center(child: Text('Select a branch first.'));
    }
    final branch = _branches.cast<Map<String, dynamic>?>().firstWhere(
          (b) => b?['id'] == _branchId,
          orElse: () => null,
        );
    if (branch == null) {
      return const Center(child: Text('Branch details not found.'));
    }

    final canEdit = widget.client.isSuperAdmin ||
        widget.client.hasPermission(
          'branch:create_manage',
          restaurantId: _restaurantId,
          branchId: _branchId,
        );

    final upiVpa = '${branch['upiVpa'] ?? ''}';
    final upiPayee = '${branch['upiPayeeName'] ?? branch['name'] ?? 'Restora'}';
    final qrData = upiVpa.trim().isNotEmpty
        ? 'upi://pay?pa=${Uri.encodeComponent(upiVpa.trim())}&pn=${Uri.encodeComponent(upiPayee.trim())}&cu=INR'
        : '';

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${branch['name']} — UPI & Scanner',
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 10),
                if (qrData.isNotEmpty)
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(6),
                        decoration: BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: QrImageView(data: qrData, size: 88),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('UPI ID: $upiVpa'),
                            const SizedBox(height: 4),
                            Text('Payee: $upiPayee'),
                            const SizedBox(height: 4),
                            const Text(
                              'Customer checkout QR updates automatically from this UPI ID.',
                              style: TextStyle(fontSize: 12, color: Colors.black54),
                            ),
                          ],
                        ),
                      ),
                    ],
                  )
                else
                  const Text('No UPI ID configured yet.'),
                const SizedBox(height: 12),
                Text('Address: ${branch['addressLine1'] ?? ''}'),
                if ('${branch['addressLine2'] ?? ''}'.isNotEmpty)
                  Text('${branch['addressLine2']}'),
                Text('${branch['city'] ?? ''}, ${branch['state'] ?? ''} ${branch['postalCode'] ?? ''}'),
                Text('Phone: ${branch['phone'] ?? ''}'),
                Text('Coordinates: ${branch['latitude']}, ${branch['longitude']}'),
                const SizedBox(height: 14),
                if (canEdit)
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton.icon(
                      icon: const Icon(Icons.edit),
                      label: const Text('Edit UPI, Scanner & Location'),
                      onPressed: () => _openEditBranchDialog(branch),
                    ),
                  )
                else
                  const Text(
                    'Only Branch Owners or authorized managers can edit branch UPI & location.',
                    style: TextStyle(fontSize: 12, color: Colors.black54),
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _openEditBranchDialog(Map<String, dynamic> branch) async {
    final upiCtrl = TextEditingController(text: '${branch['upiVpa'] ?? ''}');
    final payeeCtrl = TextEditingController(text: '${branch['upiPayeeName'] ?? ''}');
    final addr1Ctrl = TextEditingController(text: '${branch['addressLine1'] ?? ''}');
    final addr2Ctrl = TextEditingController(text: '${branch['addressLine2'] ?? ''}');
    final cityCtrl = TextEditingController(text: '${branch['city'] ?? ''}');
    final stateCtrl = TextEditingController(text: '${branch['state'] ?? ''}');
    final pinCtrl = TextEditingController(text: '${branch['postalCode'] ?? ''}');
    final phoneCtrl = TextEditingController(text: '${branch['phone'] ?? ''}');
    final latCtrl = TextEditingController(text: '${branch['latitude'] ?? ''}');
    final lonCtrl = TextEditingController(text: '${branch['longitude'] ?? ''}');
    bool saving = false;
    bool locating = false;
    String? dialogErr;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: Text('Edit ${branch['name']}'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (dialogErr != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(dialogErr!, style: const TextStyle(color: Colors.red, fontSize: 12)),
                  ),
                TextField(
                  controller: upiCtrl,
                  decoration: const InputDecoration(labelText: 'Branch UPI ID (VPA)'),
                ),
                TextField(
                  controller: payeeCtrl,
                  decoration: const InputDecoration(labelText: 'UPI Payee Name'),
                ),
                TextField(
                  controller: addr1Ctrl,
                  decoration: const InputDecoration(labelText: 'Address Line 1'),
                ),
                TextField(
                  controller: addr2Ctrl,
                  decoration: const InputDecoration(labelText: 'Address Line 2 / Landmark'),
                ),
                TextField(
                  controller: cityCtrl,
                  decoration: const InputDecoration(labelText: 'City'),
                ),
                TextField(
                  controller: stateCtrl,
                  decoration: const InputDecoration(labelText: 'State'),
                ),
                TextField(
                  controller: pinCtrl,
                  decoration: const InputDecoration(labelText: 'PIN Code'),
                ),
                TextField(
                  controller: phoneCtrl,
                  decoration: const InputDecoration(labelText: 'Branch Phone'),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: locating
                      ? null
                      : () async {
                          setDlgState(() {
                            locating = true;
                            dialogErr = null;
                          });
                          final q = [
                            addr1Ctrl.text.trim(),
                            cityCtrl.text.trim(),
                            stateCtrl.text.trim(),
                            pinCtrl.text.trim(),
                            'India',
                          ].where((s) => s.isNotEmpty).join(', ');
                          var coords = await widget.client.geocodeAddress(q);
                          coords ??= await widget.client.geocodeAddress(
                            '${cityCtrl.text.trim()}, ${pinCtrl.text.trim()}, India',
                          );
                          setDlgState(() {
                            locating = false;
                            if (coords != null) {
                              latCtrl.text = coords['lat']!.toStringAsFixed(6);
                              lonCtrl.text = coords['lon']!.toStringAsFixed(6);
                            } else {
                              dialogErr = 'Could not locate address on OpenStreetMap.';
                            }
                          });
                        },
                  icon: const Icon(Icons.location_searching),
                  label: Text(locating ? 'Finding...' : 'Find Location from Address'),
                ),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: latCtrl,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        decoration: const InputDecoration(labelText: 'Latitude'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: lonCtrl,
                        keyboardType: const TextInputType.numberWithOptions(decimal: true),
                        decoration: const InputDecoration(labelText: 'Longitude'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: saving ? null : () => Navigator.of(ctx).pop(),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      final lat = double.tryParse(latCtrl.text.trim());
                      final lon = double.tryParse(lonCtrl.text.trim());
                      if (lat == null || lon == null) {
                        setDlgState(() => dialogErr = 'Enter valid latitude and longitude.');
                        return;
                      }
                      setDlgState(() {
                        saving = true;
                        dialogErr = null;
                      });
                      try {
                        await widget.client.updateBranch(_restaurantId!, _branchId!, {
                          'addressLine1': addr1Ctrl.text.trim(),
                          'addressLine2': addr2Ctrl.text.trim().isEmpty ? null : addr2Ctrl.text.trim(),
                          'city': cityCtrl.text.trim(),
                          'state': stateCtrl.text.trim(),
                          'postalCode': pinCtrl.text.trim(),
                          'phone': phoneCtrl.text.trim(),
                          'latitude': lat,
                          'longitude': lon,
                          'upiVpa': upiCtrl.text.trim().isEmpty ? null : upiCtrl.text.trim(),
                          'upiPayeeName': payeeCtrl.text.trim().isEmpty ? null : payeeCtrl.text.trim(),
                        });
                        if (ctx.mounted) Navigator.of(ctx).pop();
                        _branches = await widget.client.getBranches(_restaurantId!);
                        if (mounted) {
                          setState(() {});
                          ScaffoldMessenger.of(context).showSnackBar(
                            const SnackBar(content: Text('Branch UPI & location updated.')),
                          );
                        }
                      } catch (e) {
                        setDlgState(() {
                          saving = false;
                          dialogErr = e.toString();
                        });
                      }
                    },
              child: Text(saving ? 'Saving...' : 'Save'),
            ),
          ],
        ),
      ),
    );
  }
}
