const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/db');
const User = require('./User');

const BlockedWebsite = sequelize.define('BlockedWebsite', {
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  domain: {
    type: DataTypes.STRING,
    allowNull: false
  },
  label: {
    type: DataTypes.STRING,
    allowNull: true
  },
  isCustom: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false
  }
}, {
  timestamps: true,
  indexes: [
    {
      unique: true,
      fields: ['userId', 'domain']
    }
  ]
});

const DistractionPreference = sequelize.define('DistractionPreference', {
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    unique: true
  },
  initialized: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true
  }
}, {
  timestamps: true
});

User.hasMany(BlockedWebsite, { foreignKey: 'userId', as: 'blockedWebsites' });
BlockedWebsite.belongsTo(User, { foreignKey: 'userId', as: 'user' });

User.hasOne(DistractionPreference, { foreignKey: 'userId', as: 'distractionPreference' });
DistractionPreference.belongsTo(User, { foreignKey: 'userId', as: 'user' });

module.exports = {
  BlockedWebsite,
  DistractionPreference
};
