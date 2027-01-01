package com.restora.restora_mobile

import android.app.NotificationChannel
import android.app.NotificationManager
import android.media.RingtoneManager
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        createOrdersChannel()

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "restora/alerts")
            .setMethodCallHandler { call, result ->
                if (call.method == "play") {
                    val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                    RingtoneManager.getRingtone(applicationContext, sound)?.play()
                    result.success(null)
                } else {
                    result.notImplemented()
                }
            }
    }

    // High importance makes order alerts ring and pop up. The id must match
    // ANDROID_CHANNEL_ID in the API's fcm.sender.ts.
    private fun createOrdersChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            "restora_orders",
            "New orders and payments",
            NotificationManager.IMPORTANCE_HIGH,
        )
        channel.enableVibration(true)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
}
