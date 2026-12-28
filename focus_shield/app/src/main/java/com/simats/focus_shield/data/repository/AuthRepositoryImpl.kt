package com.simats.focus_shield.data.repository

import com.simats.focus_shield.data.local.DataStoreManager
import com.simats.focus_shield.data.local.dao.FocusSessionDao
import com.simats.focus_shield.data.remote.AuthApiService
import com.simats.focus_shield.data.remote.model.AuthResponse
import com.simats.focus_shield.data.remote.model.ForgotPasswordRequest
import com.simats.focus_shield.data.remote.model.LoginRequest
import com.simats.focus_shield.data.remote.model.RegisterRequest
import com.simats.focus_shield.domain.repository.AuthRepository
import com.simats.focus_shield.domain.repository.SessionRepository
import com.simats.focus_shield.network.RealtimeSyncManager
import kotlinx.coroutines.flow.Flow
import org.json.JSONObject
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepositoryImpl @Inject constructor(
    private val apiService: AuthApiService,
    private val dataStoreManager: DataStoreManager,
    private val focusSessionDao: FocusSessionDao,
    private val sessionRepository: SessionRepository,
    private val realtimeSyncManager: RealtimeSyncManager
) : AuthRepository {

    override fun getSessionToken(): Flow<String?> {
        return dataStoreManager.authToken
    }

    override fun getUserName(): Flow<String?> {
        return dataStoreManager.userName
    }

    override fun getUserEmail(): Flow<String?> {
        return dataStoreManager.userEmail
    }

    override suspend fun login(request: LoginRequest): Result<AuthResponse> {
        return try {
            val response = apiService.login(request)
            if (response.isSuccessful && response.body() != null) {
                val body = response.body()!!
                if (body.success && !body.token.isNullOrBlank() && body.user != null) {
                    // Persist session tokens and profiles
                    dataStoreManager.saveAuthToken(body.token)
                    dataStoreManager.saveUserProfile(
                        id = body.user.realId,
                        email = body.user.email,
                        name = body.user.name
                    )
                    realtimeSyncManager.ensureConnected()
                    sessionRepository.fetchHistoryFromServer()
                    Result.success(body)
                } else {
                    Result.failure(Exception(body.error ?: "Failed to validate credentials"))
                }
            } else {
                val errorMsg = parseErrorMessage(response.errorBody()?.string(), response.code())
                Result.failure(Exception(errorMsg))
            }
        } catch (e: IOException) {
            Result.failure(Exception("Network failure. Please check your internet connection."))
        } catch (e: Exception) {
            Result.failure(Exception(e.message ?: "Connection error"))
        }
    }

    override suspend fun register(request: RegisterRequest): Result<AuthResponse> {
        return try {
            val response = apiService.register(request)
            if (response.isSuccessful && response.body() != null) {
                val body = response.body()!!
                if (body.success && !body.token.isNullOrBlank() && body.user != null) {
                    dataStoreManager.saveAuthToken(body.token)
                    dataStoreManager.saveUserProfile(
                        id = body.user.realId,
                        email = body.user.email,
                        name = body.user.name
                    )
                    realtimeSyncManager.ensureConnected()
                    sessionRepository.fetchHistoryFromServer()
                    Result.success(body)
                } else {
                    Result.failure(Exception(body.error ?: "Registration failed"))
                }
            } else {
                val errorMsg = parseErrorMessage(response.errorBody()?.string(), response.code())
                Result.failure(Exception(errorMsg))
            }
        } catch (e: IOException) {
            Result.failure(Exception("Network failure. Please check your internet connection."))
        } catch (e: Exception) {
            Result.failure(Exception(e.message ?: "Connection error"))
        }
    }

    override suspend fun forgotPassword(email: String): Result<String> {
        return try {
            val response = apiService.forgotPassword(ForgotPasswordRequest(email))
            if (response.isSuccessful && response.body() != null) {
                val body = response.body()!!
                if (body.success) {
                    Result.success(body.error ?: "Password reset instructions logged successfully")
                } else {
                    Result.failure(Exception(body.error ?: "Forgot password request failed"))
                }
            } else {
                val errorMsg = parseErrorMessage(response.errorBody()?.string(), response.code())
                Result.failure(Exception(errorMsg))
            }
        } catch (e: IOException) {
            Result.failure(Exception("Network failure. Please check your connection."))
        } catch (e: Exception) {
            Result.failure(Exception(e.message ?: "Connection error"))
        }
    }

    override suspend fun getProfile(): Result<AuthResponse> {
        return try {
            val response = apiService.getProfile()
            if (response.isSuccessful && response.body() != null) {
                val body = response.body()!!
                if (body.success && body.user != null) {
                    dataStoreManager.saveUserProfile(
                        id = body.user.realId,
                        email = body.user.email,
                        name = body.user.name
                    )
                    Result.success(body)
                } else {
                    Result.failure(Exception(body.error ?: "Failed to fetch profile"))
                }
            } else {
                val errorMsg = parseErrorMessage(response.errorBody()?.string(), response.code())
                Result.failure(Exception(errorMsg))
            }
        } catch (e: IOException) {
            Result.failure(Exception("Network failure. Please check your connection."))
        } catch (e: Exception) {
            Result.failure(Exception(e.message ?: "Connection error"))
        }
    }

    override suspend fun logout(): Result<Unit> {
        return try {
            try {
                apiService.logout()
            } catch (_: Exception) {
                // Best-effort remote token revocation even if offline
            }
            realtimeSyncManager.disconnect()
            dataStoreManager.clearAuthToken()
            focusSessionDao.deleteAllSessions()
            Result.success(Unit)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    // Helper to parse backend central JSON errors
    private fun parseErrorMessage(errorBodyString: String?, code: Int): String {
        if (errorBodyString.isNullOrBlank()) {
            return when (code) {
                401 -> "Invalid email or password"
                404 -> "Server endpoint not found"
                502, 503, 504 -> "Backend server or tunnel is offline"
                else -> "Server error (Code $code)"
            }
        }
        return try {
            val json = JSONObject(errorBodyString)
            val err = json.optString("error", "")
            if (err.isNotBlank()) err else "Server error (Code $code)"
        } catch (e: Exception) {
            when (code) {
                401 -> "Invalid email or password"
                502, 503, 504 -> "Backend server or tunnel is offline"
                else -> "Server unreachable (HTML error $code)"
            }
        }
    }
}
