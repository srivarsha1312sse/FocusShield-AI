const FocusSession = require('../models/FocusSession');
const ActiveFocusSession = require('../models/ActiveFocusSession');
const logger = require('../utils/logger');

const ACTIVE_STATUSES = new Set(['started', 'resumed', 'focusing']);
const INACTIVE_STATUSES = new Set(['paused', 'completed', 'abandoned', 'stopped', 'idle']);

async function updateActiveSessionState(userId, { status, duration, category, source }) {
    const normalizedStatus = String(status || '').trim().toLowerCase();
    if (!normalizedStatus) return null;

    const isActivating = ACTIVE_STATUSES.has(normalizedStatus);
    const isDeactivating = INACTIVE_STATUSES.has(normalizedStatus);
    if (!isActivating && !isDeactivating) return null;

    const parsedDuration = Number.isInteger(duration) && duration >= 1 && duration <= 1440 ? duration : 25;
    const cleanCategory = category ? String(category).trim().slice(0, 60) : 'Deep Work';
    const cleanSource = source ? String(source).trim().slice(0, 30) : 'unknown';

    const now = new Date();
    const existing = await ActiveFocusSession.findOne({ where: { userId } });

    const payload = {
        userId,
        active: isActivating,
        status: normalizedStatus === 'stopped' ? 'abandoned' : normalizedStatus,
        duration: parsedDuration,
        category: cleanCategory,
        source: cleanSource,
        startedAt: isActivating ? (existing?.active && existing.startedAt ? existing.startedAt : now) : null,
        endsAt: isActivating
            ? (normalizedStatus === 'resumed' && existing?.endsAt && new Date(existing.endsAt) > now
                ? existing.endsAt
                : new Date(now.getTime() + parsedDuration * 60 * 1000))
            : null
    };

    if (existing) {
        await existing.update(payload);
        return existing;
    }
    return await ActiveFocusSession.create(payload);
}

exports.updateActiveSessionState = updateActiveSessionState;

// Synchronize focus sessions from Android Room database or Web Dashboard
exports.syncSessions = async (req, res) => {
    try {
        const { sessions } = req.body;
        if (!sessions || !Array.isArray(sessions) || sessions.length === 0) {
            return res.status(400).json({ success: false, error: "Invalid session sync payload format", message: "Invalid session sync payload format" });
        }

        const validatedSessions = [];
        for (const sessionData of sessions) {
            const { startTime, endTime, duration, status, distractionsCount } = sessionData || {};

            if (!startTime || !endTime || duration === undefined || !status) {
                return res.status(400).json({ success: false, error: "Missing required session fields", message: "Missing required session fields" });
            }

            const parsedStart = new Date(startTime);
            const parsedEnd = new Date(endTime);
            if (Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime()) || parsedEnd.getTime() < parsedStart.getTime()) {
                return res.status(400).json({ success: false, error: "Invalid startTime or endTime range", message: "Invalid startTime or endTime range" });
            }

            if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > 1440) {
                return res.status(400).json({ success: false, error: "Duration must be a positive integer between 1 and 1440 minutes", message: "Duration must be a positive integer between 1 and 1440 minutes" });
            }

            if (status !== 'completed' && status !== 'abandoned') {
                return res.status(400).json({ success: false, error: "Status must be 'completed' or 'abandoned'", message: "Status must be 'completed' or 'abandoned'" });
            }

            const dist = distractionsCount === undefined ? 0 : distractionsCount;
            if (typeof dist !== 'number' || !Number.isInteger(dist) || dist < 0) {
                return res.status(400).json({ success: false, error: "distractionsCount cannot be negative", message: "distractionsCount cannot be negative" });
            }

            validatedSessions.push({
                startTime: parsedStart,
                endTime: parsedEnd,
                duration,
                status,
                distractionsCount: dist
            });
        }

        const userId = req.user.id;
        let syncedCount = 0;

        for (const sessionData of validatedSessions) {
            // Create focus record in SQLite
            await FocusSession.create({
                userId,
                startTime: sessionData.startTime,
                endTime: sessionData.endTime,
                duration: sessionData.duration,
                status: sessionData.status,
                distractionsCount: sessionData.distractionsCount,
                syncedAt: new Date()
            });

            syncedCount++;
        }

        logger.info(`Focus Session Sync: Synced ${syncedCount} records for user: ${userId}`);
        if (validatedSessions.length > 0) {
            const latest = validatedSessions[validatedSessions.length - 1];
            await updateActiveSessionState(userId, {
                status: latest.status,
                duration: latest.duration,
                source: 'api'
            });
            if (req.io) {
                req.io.to(userId).emit('session_sync', {
                    userId,
                    status: latest.status,
                    duration: latest.duration,
                    syncedCount,
                    source: 'api'
                });
            }
        }
        res.status(200).json({
            success: true,
            message: `Synchronized ${syncedCount} focus sessions successfully`,
            count: syncedCount
        });
    } catch (error) {
        logger.error(`Focus Session Sync Error: ${error.message}`);
        res.status(500).json({ success: false, message: "Internal server error during session sync" });
    }
};

// Retrieve focus session history for authenticated user
exports.getSessionHistory = async (req, res) => {
    try {
        const userId = req.user.id;
        const sessions = await FocusSession.findAll({
            where: { userId },
            order: [['startTime', 'DESC']]
        });

        res.status(200).json({
            success: true,
            sessions
        });
    } catch (error) {
        logger.error(`Get Session History Error: ${error.message}`);
        res.status(500).json({ message: "Internal server error retrieving history" });
    }
};

// Retrieve current active focus session state for authenticated user
exports.getActiveSession = async (req, res) => {
    try {
        const userId = req.user.id;
        const record = await ActiveFocusSession.findOne({ where: { userId } });

        if (!record || !record.active) {
            return res.status(200).json({
                success: true,
                active: false,
                session: record ? {
                    status: record.status,
                    duration: record.duration,
                    category: record.category,
                    source: record.source,
                    updatedAt: record.updatedAt
                } : null
            });
        }

        // Auto-expire stale active sessions whose expected end time (+2 min grace) has passed
        const now = Date.now();
        if (record.endsAt && (new Date(record.endsAt).getTime() + 120000) < now) {
            await record.update({ active: false, status: 'completed', startedAt: null, endsAt: null });
            return res.status(200).json({
                success: true,
                active: false,
                session: {
                    status: 'completed',
                    duration: record.duration,
                    category: record.category,
                    source: record.source,
                    updatedAt: record.updatedAt
                }
            });
        }

        res.status(200).json({
            success: true,
            active: true,
            session: {
                status: record.status,
                duration: record.duration,
                category: record.category,
                source: record.source,
                startedAt: record.startedAt,
                endsAt: record.endsAt,
                updatedAt: record.updatedAt
            }
        });
    } catch (error) {
        logger.error(`Get Active Session Error: ${error.message}`);
        res.status(500).json({ success: false, error: "Internal server error retrieving active session" });
    }
};

// Update current active focus session state for authenticated user
exports.setActiveSession = async (req, res) => {
    try {
        const userId = req.user.id;
        const { status, duration, category, source } = req.body || {};

        const updated = await updateActiveSessionState(userId, { status, duration, category, source });
        if (!updated) {
            return res.status(400).json({
                success: false,
                error: "Invalid session status. Use started, resumed, paused, completed, abandoned, or stopped."
            });
        }

        if (req.io) {
            req.io.to(userId).emit('session_sync', {
                userId,
                status: updated.status,
                duration: updated.duration,
                category: updated.category,
                source: updated.source,
                timestamp: new Date().toISOString()
            });
        }

        res.status(200).json({
            success: true,
            active: updated.active,
            session: {
                status: updated.status,
                duration: updated.duration,
                category: updated.category,
                source: updated.source,
                startedAt: updated.startedAt,
                endsAt: updated.endsAt,
                updatedAt: updated.updatedAt
            }
        });
    } catch (error) {
        logger.error(`Set Active Session Error: ${error.message}`);
        res.status(500).json({ success: false, error: "Internal server error updating active session" });
    }
};
