const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('./User');

const ActiveFocusSession = sequelize.define('ActiveFocusSession', {
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true
  },
  active: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'idle' // 'started' | 'resumed' | 'paused' | 'completed' | 'abandoned' | 'idle'
  },
  duration: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 25
  },
  category: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'Deep Work'
  },
  source: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'unknown'
  },
  startedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  endsAt: {
    type: DataTypes.DATE,
    allowNull: true
  }
}, {
  timestamps: true
});

User.hasOne(ActiveFocusSession, { foreignKey: 'userId', as: 'activeSession' });
ActiveFocusSession.belongsTo(User, { foreignKey: 'userId', as: 'user' });

module.exports = ActiveFocusSession;
