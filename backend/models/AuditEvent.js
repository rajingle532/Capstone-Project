const mongoose = require('mongoose');

const AuditEventSchema = new mongoose.Schema({
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  actorRole: { type: String, default: 'SYSTEM' },
  action: {
    type: String,
    required: true,
    enum: [
      'USER_REGISTERED',
      'HEALTH_PROFILE_UPDATED',
      'DOCTOR_CREDENTIALS_SUBMITTED',
      'DOCTOR_VERIFIED',
      'DOCTOR_REJECTED',
      'DOCTOR_AVAILABILITY_CHANGED',
      'QUERY_PUBLISHED',
      'QUERY_FOLLOWUP_CREATED',
      'QUERY_FOLLOWUP_REPLIED',
      'RESPONSE_PUBLISHED',
      'RESPONSE_EDITED',
      'RESPONSE_PEER_ENDORSED',
      'FEEDBACK_SUBMITTED',
      'LIVE_SESSION_BOOKED',
      'LIVE_SESSION_ACCEPTED',
      'LIVE_SESSION_DECLINED',
      'LIVE_SESSION_COMPLETED',
      'REPUTATION_RECALCULATED',
      'MODERATION_ACTION_TAKEN',
      'AI_SAFETY_FLAG_TRIGGERED',
      'PASSWORD_CHANGED',
      'SESSIONS_REVOKED',
      'PASSWORD_RESET_REQUESTED',
      'PASSWORD_RESET_COMPLETED',
      'EMAIL_VERIFIED'
    ]
  },
  targetType: { type: String },
  targetId: { type: mongoose.Schema.Types.ObjectId },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('AuditEvent', AuditEventSchema);
