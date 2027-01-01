import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class ApiException implements Exception {
  final int statusCode;
  final String code;
  final String message;

  ApiException(this.statusCode, this.code, this.message);

  @override
  String toString() => message;
}

class RestoraMobileClient {
  static const String defaultBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://restora-api-ogbm.onrender.com/api/v1',
  );

  static const _kBaseUrlPref = 'restora_api_base_url';
  static const _kAccessTokenKey = 'restora_access_token';
  static const _kRefreshTokenKey = 'restora_refresh_token';

  final FlutterSecureStorage _secureStorage = const FlutterSecureStorage();
  String _baseUrl = defaultBaseUrl;
  String? _accessToken;
  String? _refreshToken;
  Map<String, dynamic>? me;

  String get baseUrl => _baseUrl;
  bool get isAuthenticated => _accessToken != null && me != null;

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    final savedUrl = prefs.getString(_kBaseUrlPref);
    if (savedUrl != null && savedUrl.trim().isNotEmpty) {
      _baseUrl = savedUrl.trim().replaceAll(RegExp(r'/+$'), '');
    }
    _accessToken = await _secureStorage.read(key: _kAccessTokenKey);
    _refreshToken = await _secureStorage.read(key: _kRefreshTokenKey);
    if (_accessToken != null) {
      try {
        await fetchMe();
      } catch (_) {
        await clearSession();
      }
    }
  }

  Future<void> setBaseUrl(String url) async {
    final cleaned = url.trim().replaceAll(RegExp(r'/+$'), '');
    _baseUrl = cleaned.isEmpty ? defaultBaseUrl : cleaned;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_kBaseUrlPref, _baseUrl);
  }

  Future<void> clearSession() async {
    _accessToken = null;
    _refreshToken = null;
    me = null;
    await _secureStorage.delete(key: _kAccessTokenKey);
    await _secureStorage.delete(key: _kRefreshTokenKey);
  }

  bool get isSuperAdmin => me?['user']?['isSuperAdmin'] == true;

  List<Map<String, dynamic>> get assignments {
    final raw = me?['assignments'];
    if (raw is List) {
      return raw.cast<Map<String, dynamic>>();
    }
    return const [];
  }

  List<Map<String, dynamic>> get financialGrants {
    final raw = me?['financialAccessGrants'];
    if (raw is List) {
      return raw.cast<Map<String, dynamic>>();
    }
    return const [];
  }

  bool hasPermission(
    String permission, {
    String? restaurantId,
    String? branchId,
  }) {
    if (me == null) return false;
    if (isSuperAdmin) {
      const superNonFin = {
        'platform.restaurant:manage',
        'restaurant.profile:manage',
        'branch:create_manage',
        'branch.settings:delivery_upi',
        'user.branch:manage',
        'notification:read',
        'audit_log:read',
        'backup.platform:manage',
      };
      if (superNonFin.contains(permission)) return true;
      if (branchId != null) {
        return financialGrants.any(
          (g) =>
              g['branchId'] == branchId &&
              (restaurantId == null || g['restaurantId'] == restaurantId),
        );
      }
      return false;
    }

    return assignments.any((a) {
      if (restaurantId != null && a['restaurantId'] != restaurantId) {
        return false;
      }
      if (branchId != null &&
          a['branchId'] != null &&
          a['branchId'] != branchId) {
        return false;
      }
      final perms = (a['permissions'] as List?) ?? const [];
      return perms.contains(permission);
    });
  }

  Future<dynamic> request(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool retryOn401 = true,
  }) async {
    final uri = Uri.parse('$_baseUrl$path');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      'X-Client-Platform': 'MOBILE_APP',
      if (_accessToken != null) 'Authorization': 'Bearer $_accessToken',
    };

    final encodedBody = body != null ? jsonEncode(body) : null;
    late http.Response res;
    switch (method.toUpperCase()) {
      case 'GET':
        res = await http.get(uri, headers: headers).timeout(const Duration(seconds: 15));
        break;
      case 'POST':
        res = await http
            .post(uri, headers: headers, body: encodedBody)
            .timeout(const Duration(seconds: 15));
        break;
      case 'PATCH':
        res = await http
            .patch(uri, headers: headers, body: encodedBody)
            .timeout(const Duration(seconds: 15));
        break;
      case 'PUT':
        res = await http
            .put(uri, headers: headers, body: encodedBody)
            .timeout(const Duration(seconds: 15));
        break;
      default:
        throw ApiException(400, 'INVALID_METHOD', 'Unsupported HTTP method');
    }

    if (res.statusCode == 401 && retryOn401 && _refreshToken != null) {
      final refreshed = await _tryRefresh();
      if (refreshed) {
        return request(method, path, body: body, retryOn401: false);
      }
    }

    final decoded = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400 || decoded['success'] != true) {
      final err = (decoded['error'] as Map<String, dynamic>?) ?? {};
      throw ApiException(
        res.statusCode,
        (err['code'] as String?) ?? 'REQUEST_FAILED',
        (err['message'] as String?) ?? 'Request failed (${res.statusCode})',
      );
    }
    return decoded['data'];
  }

  Future<bool> _tryRefresh() async {
    if (_refreshToken == null) return false;
    try {
      final uri = Uri.parse('$_baseUrl/auth/refresh');
      final res = await http
          .post(
            uri,
            headers: const {
              'Content-Type': 'application/json',
              'X-Client-Platform': 'MOBILE_APP',
            },
            body: jsonEncode({'refreshToken': _refreshToken}),
          )
          .timeout(const Duration(seconds: 12));
      if (res.statusCode != 200) {
        await clearSession();
        return false;
      }
      final json = jsonDecode(res.body) as Map<String, dynamic>;
      final data = json['data'] as Map<String, dynamic>?;
      final nextAccess = data?['accessToken'] as String?;
      final nextRefresh = data?['refreshToken'] as String?;
      if (nextAccess == null) {
        await clearSession();
        return false;
      }
      _accessToken = nextAccess;
      if (nextRefresh != null) _refreshToken = nextRefresh;
      await _secureStorage.write(key: _kAccessTokenKey, value: _accessToken);
      if (_refreshToken != null) {
        await _secureStorage.write(key: _kRefreshTokenKey, value: _refreshToken);
      }
      return true;
    } catch (_) {
      await clearSession();
      return false;
    }
  }

  Future<void> login(String identifier, String password) async {
    final data = await request(
      'POST',
      '/auth/login',
      body: {
        'identifier': identifier.trim(),
        'password': password,
        'clientPlatform': 'MOBILE_APP',
      },
      retryOn401: false,
    ) as Map<String, dynamic>;

    _accessToken = data['accessToken'] as String?;
    _refreshToken = data['refreshToken'] as String?;
    if (_accessToken != null) {
      await _secureStorage.write(key: _kAccessTokenKey, value: _accessToken);
    }
    if (_refreshToken != null) {
      await _secureStorage.write(key: _kRefreshTokenKey, value: _refreshToken);
    }
    await fetchMe();
  }

  Future<void> logout() async {
    try {
      await request(
        'POST',
        '/auth/logout',
        body: {
          if (_refreshToken != null) 'refreshToken': _refreshToken,
        },
        retryOn401: false,
      );
    } catch (_) {
      // ignore network error during logout
    } finally {
      await clearSession();
    }
  }

  Future<Map<String, dynamic>> fetchMe() async {
    final data = await request('GET', '/auth/me') as Map<String, dynamic>;
    me = data;
    return data;
  }

  Future<void> registerPushDevice(String token) async {
    await request('PUT', '/notifications/devices', body: {'token': token});
  }

  Future<List<Map<String, dynamic>>> getPlatformRestaurants() async {
    final list = await request('GET', '/platform/restaurants?page=1&limit=50')
        as List<dynamic>;
    return list.cast<Map<String, dynamic>>();
  }

  Future<List<Map<String, dynamic>>> getBranches(String restaurantId) async {
    final list = await request('GET', '/restaurants/$restaurantId/branches')
        as List<dynamic>;
    return list.cast<Map<String, dynamic>>();
  }

  Future<Map<String, dynamic>> getPlatformDashboard() async {
    return await request('GET', '/platform/dashboard') as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> getBranchDashboard(
    String restaurantId,
    String branchId,
  ) async {
    return await request(
      'GET',
      '/restaurants/$restaurantId/branches/$branchId/dashboard',
    ) as Map<String, dynamic>;
  }

  Future<List<Map<String, dynamic>>> getBranchOrders(
    String restaurantId,
    String branchId,
  ) async {
    final list = await request(
      'GET',
      '/restaurants/$restaurantId/branches/$branchId/orders',
    ) as List<dynamic>;
    return list.cast<Map<String, dynamic>>();
  }

  Future<List<Map<String, dynamic>>> getKitchenOrders(
    String restaurantId,
    String branchId,
  ) async {
    final list = await request(
      'GET',
      '/restaurants/$restaurantId/branches/$branchId/kitchen/orders',
    ) as List<dynamic>;
    return list.cast<Map<String, dynamic>>();
  }

  Future<void> updateOrderStatus(
    String restaurantId,
    String branchId,
    String orderId,
    String toStatus,
  ) async {
    await request(
      'PATCH',
      '/restaurants/$restaurantId/branches/$branchId/orders/$orderId/status',
      body: {'toStatus': toStatus},
    );
  }

  Future<void> verifyUpiPayment(
    String restaurantId,
    String branchId,
    String orderId,
    String decision, {
    String? utrNumber,
    String? reason,
  }) async {
    await request(
      'POST',
      '/restaurants/$restaurantId/branches/$branchId/orders/$orderId/payment-verify',
      body: {
        'decision': decision,
        if (utrNumber != null && utrNumber.isNotEmpty) 'utrNumber': utrNumber,
        if (reason != null && reason.isNotEmpty) 'reason': reason,
      },
    );
  }

  Future<void> dispatchOrder(
    String restaurantId,
    String branchId,
    String orderId, {
    required String partner,
    required String bookingReference,
    String? riderName,
    String? riderPhone,
  }) async {
    await request(
      'POST',
      '/restaurants/$restaurantId/branches/$branchId/orders/$orderId/dispatch',
      body: {
        'deliveryPartner': partner,
        'bookingReference': bookingReference,
        if (riderName != null && riderName.isNotEmpty) 'riderName': riderName,
        if (riderPhone != null && riderPhone.isNotEmpty) 'riderPhone': riderPhone,
      },
    );
  }

  Future<void> createDailySale(
    String restaurantId,
    String branchId, {
    required String channel,
    required String paymentMethod,
    required double grossAmount,
  }) async {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    await request(
      'POST',
      '/restaurants/$restaurantId/branches/$branchId/daily-sales',
      body: {
        'saleDate': today,
        'channel': channel,
        'paymentMethod': paymentMethod,
        'grossAmount': grossAmount,
        'discountAmount': 0,
        'refundAmount': 0,
        'orderCount': 1,
      },
    );
  }

  Future<Map<String, dynamic>> updateBranch(
    String restaurantId,
    String branchId,
    Map<String, dynamic> payload,
  ) async {
    final res = await request('PATCH', '/restaurants/$restaurantId/branches/$branchId', body: payload);
    return (res['data'] as Map<String, dynamic>?) ?? {};
  }

  Future<Map<String, double>?> geocodeAddress(String query) async {
    final uri = Uri.parse(
      'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${Uri.encodeComponent(query)}',
    );
    final res = await http.get(uri, headers: {'User-Agent': 'RestoraMobile/1.0'});
    if (res.statusCode != 200) return null;
    final list = jsonDecode(res.body);
    if (list is List && list.isNotEmpty) {
      final first = list.first as Map<String, dynamic>;
      final lat = double.tryParse('${first['lat']}');
      final lon = double.tryParse('${first['lon']}');
      if (lat != null && lon != null) {
        return {'lat': lat, 'lon': lon};
      }
    }
    return null;
  }
}
