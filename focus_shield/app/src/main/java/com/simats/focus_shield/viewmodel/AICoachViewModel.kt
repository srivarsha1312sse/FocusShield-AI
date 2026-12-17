package com.simats.focus_shield.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.simats.focus_shield.domain.repository.AnalyticsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

data class ChatMessage(val text: String, val isUser: Boolean)

@HiltViewModel
class AICoachViewModel @Inject constructor(
    private val analyticsRepository: AnalyticsRepository,
    @dagger.hilt.android.qualifiers.ApplicationContext private val context: android.content.Context
) : ViewModel() {

    private val _messages = MutableStateFlow<List<ChatMessage>>(listOf(
        ChatMessage(
            "Hi! I'm your AI Productivity Coach. I've been analyzing your work patterns " +
            "and I'm here to help you maximize your focus and achieve your goals. " +
            "What would you like to work on today?",
            false
        )
    ))
    val messages: StateFlow<List<ChatMessage>> = _messages

    private val _isLoading = MutableStateFlow(false)
    val isLoading: StateFlow<Boolean> = _isLoading

    fun sendMessage(text: String) {
        if (text.isBlank()) return

        _messages.value = _messages.value + ChatMessage(text, true)

        viewModelScope.launch {
            _isLoading.value = true
            try {
                val hours = getScreenTimeHours()
                val contextualMessage = if (hours != "unknown") {
                    "$text (Context: phone screen time today is $hours hours)"
                } else {
                    text
                }

                val result = analyticsRepository.chat(contextualMessage)
                result.onSuccess { response ->
                    val reply = response.reply?.takeIf { it.isNotBlank() }
                        ?: "Keep focusing! Stay consistent with your deep work blocks."
                    _messages.value = _messages.value + ChatMessage(reply, false)
                }.onFailure {
                    _messages.value = _messages.value + ChatMessage(
                        "Sorry, I couldn't connect to the Focus Shield server right now. Please check your connection.",
                        false
                    )
                }
            } catch (e: Exception) {
                _messages.value = _messages.value + ChatMessage(
                    "Sorry, I couldn't connect right now. Please check your internet connection.",
                    false
                )
            }
            _isLoading.value = false
        }
    }

    // ── Collect today's screen time using UsageStatsManager ──────────────────
    private fun getScreenTimeHours(): String {
        return try {
            val usageStatsManager = context.getSystemService(
                android.content.Context.USAGE_STATS_SERVICE
            ) as android.app.usage.UsageStatsManager

            val endTime = System.currentTimeMillis()
            val calendar = java.util.Calendar.getInstance().apply {
                set(java.util.Calendar.HOUR_OF_DAY, 0)
                set(java.util.Calendar.MINUTE, 0)
                set(java.util.Calendar.SECOND, 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }

            val events = usageStatsManager.queryEvents(calendar.timeInMillis, endTime)
            val event = android.app.usage.UsageEvents.Event()
            var currentForegroundApp: String? = null
            var currentAppStartTime = 0L
            val appUsageMap = mutableMapOf<String, Long>()

            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                val pkg = event.packageName ?: continue
                when (event.eventType) {
                    android.app.usage.UsageEvents.Event.MOVE_TO_FOREGROUND -> {
                        if (currentForegroundApp != null && currentAppStartTime > 0) {
                            val spent = event.timeStamp - currentAppStartTime
                            if (spent > 0) appUsageMap[currentForegroundApp!!] =
                                (appUsageMap[currentForegroundApp!!] ?: 0L) + spent
                        }
                        currentForegroundApp = pkg
                        currentAppStartTime = event.timeStamp
                    }
                    android.app.usage.UsageEvents.Event.MOVE_TO_BACKGROUND -> {
                        if (currentForegroundApp == pkg && currentAppStartTime > 0) {
                            val spent = event.timeStamp - currentAppStartTime
                            if (spent > 0) appUsageMap[pkg] = (appUsageMap[pkg] ?: 0L) + spent
                            currentForegroundApp = null
                            currentAppStartTime = 0L
                        }
                    }
                }
            }

            if (currentForegroundApp != null && currentAppStartTime > 0) {
                val spent = endTime - currentAppStartTime
                if (spent > 0) appUsageMap[currentForegroundApp!!] =
                    (appUsageMap[currentForegroundApp!!] ?: 0L) + spent
            }

            val pm = context.packageManager
            val intent = android.content.Intent(android.content.Intent.ACTION_MAIN)
                .addCategory(android.content.Intent.CATEGORY_HOME)
            val launcher = pm.resolveActivity(intent, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY)
                ?.activityInfo?.packageName

            var totalMs = 0L
            for ((pkg, ms) in appUsageMap) {
                if (pkg == launcher || pkg == "com.android.systemui") continue
                if (pm.getLaunchIntentForPackage(pkg) != null) totalMs += ms
            }
            String.format("%.1f", totalMs / (1000f * 60 * 60))
        } catch (e: Exception) {
            "unknown"
        }
    }
}
