package com.simats.focus_shield.network

import android.content.Context
import android.util.Log
import com.simats.focus_shield.data.local.ActiveFocusStatePrefs
import com.simats.focus_shield.data.local.DataStoreManager
import com.simats.focus_shield.data.remote.SessionApiService
import com.simats.focus_shield.data.remote.model.ActiveSessionRequest
import com.simats.focus_shield.domain.repository.SessionRepository
import com.simats.focus_shield.services.FocusTimerService
import dagger.hilt.android.qualifiers.ApplicationContext
import io.socket.client.IO
import io.socket.client.Socket
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import org.json.JSONObject
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class RealtimeSyncManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val dataStoreManager: DataStoreManager,
    private val sessionRepository: SessionRepository,
    private val sessionApiService: SessionApiService
) {
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private var socket: Socket? = null
    private var activeToken: String? = null

    private val _remoteSessionStatus = MutableStateFlow<String?>(null)
    val remoteSessionStatus: StateFlow<String?> = _remoteSessionStatus

    @Synchronized
    fun ensureConnected() {
        scope.launch {
            val token = dataStoreManager.authToken.first()
            if (token.isNullOrBlank()) {
                disconnect()
                return@launch
            }
            if (socket?.connected() == true && token == activeToken) {
                refreshActiveSessionFromServer()
                return@launch
            }
            connectWithToken(token)
        }
    }

    private fun applyRemoteFocusState(
        status: String?,
        category: String = "Deep Work",
        startedAtMs: Long = 0L,
        endsAtMs: Long = 0L
    ) {
        val normalized = status?.lowercase()?.trim()
        val isActive = normalized == "started" || normalized == "resumed" || normalized == "focusing"
        val isInactive = normalized == "paused" || normalized == "completed" || normalized == "abandoned" || normalized == "stopped" || normalized == "idle"
        if (isActive) {
            // Do not activate if backend endsAt is already expired
            if (endsAtMs > 0L && endsAtMs <= System.currentTimeMillis()) {
                _remoteSessionStatus.value = null
                FocusTimerService.isRemoteFocusActive.value = false
                FocusTimerService.remoteEndsAtMs.value = 0L
                if (!FocusTimerService.isTimerActive.value) {
                    ActiveFocusStatePrefs.clear(context)
                }
                return
            }
            _remoteSessionStatus.value = normalized
            FocusTimerService.isRemoteFocusActive.value = true
            FocusTimerService.remoteCategory.value = category
            if (endsAtMs > 0L) {
                FocusTimerService.remoteEndsAtMs.value = endsAtMs
            }
            ActiveFocusStatePrefs.setRemoteState(
                context = context,
                active = true,
                status = normalized ?: "started",
                category = category,
                startedAtMs = startedAtMs,
                endsAtMs = endsAtMs
            )
        } else if (isInactive) {
            _remoteSessionStatus.value = null
            FocusTimerService.isRemoteFocusActive.value = false
            FocusTimerService.remoteEndsAtMs.value = 0L
            if (!FocusTimerService.isTimerActive.value) {
                ActiveFocusStatePrefs.clear(context)
            }
        }
    }

    suspend fun refreshActiveSessionFromServer() {
        try {
            val response = sessionApiService.getActiveSession()
            if (response.isSuccessful) {
                val body = response.body()
                val session = body?.session
                if (body?.active == true && session != null && session.status != "paused") {
                    val startedAtMs = ActiveFocusStatePrefs.parseIsoTimestampMs(session.startedAt)
                    val endsAtMs = ActiveFocusStatePrefs.parseIsoTimestampMs(session.endsAt)
                    applyRemoteFocusState(
                        status = session.status,
                        category = session.category ?: "Deep Work",
                        startedAtMs = startedAtMs,
                        endsAtMs = endsAtMs
                    )
                } else {
                    applyRemoteFocusState(session?.status ?: "idle")
                }
            }
        } catch (e: Exception) {
            Log.w("RealtimeSyncManager", "Failed refreshing active session state: ${e.message}")
        }
    }

    @Synchronized
    private fun connectWithToken(token: String) {
        try {
            socket?.off()
            socket?.disconnect()
            activeToken = token

            val socketBaseUrl = NetworkEnvironment.resolveBaseUrl()
                .removeSuffix("api/")
                .removeSuffix("/")

            val options = IO.Options.builder()
                .setReconnection(true)
                .setAuth(mapOf("token" to token))
                .build()

            val client = IO.socket(socketBaseUrl, options)
            client.on(Socket.EVENT_CONNECT) {
                client.emit("register_device")
                scope.launch {
                    refreshActiveSessionFromServer()
                }
            }
            client.on("session_sync") { args ->
                val payload = args.firstOrNull() as? JSONObject
                val status = payload?.optString("status", "")?.takeIf { it.isNotBlank() }
                val category = payload?.optString("category", "Deep Work")?.takeIf { it.isNotBlank() } ?: "Deep Work"
                val startedAtMs = ActiveFocusStatePrefs.parseIsoTimestampMs(payload?.optString("startedAt", ""))
                val endsAtMs = ActiveFocusStatePrefs.parseIsoTimestampMs(payload?.optString("endsAt", ""))
                val source = payload?.optString("source", "unknown") ?: "unknown"
                Log.i("RealtimeSyncManager", "Received session_sync: status=$status source=$source")
                applyRemoteFocusState(
                    status = status,
                    category = category,
                    startedAtMs = startedAtMs,
                    endsAtMs = endsAtMs
                )
                scope.launch {
                    refreshActiveSessionFromServer()
                    sessionRepository.fetchHistoryFromServer()
                }
            }
            client.on(Socket.EVENT_CONNECT_ERROR) { args ->
                Log.w("RealtimeSyncManager", "Socket connection error: ${args.firstOrNull()}")
            }
            socket = client
            client.connect()
        } catch (e: Exception) {
            Log.e("RealtimeSyncManager", "Failed initializing socket sync: ${e.message}")
        }
    }

    fun emitSessionUpdate(status: String, durationMinutes: Int = 0, category: String = "Deep Work") {
        scope.launch {
            val token = dataStoreManager.authToken.first() ?: return@launch
            if (socket?.connected() != true) {
                connectWithToken(token)
            }
            val payload = JSONObject().apply {
                put("status", status)
                put("duration", durationMinutes)
                put("category", category)
                put("source", "android")
            }
            socket?.emit("focus_session_update", payload)
            try {
                sessionApiService.setActiveSession(
                    ActiveSessionRequest(
                        status = status,
                        duration = durationMinutes.coerceIn(1, 1440),
                        category = category,
                        source = "android"
                    )
                )
            } catch (e: Exception) {
                Log.w("RealtimeSyncManager", "Failed persisting active session over REST: ${e.message}")
            }
        }
    }

    @Synchronized
    fun disconnect() {
        activeToken = null
        _remoteSessionStatus.value = null
        FocusTimerService.isRemoteFocusActive.value = false
        FocusTimerService.remoteEndsAtMs.value = 0L
        ActiveFocusStatePrefs.clear(context)
        try {
            socket?.off()
            socket?.disconnect()
        } catch (_: Exception) {
        } finally {
            socket = null
        }
    }
}
