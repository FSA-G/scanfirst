package com.anonymous.seeker_app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log

/**
 * Short foreground service with a progress notification that runs only while a wallet (MWA) session is open.
 * Some OEM power managers (e.g. Transsion Usf_Hiber on Infinix) freeze a backgrounded
 * app ~5 s after it leaves the screen, which kills the MWA WebSocket handshake
 * before the wallet has started its server. A running foreground service keeps the
 * process unfrozen. Started from MainActivity just before the wallet intent,
 * stopped as soon as the app is back on screen. No network, no data, no secrets.
 */
class MwaKeepAliveService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        nm.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Wallet session", NotificationManager.IMPORTANCE_LOW)
        )
      }
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(this, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION") Notification.Builder(this)
      }
      val notification = builder
        .setSmallIcon(applicationInfo.icon)
        .setContentTitle("Menunggu wallet")
        .setContentText("Sesi wallet sedang berjalan")
        .setOngoing(true)
        // Indeterminate progress: Transsion's freezer (Usf_Hiber) treats an app with an
        // active progress notification as important and does not freeze it (max 5 min).
        // A plain foreground service alone is not enough there while the screen is on.
        .setProgress(0, 0, true)
        .build()
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
      } else {
        startForeground(NOTIF_ID, notification)
      }
    } catch (e: Exception) {
      Log.w(TAG, "keep-alive start failed", e)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  // shortService has a ~3 min budget; stop cleanly if the wallet never returns.
  override fun onTimeout(startId: Int) {
    stopSelf()
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf()
  }

  companion object {
    private const val TAG = "MwaKeepAlive"
    private const val CHANNEL_ID = "mwa_session"
    private const val NOTIF_ID = 4711

    fun start(ctx: Context) {
      try {
        val i = Intent(ctx, MwaKeepAliveService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.startForegroundService(i) else ctx.startService(i)
      } catch (e: Exception) {
        Log.w(TAG, "keep-alive not started", e)
      }
    }

    fun stop(ctx: Context) {
      try {
        ctx.stopService(Intent(ctx, MwaKeepAliveService::class.java))
      } catch (e: Exception) {
        Log.w(TAG, "keep-alive not stopped", e)
      }
    }
  }
}
