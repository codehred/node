'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class User extends Model {
  }
  User.init({
     name: {
       type: DataTypes.STRING,
       allowNull: false
     },
     email: {
       type: DataTypes.STRING,
       allowNull: false,
       unique: true
     },
     passwordHash: {
       type: DataTypes.STRING,
       allowNull: false
     },
    deletedAt: DataTypes.DATE
  }, {
    sequelize,
    modelName: 'User',
     paranoid: true
  });
  return User;
};