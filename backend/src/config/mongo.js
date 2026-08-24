const mongoose = require('mongoose');
require('dotenv').config();

const connectMongo = async () => {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/auction_logs';
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 3000,
    });
    console.log('MongoDB connected successfully');
  } catch (error) {
    console.warn('MongoDB connection warning:', error.message, '(System will continue; audit logs disabled)');
  }
};

module.exports = { connectMongo, mongoose };
