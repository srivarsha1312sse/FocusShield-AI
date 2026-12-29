package com.simats.focus_shield.data.local

import android.content.Context
import android.os.Build
import java.text.SimpleDateFormat
import java.time.Instant
import java.util.Locale
import java.util.TimeZone

/**
 * Synchronous SharedPreferences store for the active focus session state so
 * FocusAccessibilityService and BlockOverlayActivity can enforce blocking
 * and compute exact remaining time from endsAt across restarts and screen locks.
 */
object ActiveFocusStatePrefs {
    private const val PREFS_NAME = "FocusShieldActiveState"
    private const val KEY_ACTIVE = "active"
    private const val KEY_STATUS = "status"
    private const val KEY_CATEGORY = "category"
    private const val KEY_STARTED_AT_MS = "started_at_ms"
    private const val KEY_ENDS_AT_MS = "ends_at_ms"

    fun parseIsoTimestampMs(iso: String?): Long {
        if (iso.isNullOrBlank()) return 0L
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Instant.parse(iso.trim()).toEpochMilli()
            } else {
                val clean = iso.trim().replace(Regex("\\.\\d+"), "")
                val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                sdf.parse(clean)?.time ?: 0L
            }
        } catch (_: Exception) {
            0L
        }
    }

    fun setState(context: Context, active: Boolean, status: String, durationMinutes: Int = 25) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val safeMins = durationMinutes.coerceIn(1, 1440)
        val now = System.currentTimeMillis()
        val endsAtMs = if (active) now + safeMins * 60_000L else 0L
        prefs.edit()
            .putBoolean(KEY_ACTIVE, active)
            .putString(KEY_STATUS, status)
            .putLong(KEY_STARTED_AT_MS, if (active) now else 0L)
            .putLong(KEY_ENDS_AT_MS, endsAtMs)
            .apply()
    }

    fun setRemoteState(
        context: Context,
        active: Boolean,
        status: String,
        category: String = "Deep Work",
        startedAtMs: Long = 0L,
        endsAtMs: Long = 0L
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (!active) {
            clear(context)
            return
        }
        val existingEndsAt = prefs.getLong(KEY_ENDS_AT_MS, 0L)
        val resolvedEndsAt = if (endsAtMs > 0L) endsAtMs else existingEndsAt
        prefs.edit()
            .putBoolean(KEY_ACTIVE, true)
            .putString(KEY_STATUS, status)
            .putString(KEY_CATEGORY, category)
            .putLong(KEY_STARTED_AT_MS, startedAtMs)
            .putLong(KEY_ENDS_AT_MS, resolvedEndsAt)
            .apply()
    }

    fun getEndsAtMs(context: Context): Long {
        if (!isCurrentlyActive(context)) return 0L
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getLong(KEY_ENDS_AT_MS, 0L)
    }

    fun getCategory(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_CATEGORY, "Deep Work") ?: "Deep Work"
    }

    fun getRemainingSeconds(context: Context): Int {
        val endsAtMs = getEndsAtMs(context)
        if (endsAtMs <= 0L) return 0
        return ((endsAtMs - System.currentTimeMillis()) / 1000L).toInt().coerceAtLeast(0)
    }

    fun isCurrentlyActive(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val active = prefs.getBoolean(KEY_ACTIVE, false)
        if (!active) return false

        val endsAtMs = prefs.getLong(KEY_ENDS_AT_MS, 0L)
        if (endsAtMs > 0L && System.currentTimeMillis() > endsAtMs + 120_000L) {
            clear(context)
            return false
        }
        return true
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .clear()
            .apply()
    }
}
