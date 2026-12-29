package com.simats.focus_shield.data.remote.model

import com.google.gson.annotations.SerializedName

data class FocusSessionDto(
    @SerializedName("id") val id: Int? = null,
    @SerializedName("startTime") val startTime: String,
    @SerializedName("endTime") val endTime: String,
    @SerializedName("duration") val duration: Int,
    @SerializedName("status") val status: String, // "completed" or "abandoned"
    @SerializedName("distractionsCount") val distractionsCount: Int
)

data class SessionSyncRequest(
    @SerializedName("sessions") val sessions: List<FocusSessionDto>
)

data class SessionSyncResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("message") val message: String,
    @SerializedName("count") val count: Int
)

data class SessionHistoryResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("sessions") val sessions: List<FocusSessionDto>
)

data class ActiveSessionRequest(
    @SerializedName("status") val status: String,
    @SerializedName("duration") val duration: Int = 25,
    @SerializedName("category") val category: String = "Deep Work",
    @SerializedName("source") val source: String = "android"
)

data class ActiveSessionDto(
    @SerializedName("status") val status: String,
    @SerializedName("duration") val duration: Int,
    @SerializedName("category") val category: String? = null,
    @SerializedName("source") val source: String? = null,
    @SerializedName("startedAt") val startedAt: String? = null,
    @SerializedName("endsAt") val endsAt: String? = null
)

data class ActiveSessionResponse(
    @SerializedName("success") val success: Boolean,
    @SerializedName("active") val active: Boolean,
    @SerializedName("session") val session: ActiveSessionDto? = null
)
