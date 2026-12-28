package com.simats.focus_shield.network

import android.os.Build
import com.simats.focus_shield.BuildConfig

/**
 * Resolves the backend API base URL according to runtime environment:
 * - Optional explicit override via local.properties (`focus.shield.api.url`) or Gradle `-PAPI_BASE_URL`
 * - Android Emulator -> `http://10.0.2.2:5000/api/`
 * - Physical Android Phone -> `http://<laptop-lan-ip>:5000/api/` injected from untracked local.properties
 */
object NetworkEnvironment {

    fun isEmulator(): Boolean {
        return (Build.BRAND.startsWith("generic") && Build.DEVICE.startsWith("generic")) ||
            Build.FINGERPRINT.startsWith("generic") ||
            Build.FINGERPRINT.startsWith("unknown") ||
            Build.HARDWARE.contains("goldfish") ||
            Build.HARDWARE.contains("ranchu") ||
            Build.MODEL.contains("google_sdk") ||
            Build.MODEL.contains("Emulator") ||
            Build.MODEL.contains("Android SDK built for x86") ||
            Build.MANUFACTURER.contains("Genymotion") ||
            Build.PRODUCT.contains("sdk_gphone") ||
            Build.PRODUCT.contains("sdk_x86") ||
            Build.PRODUCT.contains("emulator") ||
            Build.PRODUCT.contains("simulator")
    }

    fun resolveBaseUrl(): String {
        val overrideUrl = BuildConfig.API_BASE_URL_OVERRIDE.trim()
        val raw = when {
            overrideUrl.isNotEmpty() -> overrideUrl
            isEmulator() -> BuildConfig.EMULATOR_BASE_URL
            else -> BuildConfig.PHYSICAL_DEVICE_BASE_URL
        }
        return if (raw.endsWith("/")) raw else "$raw/"
    }
}
