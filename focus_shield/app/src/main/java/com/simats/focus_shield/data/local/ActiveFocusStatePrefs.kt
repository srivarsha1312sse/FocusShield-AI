package com.simats.focus_shield.data.local

import android.content.Context

/**
 * Synchronous SharedPreferences store for the active focus session state so
 * FocusAccessibilityService can enforce or release blocking reliably across
 * screen locks, service restarts, and cross-device sync updates.
 */
object ActiveFocusStatePrefs {
    private const val PREFS_NAME = "FocusShieldActiveState"
    private const val KEY_ACTIVE = "active"
    private const val KEY_STATUS = "status"
    private const val KEY_ENDS_AT_MS = "ends_at_ms"

    fun setState(context: Context, active: Boolean, status: String, durationMinutes: Int = 25) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val safeMins = durationMinutes.coerceIn(1, 1440)
        val endsAtMs = if (active) System.currentTimeMillis() + safeMins * 60_000L else 0L
        prefs.edit()
            .putBoolean(KEY_ACTIVE, active)
            .putString(KEY_STATUS, status)
            .putLong(KEY_ENDS_AT_MS, endsAtMs)
            .apply()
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
