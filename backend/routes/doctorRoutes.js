const express = require('express');
const User = require('../models/User');
const LiveSession = require('../models/LiveSession');
const Feedback = require('../models/Feedback');
const { recordContribution } = require('../services/reputationService');
const { logAudit } = require('../services/auditService');
const { createNotification } = require('../services/notificationService');
const { emitToUser, emitToRoom, emitBroadcast } = require('../services/realtimeBus');
const { authenticateToken, requireRole } = require('../middleware/auth');

const router = express.Router();

const METERED_CACHE_TTL_MS = 5 * 60 * 1000;
let meteredCache = { url: '', expiresAt: 0, servers: null };

function buildStaticIceConfig() {
  const rawStun = (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const iceServers = rawStun.map((urls) => ({ urls }));

  const turnUrls = (process.env.TURN_URL || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  if (turnUrls.length > 0) {
    const turnEntry = {
      urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
    };
    if (process.env.TURN_USERNAME?.trim()) {
      turnEntry.username = process.env.TURN_USERNAME.trim();
    }
    if (process.env.TURN_CREDENTIAL?.trim()) {
      turnEntry.credential = process.env.TURN_CREDENTIAL.trim();
    }
    iceServers.push(turnEntry);
  }

  return {
    iceServers,
    turnConfigured: turnUrls.length > 0,
    relayMode: turnUrls.length > 0 ? 'static-turn' : 'stun-only',
  };
}

async function resolveIceConfig() {
  const baseline = buildStaticIceConfig();
  const meteredUrl = (process.env.METERED_TURN_API_URL || '').trim();
  if (!meteredUrl || baseline.turnConfigured) {
    return baseline;
  }

  const now = Date.now();
  if (meteredCache.servers && meteredCache.url === meteredUrl && now < meteredCache.expiresAt) {
    return {
      iceServers: meteredCache.servers,
      turnConfigured: true,
      relayMode: 'metered-dynamic-turn',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(meteredUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (resp.ok) {
      const payload = await resp.json();
      const dynamicServers = Array.isArray(payload) ? payload : payload?.iceServers;
      if (Array.isArray(dynamicServers) && dynamicServers.length > 0) {
        const merged = [...baseline.iceServers, ...dynamicServers];
        meteredCache = { url: meteredUrl, expiresAt: now + METERED_CACHE_TTL_MS, servers: merged };
        return {
          iceServers: merged,
          turnConfigured: true,
          relayMode: 'metered-dynamic-turn',
        };
      }
    }
  } catch (err) {
    console.warn('[ByteMed TURN] Metered credential fetch failed, falling back to static ICE:', err.message);
  }

  return baseline;
}

router.resolveIceConfig = resolveIceConfig;

function isSelfOrAdmin(req, targetId) {
  return req.user?.role === 'ADMIN' || req.user?._id?.toString() === String(targetId);
}

/**
 * Get available verified doctors for live consultations
 */
router.get('/available', async (req, res) => {
  try {
    const { specialty } = req.query;

    const filter = { 
      role: 'DOCTOR', 
      status: 'VERIFIED', 
      availability: 'AVAILABLE'
    };

    if (specialty && specialty !== 'All') {
      filter.specialty = specialty;
    }

    const doctors = await User.find(filter)
      .select('name specialty plusRank rankNumber availability credentials ratingSum ratingCount totalReputationScore averageAiScore averagePatientRating liveSessionsCount contributionsCount lastActiveAt');
    res.json(doctors);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Submit or update physician specialty & medical license credentials during onboarding/review
 */
router.put('/me/onboarding', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'DOCTOR') {
      return res.status(403).json({ message: 'Physician account required for credential onboarding.' });
    }
    const cleanSpecialty = typeof req.body?.specialty === 'string' && req.body.specialty.trim()
      ? req.body.specialty.trim().slice(0, 60)
      : '';
    const cleanLicense = typeof req.body?.licenseNumber === 'string'
      ? req.body.licenseNumber.trim().slice(0, 80)
      : '';
    const cleanCredentials = typeof req.body?.credentials === 'string'
      ? req.body.credentials.trim().slice(0, 160)
      : '';
    const cleanBio = typeof req.body?.bio === 'string'
      ? req.body.bio.trim().slice(0, 1000)
      : undefined;

    if (!cleanLicense && !cleanCredentials) {
      return res.status(400).json({ message: 'Please provide your Medical License Number for verification review.' });
    }

    const doctor = await User.findById(req.user._id);
    if (!doctor) return res.status(404).json({ message: 'Doctor not found' });

    const finalSpecialty = cleanSpecialty || doctor.specialty || 'General';
    doctor.specialty = finalSpecialty;
    doctor.credentials = cleanCredentials || `${finalSpecialty} - Lic #${cleanLicense}`;
    if (cleanBio !== undefined) doctor.bio = cleanBio;
    await doctor.save();

    await logAudit({
      actorId: doctor._id,
      actorRole: doctor.role,
      action: 'DOCTOR_CREDENTIALS_UPDATED',
      targetType: 'DOCTOR',
      targetId: doctor._id,
      details: { specialty: doctor.specialty, hasLicense: true },
    });

    return res.json({
      message: 'Medical credentials updated and queued for Admin verification.',
      doctor: {
        id: doctor._id,
        specialty: doctor.specialty,
        credentials: doctor.credentials,
        status: doctor.status,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Get WebRTC STUN/TURN ICE configuration for live video consultations
 * Supports either dynamic short-lived Metered API credentials (METERED_TURN_API_URL) or static TURN env vars.
 */
router.get('/ice-config', authenticateToken, async (req, res) => {
  const config = await resolveIceConfig();
  return res.json(config);
});

/**
 * Approve doctor (ADMIN only)
 */
router.put('/:id/approve', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Admin privileges required to approve medical licenses.' });
    }

    const doctor = await User.findById(req.params.id);
    if (!doctor || doctor.role !== 'DOCTOR') return res.status(404).json({ message: 'Doctor not found' });
    
    doctor.status = 'VERIFIED';
    doctor.accountState = 'ACTIVE';
    await doctor.save();

    await logAudit({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'DOCTOR_VERIFIED',
      targetType: 'DOCTOR',
      targetId: doctor._id,
      details: { manualApproval: true, selfApproved: req.user._id.toString() === doctor._id.toString() }
    });

    res.json(doctor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Update doctor availability toggle
 */
router.put('/:id/availability', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Only the physician or an admin may change availability.' });
    }
    const { availability } = req.body;
    if (!['AVAILABLE', 'OFFLINE'].includes(availability)) {
      return res.status(400).json({ message: 'Invalid availability state' });
    }

    const doctor = await User.findById(req.params.id);
    if (!doctor || doctor.role !== 'DOCTOR') return res.status(404).json({ message: 'Doctor not found' });
    if (doctor.status !== 'VERIFIED') return res.status(403).json({ message: 'Doctor is not verified yet.' });

    // If the doctor explicitly switches back to AVAILABLE/OFFLINE, close any dangling session locks
    await LiveSession.updateMany(
      { doctorId: doctor._id, status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] } },
      { $set: { status: 'CANCELLED', endedAt: new Date() } }
    );

    doctor.availability = availability;
    doctor.lastActiveAt = new Date();
    await doctor.save();

    await logAudit({
      actorId: doctor._id,
      actorRole: 'DOCTOR',
      action: 'DOCTOR_AVAILABILITY_CHANGED',
      targetType: 'DOCTOR',
      targetId: doctor._id,
      details: { availability }
    });

    emitBroadcast('doctors:updated', { doctorId: doctor._id, availability });
    res.json(doctor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Doctor active presence heartbeat (Doc 1: Sec 11, Doc 3: Sec 9)
 */
router.put('/:id/heartbeat', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized heartbeat update.' });
    }
    const doctor = await User.findByIdAndUpdate(
      req.params.id,
      { $set: { lastActiveAt: new Date() } },
      { returnDocument: 'after' }
    ).select('availability lastActiveAt');

    await LiveSession.updateMany(
      { doctorId: req.params.id, status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] } },
      { $set: { lastHeartbeat: new Date() } }
    );

    res.json({ ok: true, availability: doctor?.availability });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Check live session status for patient while waiting for doctor to accept
 */
router.get('/session/:sessionId/status', authenticateToken, async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.sessionId)
      .populate('doctorId', 'name specialty plusRank availability');

    if (!session) {
      return res.status(404).json({ message: 'Session not found' });
    }

    const callerId = req.user._id.toString();
    const isParticipant =
      req.user.role === 'ADMIN' ||
      session.patientId?.toString() === callerId ||
      session.doctorId?._id?.toString() === callerId ||
      session.doctorId?.toString() === callerId;
    if (!isParticipant) {
      return res.status(403).json({ message: 'Unauthorized consultation status access.' });
    }

    // Check timeout per Doc 1 (Sec 10, 11) - 45s connection lease
    if (session.status === 'RESERVED' && Date.now() - new Date(session.startedAt).getTime() > 45000) {
      session.status = 'TIMEOUT_EXPIRED';
      session.endedAt = new Date();
      await session.save();
      // Release doctor availability
      if (session.doctorId) {
        await User.findByIdAndUpdate(session.doctorId._id, { $set: { availability: 'AVAILABLE' } });
      }
    }

    res.json({
      status: session.status,
      roomUrl: session.roomUrl,
      doctorId: session.doctorId?._id,
      doctorName: session.doctorId?.name,
      doctorAvailability: session.doctorId?.availability
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Cancel session before acceptance (Patient cancels call)
 */
router.post('/session/:sessionId/cancel', authenticateToken, async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ message: 'Session not found' });
    }
    const callerId = req.user._id.toString();
    const isParticipant =
      req.user.role === 'ADMIN' ||
      session.patientId?.toString() === callerId ||
      session.doctorId?.toString() === callerId;
    if (!isParticipant) {
      return res.status(403).json({ message: 'Unauthorized consultation cancellation.' });
    }
    if (['RESERVED', 'CONNECTING'].includes(session.status)) {
      session.status = 'CANCELLED';
      session.endedAt = new Date();
      await session.save();
      await User.findByIdAndUpdate(session.doctorId, { $set: { availability: 'AVAILABLE' } });
    }
    res.json({ cancelled: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Atomic reservation lock for live consultation (Doc 1: Sec 10, Doc 3: Sec 8)
 */
router.post('/:id/book', authenticateToken, async (req, res) => {
  try {
    if (req.body?.patientId && req.user.role !== 'ADMIN' && String(req.body.patientId) !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Cannot book consultations on behalf of another user.' });
    }
    if (String(req.params.id) === req.user._id.toString()) {
      return res.status(400).json({ message: 'Physicians cannot book a live consultation with themselves.' });
    }
    const patientId = req.user.role === 'ADMIN' && req.body?.patientId ? req.body.patientId : req.user._id;

    // Atomic compare-and-swap: only reserve if currently AVAILABLE
    const doctor = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'DOCTOR', availability: 'AVAILABLE' },
      { $set: { availability: 'RESERVED' } },
      { returnDocument: 'after' }
    );

    if (!doctor) {
      return res.status(409).json({ message: 'Doctor is not available or already reserved by another patient' });
    }

    const roomUrl = `/room/${doctor._id}`;

    // Create LiveSession record in RESERVED status (calling)
    let liveSession = null;
    if (patientId) {
      liveSession = new LiveSession({
        doctorId: doctor._id,
        patientId,
        roomUrl,
        status: 'RESERVED',
        startedAt: new Date(),
        reservationExpiresAt: new Date(Date.now() + 45000)
      });
      await liveSession.save();

      // Notify doctor
      await createNotification({
        recipientId: doctor._id,
        title: '📞 Patient Connected for Live Consultation',
        message: 'A patient has engaged your live consultation room.',
        type: 'SESSION_INVITE',
        link: roomUrl
      });
    }

    await logAudit({
      actorId: patientId || doctor._id,
      actorRole: 'PATIENT',
      action: 'LIVE_SESSION_BOOKED',
      targetType: 'DOCTOR',
      targetId: doctor._id,
      details: { sessionId: liveSession?._id, roomUrl }
    });

    if (liveSession) {
      emitToUser(doctor._id, 'call:incoming', { sessionId: liveSession._id, roomUrl });
    }
    emitBroadcast('doctors:updated', { doctorId: doctor._id, availability: doctor.availability });

    res.json({
      message: 'Consultation booked successfully',
      roomUrl,
      sessionId: liveSession?._id
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get all verified doctors (for leaderboard and listings)
 */
router.get('/', async (req, res) => {
  try {
    const doctors = await User.find({ role: 'DOCTOR', status: 'VERIFIED' })
      .select('name specialty credentials status availability plusRank rankNumber totalReputationScore averageAiScore averagePatientRating contributionsCount liveSessionsCount ratingSum ratingCount createdAt');
    res.json(doctors);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get specific doctor details
 */
router.get('/:id', async (req, res) => {
  try {
    const doctor = await User.findById(req.params.id)
      .select('name specialty credentials status availability plusRank rankNumber totalReputationScore averageAiScore averagePatientRating contributionsCount liveSessionsCount ratingSum ratingCount bio');
    if (!doctor) return res.status(404).json({ message: 'Doctor not found' });
    res.json(doctor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Doctor polls for incoming live consultation requests
 */
router.get('/:id/incoming-call', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized incoming call check.' });
    }
    const cutoff = new Date(Date.now() - 45000);
    const session = await LiveSession.findOne({
      doctorId: req.params.id,
      status: { $in: ['RESERVED', 'CONNECTING'] },
      startedAt: { $gte: cutoff }
    }).populate('patientId', 'name email');

    if (!session) {
      const doc = await User.findById(req.params.id);
      if (doc && doc.availability === 'RESERVED') {
        const anyActive = await LiveSession.findOne({
          doctorId: req.params.id,
          status: 'IN_SESSION'
        });
        if (!anyActive) {
          doc.availability = 'AVAILABLE';
          await doc.save();
        }
      }
      return res.json({ incoming: false });
    }

    const elapsed = Date.now() - new Date(session.startedAt).getTime();
    const timeRemainingSeconds = Math.max(0, Math.round((45000 - elapsed) / 1000));

    res.json({
      incoming: true,
      session: {
        _id: session._id,
        patient: session.patientId,
        roomUrl: session.roomUrl,
        startedAt: session.startedAt,
        timeRemainingSeconds
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get active ongoing IN_SESSION consultation for a doctor (so they can rejoin or release a stuck lock)
 */
router.get('/:id/active-session', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized active session check.' });
    }
    const session = await LiveSession.findOne({
      doctorId: req.params.id,
      status: { $in: ['IN_SESSION', 'RESERVED', 'CONNECTING'] }
    })
      .sort({ startedAt: -1 })
      .populate('patientId', 'name email');

    res.json({ active: Boolean(session), session: session || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Doctor accepts incoming call
 */
router.post('/:id/accept-call', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized call action.' });
    }
    const session = await LiveSession.findOne({
      doctorId: req.params.id,
      status: { $in: ['RESERVED', 'CONNECTING'] }
    }).sort({ startedAt: -1 });

    if (!session) {
      return res.status(404).json({ message: 'No active incoming consultation found.' });
    }

    session.status = 'IN_SESSION';
    await session.save();

    await logAudit({
      actorId: req.params.id,
      actorRole: 'DOCTOR',
      action: 'LIVE_SESSION_ACCEPTED',
      targetType: 'LIVE_SESSION',
      targetId: session._id,
      details: { doctorId: req.params.id, patientId: session.patientId }
    });

    res.json({ accepted: true, roomUrl: session.roomUrl, sessionId: session._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Doctor declines incoming call
 */
router.post('/:id/decline-call', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized call action.' });
    }
    const session = await LiveSession.findOne({
      doctorId: req.params.id,
      status: { $in: ['RESERVED', 'CONNECTING'] }
    }).sort({ startedAt: -1 });

    if (session) {
      session.status = 'CANCELLED';
      session.endedAt = new Date();
      await session.save();
    }

    await User.findByIdAndUpdate(req.params.id, { $set: { availability: 'AVAILABLE' } });

    await logAudit({
      actorId: req.params.id,
      actorRole: 'DOCTOR',
      action: 'LIVE_SESSION_DECLINED',
      targetType: 'LIVE_SESSION',
      targetId: session?._id,
      details: { doctorId: req.params.id }
    });

    const declinePayload = {
      doctorId: req.params.id,
      sessionId: session?._id || null,
      message: 'The doctor is currently unavailable and declined the consultation.'
    };
    emitToRoom(req.params.id, 'call:declined', declinePayload);
    if (session?.patientId) {
      emitToUser(session.patientId, 'call:declined', declinePayload);
    }

    emitBroadcast('doctors:updated', { doctorId: req.params.id, availability: 'AVAILABLE' });
    res.json({ declined: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * End live consultation session, release lock, record session duration and contribution
 */
router.post('/:id/end-session', authenticateToken, async (req, res) => {
  try {
    const { durationSeconds = 120, clinicalNotes = '', prescribedRecommendations = '' } = req.body;

    // Look up active session first so unrelated third parties cannot terminate someone else's consultation
    const activeSession = await LiveSession.findOne({
      doctorId: req.params.id,
      status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] }
    }).sort({ startedAt: -1 });

    const isDoctorOrAdmin = isSelfOrAdmin(req, req.params.id);
    const isSessionPatient =
      activeSession && activeSession.patientId?.toString() === req.user._id.toString();

    if (!isDoctorOrAdmin && !isSessionPatient) {
      return res.status(403).json({ message: 'Unauthorized to conclude this live consultation.' });
    }

    // Find and update doctor state
    const doctor = await User.findOneAndUpdate(
      { _id: req.params.id, role: 'DOCTOR' },
      { $set: { availability: 'AVAILABLE' }, $inc: { liveSessionsCount: 1 } },
      { returnDocument: 'after' }
    );

    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    const session = activeSession;

    let sessionId = null;
    if (session) {
      session.status = 'COMPLETED';
      session.endedAt = new Date();
      session.durationSeconds = durationSeconds;
      if (clinicalNotes) session.clinicalNotes = clinicalNotes;
      if (prescribedRecommendations) session.prescribedRecommendations = prescribedRecommendations;
      await session.save();
      sessionId = session._id;

      // Record in Contribution Ledger
      const durationMins = Math.max(1, Math.round(durationSeconds / 60));
      await recordContribution({
        doctorId: doctor._id,
        contributionType: 'LIVE_SESSION',
        referenceId: session._id,
        aiEvaluation: null,
        feedback: null,
        durationMinutes: durationMins
      });

      // Prompt patient for review
      if (session.patientId) {
        await createNotification({
          recipientId: session.patientId,
          title: '💬 Rate Your Live Consultation',
          message: `Your session with Dr. ${doctor.name} has concluded. Please provide feedback on helpfulness and communication.`,
          type: 'SESSION_FEEDBACK_REQUIRED',
          link: '/patient/consultations'
        });
      }
    }

    await logAudit({
      actorId: doctor._id,
      actorRole: 'DOCTOR',
      action: 'LIVE_SESSION_COMPLETED',
      targetType: 'LIVE_SESSION',
      targetId: sessionId,
      details: { durationSeconds, doctorId: doctor._id, hasNotes: Boolean(clinicalNotes) }
    });

    emitBroadcast('doctors:updated', { doctorId: doctor._id, availability: 'AVAILABLE' });
    res.json({
      message: 'Consultation concluded and recorded. Doctor is available again.',
      sessionId,
      session
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get patient clinical consultation records
 */
router.get('/patient-records/:patientId', authenticateToken, async (req, res) => {
  try {
    const isSelfOrAdminCaller = isSelfOrAdmin(req, req.params.patientId);
    const isVerifiedDoctor = req.user.role === 'DOCTOR' && req.user.status === 'VERIFIED';
    if (!isSelfOrAdminCaller && !isVerifiedDoctor) {
      return res.status(403).json({ message: 'Unauthorized patient record access.' });
    }
    const filter = {
      patientId: req.params.patientId,
      status: 'COMPLETED',
    };
    if (!isSelfOrAdminCaller && isVerifiedDoctor) {
      filter.doctorId = req.user._id;
    }
    const sessions = await LiveSession.find(filter)
      .populate('doctorId', 'name specialty plusRank credentials averageAiScore')
      .sort({ endedAt: -1 });

    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Persist multi-dimensional feedback for a completed live consultation session
 */
router.post('/session/:sessionId/feedback', authenticateToken, async (req, res) => {
  try {
    const {
      patientId,
      helpfulness = 5,
      clarity = 5,
      communication = 5,
      comment = ''
    } = req.body;

    const session = await LiveSession.findById(req.params.sessionId);
    if (!session) {
      return res.status(404).json({ message: 'Live session not found' });
    }

    const effectivePatientId = patientId || req.user._id || session.patientId;
    if (req.user.role !== 'ADMIN' && session.patientId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only the consultation patient may submit feedback.' });
    }
    if (!effectivePatientId) {
      return res.status(400).json({ message: 'Patient identity is required for consultation feedback' });
    }

    if (session.doctorId.toString() === effectivePatientId.toString()) {
      return res.status(400).json({ message: 'Physicians cannot rate their own consultation.' });
    }

    if (session.feedbackSubmitted) {
      return res.status(400).json({ message: 'Feedback has already been recorded for this session.' });
    }

    const clampRating = (val) => Math.max(1, Math.min(5, Number(val) || 5));

    const feedback = new Feedback({
      patientId: effectivePatientId,
      doctorId: session.doctorId,
      targetType: 'LIVE_SESSION',
      targetId: session._id,
      helpfulness: clampRating(helpfulness),
      clarity: clampRating(clarity),
      communication: clampRating(communication),
      comment: comment.trim(),
      trustWeight: 1.0
    });
    await feedback.save();

    session.feedbackSubmitted = true;
    session.feedbackId = feedback._id;
    await session.save();

    const avgStar = (feedback.helpfulness + feedback.clarity + feedback.communication) / 3;
    await User.findByIdAndUpdate(session.doctorId, {
      $inc: { ratingSum: Math.round(avgStar), ratingCount: 1 }
    });

    await recordContribution({
      doctorId: session.doctorId,
      contributionType: 'LIVE_SESSION',
      referenceId: session._id,
      aiEvaluation: null,
      feedback,
      durationMinutes: Math.max(1, Math.round((session.durationSeconds || 120) / 60))
    });

    await createNotification({
      recipientId: session.doctorId,
      title: '⭐ Live Consultation Feedback Received',
      message: `A patient rated your live consultation ${avgStar.toFixed(1)}/5 stars.`,
      type: 'FEEDBACK_RECEIVED',
      link: '/doctor'
    });

    res.status(201).json({ message: 'Consultation feedback submitted cleanly', feedback });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get doctor session history
 */
router.get('/:id/sessions', authenticateToken, async (req, res) => {
  try {
    if (!isSelfOrAdmin(req, req.params.id)) {
      return res.status(403).json({ message: 'Unauthorized access to physician session log.' });
    }
    const sessions = await LiveSession.find({ doctorId: req.params.id })
      .populate('patientId', 'name')
      .sort({ startedAt: -1 })
      .limit(20);
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
