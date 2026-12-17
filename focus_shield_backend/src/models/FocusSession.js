const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('./User');

const FocusSession = sequelize.define('FocusSession', {
  startTime: {
    type: DataTypes.DATE,
    allowNull: false
  },
  endTime: {
    type: DataTypes.DATE,
    allowNull: false
  },
  duration: {
    type: DataTypes.INTEGER, // in minutes
    allowNull: false,
    validate: {
      isInt: { msg: 'Duration must be an integer in minutes' },
      min: { args: [1], msg: 'Duration must be at least 1 minute' },
      max: { args: [1440], msg: 'Duration cannot exceed 1440 minutes' }
    }
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    validate: {
      isIn: [['completed', 'abandoned']]
    }
  },
  distractionsCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    validate: {
      isInt: { msg: 'Distractions count must be an integer' },
      min: { args: [0], msg: 'Distractions count cannot be negative' }
    }
  },
  syncedAt: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  timestamps: true,
  indexes: [
    {
      fields: ['userId', 'startTime']
    }
  ]
});

// Relationships
User.hasMany(FocusSession, { foreignKey: 'userId', as: 'sessions' });
FocusSession.belongsTo(User, { foreignKey: 'userId', as: 'user' });

module.exports = FocusSession;
