import 'dart:async';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'api_client.dart';

/// Order alerts through Firebase. Android shows them while the app is closed,
/// so nothing here runs, polls or uses battery in the background.
class PushService {
  static const _alerts = MethodChannel('restora/alerts');

  final List<StreamSubscription<dynamic>> _subscriptions = [];
  bool _stopped = false;

  /// [onAlert] runs when an alert arrives while the app is open, and
  /// [onOpened] when the user taps one in the notification tray.
  Future<void> start(
    RestoraMobileClient client, {
    required void Function(RemoteMessage message) onAlert,
    required void Function(RemoteMessage message) onOpened,
  }) async {
    try {
      // Throws when the APK was built without google-services.json.
      await Firebase.initializeApp();
      if (_stopped) return;
      final messaging = FirebaseMessaging.instance;

      _subscriptions.addAll([
        FirebaseMessaging.onMessage.listen((message) {
          // Android stays silent for alerts that arrive while the app is open.
          unawaited(_playAlert());
          onAlert(message);
        }),
        FirebaseMessaging.onMessageOpenedApp.listen(onOpened),
        // The API sends to FCM tokens, not the newer installation IDs.
        // ignore: deprecated_member_use
        messaging.onTokenRefresh.listen((token) => _register(client, token)),
      ]);

      final launchMessage = await messaging.getInitialMessage();
      if (launchMessage != null && !_stopped) onOpened(launchMessage);

      await messaging.requestPermission();
      // ignore: deprecated_member_use
      final token = await messaging.getToken();
      if (token != null && !_stopped) await _register(client, token);
    } catch (e) {
      debugPrint('Push notifications unavailable: $e');
    }
  }

  void stop() {
    _stopped = true;
    for (final s in _subscriptions) {
      s.cancel();
    }
    _subscriptions.clear();
  }

  Future<void> _register(RestoraMobileClient client, String token) async {
    try {
      await client.registerPushDevice(token);
    } catch (e) {
      debugPrint('Push registration failed: $e');
    }
  }

  Future<void> _playAlert() async {
    try {
      await _alerts.invokeMethod<void>('play');
    } catch (e) {
      debugPrint('Alert sound failed: $e');
    }
  }
}
