const FocusSession = require('../models/FocusSession');
const User = require('../models/User');
const { sequelize } = require('../config/db');
const logger = require('../utils/logger');

// Generate Global Focus Leaderboard
exports.getLeaderboard = async (req, res) => {
    try {
        const leaderboard = await FocusSession.findAll({
            where: { status: 'completed' },
            attributes: [
                'userId',
                [sequelize.fn('SUM', sequelize.col('duration')), 'totalFocusMinutes'],
                [sequelize.fn('COUNT', sequelize.col('FocusSession.id')), 'sessionsCompleted']
            ],
            include: [{
                model: User,
                as: 'user',
                attributes: ['name']
            }],
            group: ['userId', 'user.id'],
            order: [[sequelize.col('totalFocusMinutes'), 'DESC']],
            limit: 10
        });

        // Format to match old output
        const formattedLeaderboard = leaderboard.map(row => ({
            userId: row.userId,
            name: row.user ? row.user.name : 'Unknown',
            totalFocusMinutes: row.getDataValue('totalFocusMinutes') || 0,
            sessionsCompleted: row.getDataValue('sessionsCompleted') || 0
        }));

        res.status(200).json({
            success: true,
            leaderboard: formattedLeaderboard
        });
    } catch (error) {
        logger.error(`Leaderboard Generation Error: ${error.message}`);
        res.status(500).json({ message: "Internal server error generating leaderboard" });
    }
};

// Fetch insights from Python AI Microservice
exports.getAIPredictions = async (req, res) => {
    try {
        const userId = req.user.id;

        // 1. Gather historical stats for the requesting user
        const sessions = await FocusSession.findAll({ where: { userId } });
        
        const total_sessions = sessions.length;
        let total_duration = 0;
        let total_distractions = 0;
        let abandoned_count = 0;

        sessions.forEach(session => {
            total_duration += session.duration;
            total_distractions += (session.distractionsCount || 0);
            if (session.status === 'abandoned') {
                abandoned_count += 1;
            }
        });

        const avg_duration_mins = total_sessions > 0 ? (total_duration / total_sessions) : 0;
        const abandoned_rate = total_sessions > 0 ? (abandoned_count / total_sessions) : 0;

        const payload = {
            total_sessions,
            avg_duration_mins,
            total_distractions,
            abandoned_rate
        };

        // Fetch from Python AI Microservice
        const response = await fetch('http://127.0.0.1:5001/predict', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`AI Service returned ${response.status}`);
        }

        const aiData = await response.json();

        res.status(200).json(aiData);

    } catch (error) {
        logger.error(`AI Prediction Proxy Error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: "Internal Server Error in AI Predictions."
        });
    }
};

// AI Coach Chat using Ollama
exports.chatWithCoach = async (req, res) => {
    try {
        const { message } = req.body;
        const userId = req.user.id;
        
        // 1. Gather historical stats for the requesting user
        const sessions = await FocusSession.findAll({ where: { userId } });
        
        const total_sessions = sessions.length;
        let total_duration = 0;
        let total_distractions = 0;
        let abandoned_count = 0;

        sessions.forEach(session => {
            total_duration += session.duration;
            total_distractions += (session.distractionsCount || 0);
            if (session.status === 'abandoned') {
                abandoned_count += 1;
            }
        });

        // 2. Build the System Prompt with Injected Context
        const systemPrompt = `You are the Focus Shield AI Coach. Your goal is to help the user improve their focus and productivity.
Keep your answers very concise (1-3 sentences max), friendly, and actionable.
Here is the user's current productivity data from their app usage:
- Total Focus Sessions completed: ${total_sessions}
- Total Minutes Focused: ${total_duration}
- Total Distractions Encountered: ${total_distractions}
- Sessions Abandoned: ${abandoned_count}

Use this data to give personalized advice if it is relevant to their question. If the user asks general questions, just give good productivity advice.`;

        // 3. Call Python AI Chat endpoint
        const response = await fetch('http://127.0.0.1:5001/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                system_prompt: systemPrompt,
                message: message
            })
        });

        if (!response.ok) {
            throw new Error(`AI Chat Service returned ${response.status}: ${response.statusText}`);
        }

        const data = await response.json();

        res.status(200).json({
            success: true,
            reply: data.reply
        });
    } catch (error) {
        logger.error(`AI Coach Chat Error: ${error.message}`);
        // Fallback response if Ollama is off or fails
        res.status(500).json({ 
            success: false, 
            reply: "I'm having trouble connecting to my AI brain right now. Keep focusing!",
            error: error.message 
        });
    }
};

// Fetch Dashboard Insights from Python AI Microservice
exports.getDashboardInsights = async (req, res) => {
    try {
        const payload = req.body;
        
        // Fetch from Python AI Microservice
        const response = await fetch('http://127.0.0.1:5001/insights', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`AI Insights Service returned ${response.status}`);
        }

        const data = await response.json();
        res.status(200).json(data);

    } catch (error) {
        logger.error(`AI Insights Proxy Error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: "Internal Server Error in AI Insights."
        });
    }
};
