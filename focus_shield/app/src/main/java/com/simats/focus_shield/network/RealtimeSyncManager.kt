package com.simats.focus_shield.network

import android.util.Log
import com.simats.focus_shield.data.local.DataStoreManager
import com.simats.focus_shield.domain.repository.SessionRepository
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
    private val dataStoreManager: DataStoreManager,
    private val sessionRepository: SessionRepository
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
                return@launch
            }
            connectWithToken(token)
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
            }
            client.on("session_sync") { args ->
                val payload = args.firstOrNull() as? JSONObject
                val status = payload?.optString("status", "")?.takeIf { it.isNotBlank() }
                val source = payload?.optString("source", "unknown") ?: "unknown"
                Log.i("RealtimeSyncManager", "Received session_sync: status=$status source=$source")
                if (status != null) {
                    _remoteSessionStatus.value = if (status == "completed" || status == "abandoned") null else status
                }
                scope.launch {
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
        }
    }

    @Synchronized
    fun disconnect() {
        activeToken = null
        try {
            socket?.off()
            socket?.disconnect()
        } catch (_: Exception) {
        } finally {
            socket = null
        }
    }
}
