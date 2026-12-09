/**
 * ByteMed Stale Reservation & Presence Recovery Worker
 * Implements Doc 1 (Sec 11) & Doc 3 (Sec 9, 10)
 * Reconciles server state and releases doctors who were reserved but where no session established within 45s-60s.
 */

const User = require('../models/User');
const LiveSession = require('../models/LiveSession');
const { logAudit } = require('./auditService');

const RESERVATION_TIMEOUT_MS = 45 * 1000; // 45 seconds lease for incoming call response
const ABANDONED_SESSION_TIMEOUT_MS = 10 * 60 * 1000; // 10 minutes without room heartbeat

async function cleanStaleReservations() {
  try {
    const cutoffTime = new Date(Date.now() - RESERVATION_TIMEOUT_MS);

    // Find sessions in RESERVED state created earlier than cutoff
    const staleSessions = await LiveSession.find({
      status: { $in: ['RESERVED', 'CONNECTING'] },
      startedAt: { $lt: cutoffTime }
    });

    // Also recover abandoned IN_SESSION consultations with no room heartbeat
    const abandonedCutoff = new Date(Date.now() - ABANDONED_SESSION_TIMEOUT_MS);
    const abandonedSessions = await LiveSession.find({
      status: 'IN_SESSION',
      $or: [
        { lastHeartbeat: { $lt: abandonedCutoff } },
        { lastHeartbeat: { $exists: false }, startedAt: { $lt: abandonedCutoff } }
      ]
    });

    for (const session of [...staleSessions, ...abandonedSessions]) {
      const wasActive = session.status === 'IN_SESSION';
      session.status = 'TIMEOUT_EXPIRED';
      session.endedAt = new Date();
      await session.save();

      // Release doctor back to AVAILABLE if still in RESERVED or IN_SESSION state
      const doctor = await User.findOneAndUpdate(
        { _id: session.doctorId, availability: { $in: ['RESERVED', 'IN_SESSION'] } },
        { $set: { availability: 'AVAILABLE' } },
        { returnDocument: 'after' }
      );

      if (doctor) {
        await logAudit({
          actorId: doctor._id,
          actorRole: 'SYSTEM',
          action: 'DOCTOR_AVAILABILITY_CHANGED',
          targetType: 'DOCTOR',
          targetId: doctor._id,
          details: {
            reason: wasActive ? 'ABANDONED_SESSION_RECOVERED' : 'STALE_RESERVATION_LEASE_EXPIRED',
            previousState: session.status,
            newState: 'AVAILABLE',
            sessionId: session._id
          }
        });
      }
    }
  } catch (err) {
    console.error('Error running reservation reconciliation worker:', err);
  }
}

function startReservationWorker(intervalMs = 20000) {
  const timer = setInterval(cleanStaleReservations, intervalMs);
  return timer;
}

module.exports = {
  cleanStaleReservations,
  startReservationWorker
};
