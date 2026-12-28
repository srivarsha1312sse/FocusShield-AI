const FocusSession = require('../models/FocusSession');
const logger = require('../utils/logger');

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
        if (req.io && validatedSessions.length > 0) {
            const latest = validatedSessions[validatedSessions.length - 1];
            req.io.to(userId).emit('session_sync', {
                userId,
                status: latest.status,
                duration: latest.duration,
                syncedCount,
                source: 'api'
            });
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
