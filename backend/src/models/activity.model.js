const mongoose = require('mongoose');

const ActivityLogSchema = new mongoose.Schema({
  userId: {
    type: String,
    required: false,
    index: true,
  },
  auctionId: {
    type: String,
    required: false,
    index: true,
  },
  action: {
    type: String,
    required: true,
    enum: [
      'USER_REGISTERED',
      'USER_LOGIN',
      'BID_PLACED',
      'BID_REJECTED_OUTBID',
      'BID_REJECTED_EXPIRED',
      'AUCTION_RETRIEVED',
    ],
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('ActivityLog', ActivityLogSchema);
