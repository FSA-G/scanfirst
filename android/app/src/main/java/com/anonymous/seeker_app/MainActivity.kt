package com.anonymous.seeker_app
import expo.modules.splashscreen.SplashScreenManager

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    // setTheme(R.style.AppTheme);
    // @generated begin expo-splashscreen - expo prebuild (DO NOT MODIFY) sync-f3ff59a738c56c9a6119210cb55f0b613eb8b6af
    SplashScreenManager.registerOnActivity(this)
    // @generated end expo-splashscreen
    super.onCreate(null)
    maybeAskNotificationPermission()
  }

  // Only on Transsion phones (Infinix/Tecno/itel): their freezer stops the wallet
  // handshake unless the session notification can be shown. Asked once; denial is fine.
  private fun maybeAskNotificationPermission() {
    if (Build.VERSION.SDK_INT < 33) return
    val brand = (Build.MANUFACTURER ?: "").lowercase()
    if (brand !in setOf("infinix", "tecno", "itel", "transsion")) return
    if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
    val prefs = getSharedPreferences("mwa_keepalive", MODE_PRIVATE)
    if (prefs.getBoolean("asked_notif", false)) return
    prefs.edit().putBoolean("asked_notif", true).apply()
    requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4712)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  // Keep the process alive (not frozen by OEM power managers) while the wallet app
  // handles a mobile-wallet-adapter local association. See MwaKeepAliveService.
  private var mwaKeepAliveOn = false

  @Deprecated("Deprecated in Java")
  @Suppress("DEPRECATION")
  override fun startActivityForResult(intent: Intent, requestCode: Int, options: Bundle?) {
    val data = intent.data
    if (data != null && (data.path ?: "").contains("/associate/local")) {
      MwaKeepAliveService.start(applicationContext)
      mwaKeepAliveOn = true
    }
    super.startActivityForResult(intent, requestCode, options)
  }

  override fun onResume() {
    super.onResume()
    if (mwaKeepAliveOn) {
      mwaKeepAliveOn = false
      MwaKeepAliveService.stop(applicationContext)
    }
  }

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
