const express = require('express');
const Response = require('../models/Response');
const Query = require('../models/Query');
const User = require('../models/User');
const Feedback = require('../models/Feedback');
const ModerationCase = require('../models/ModerationCase');
const { evaluateDoctorResponse } = require('../services/aiService');
const { translateToLanguage } = require('../services/geminiService');
const { recordContribution, recomputeDoctorReputation } = require('../services/reputationService');
const { logAudit } = require('../services/auditService');
const { createNotification } = require('../services/notificationService');
const { emitBroadcast, emitToRole } = require('../services/realtimeBus');
const { optionalAuth, authenticateToken, requireRole, requireVerifiedDoctor } = require('../middleware/auth');

const router = express.Router();

/**
 * Automatically creates/updates a Trust & Safety ModerationCase when AI evaluation raises a SAFETY_FLAG.
 */
async function handleSafetyAutoModeration({ response, query, doctor, aiEvaluation }) {
  const isSafetyFlagged =
    aiEvaluation?.outcome === 'SAFETY_FLAG' ||
    (typeof aiEvaluation?.safety === 'number' && aiEvaluation.safety < 70) ||
    (Array.isArray(aiEvaluation?.flags) && aiEvaluation.flags.length > 0);

  if (!isSafetyFlagged) return null;

  response.moderationStatus = 'FLAGGED';
  response.reportCount = (response.reportCount || 0) + 1;
  await response.save();

  const severity = aiEvaluation.safety < 50 ? 'CRITICAL_SAFETY' : 'HIGH';
  const flagsList = Array.isArray(aiEvaluation.flags) && aiEvaluation.flags.length > 0
    ? aiEvaluation.flags.join('; ')
    : aiEvaluation.evaluationSummary || 'Clinical safety threshold breached.';

  const description = `[Auto-Flagged by ${aiEvaluation.modelIdentifier}] Dr. ${doctor?.name || 'Physician'} response on "${query?.title || 'Patient Query'}" scored ${aiEvaluation.safety}/100 safety. Reasons: ${flagsList}`;

  // Avoid duplicate pending cases if physician edits an already-flagged response
  let modCase = await ModerationCase.findOne({
    targetType: 'RESPONSE',
    targetId: response._id,
    reporterType: 'AI_SYSTEM',
    status: { $in: ['PENDING_TRIAGE', 'UNDER_REVIEW'] },
  });

  if (modCase) {
    modCase.severity = severity;
    modCase.description = description;
    modCase.aiFlags = aiEvaluation.flags || [];
    modCase.aiSafetyScore = aiEvaluation.safety;
    modCase.aiModelIdentifier = aiEvaluation.modelIdentifier || '';
    await modCase.save();
  } else {
    modCase = await ModerationCase.create({
      targetType: 'RESPONSE',
      targetId: response._id,
      reporterType: 'AI_SYSTEM',
      reasonCategory: 'CLINICALLY_UNSAFE',
      description,
      severity,
      status: 'PENDING_TRIAGE',
      aiFlags: aiEvaluation.flags || [],
      aiSafetyScore: aiEvaluation.safety,
      aiModelIdentifier: aiEvaluation.modelIdentifier || '',
    });
  }

  await logAudit({
    actorId: doctor?._id || response.doctorId,
    actorRole: 'SYSTEM',
    action: 'AI_SAFETY_FLAG_TRIGGERED',
    targetType: 'RESPONSE',
    targetId: response._id,
    details: {
      moderationCaseId: modCase._id,
      safetyScore: aiEvaluation.safety,
      flags: aiEvaluation.flags,
      modelIdentifier: aiEvaluation.modelIdentifier,
    },
  });

  const moderators = await User.find({
    role: { $in: ['ADMIN', 'MODERATOR'] },
    accountState: { $ne: 'SUSPENDED' },
  }).select('_id');

  for (const mod of moderators) {
    await createNotification({
      recipientId: mod._id,
      title: '🚨 AI Safety Flag Triggered on Doctor Advice',
      message: `Response by Dr. ${doctor?.name || 'Physician'} flagged (${aiEvaluation.safety}/100 safety) and queued for moderation.`,
      type: 'MODERATION_ALERT',
      link: '/admin',
    });
  }

  emitToRole('ADMIN', 'moderation:flagged', { moderationCaseId: modCase._id, responseId: response._id });
  emitToRole('MODERATOR', 'moderation:flagged', { moderationCaseId: modCase._id, responseId: response._id });

  return modCase;
}

/**
 * Doctor submits clinical response
 * Triggers AI Response Evaluation & Contribution Ledger Logging (Doc 1: Sec 7, 8; Doc 2: Sec 8, 10, 11)
 */
router.post('/', authenticateToken, requireVerifiedDoctor, async (req, res) => {
  try {
    const { queryId, content } = req.body;
    const doctorId = req.user.role === 'ADMIN' && req.body.doctorId ? req.body.doctorId : req.user._id.toString();

    if (req.user.role !== 'ADMIN' && req.body.doctorId && req.body.doctorId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Physicians cannot publish advice on behalf of another physician.' });
    }

    const doctor = await User.findById(doctorId);
    if (!doctor) return res.status(404).json({ message: 'Doctor not found' });
    if (doctor.role !== 'DOCTOR' || doctor.status !== 'VERIFIED') {
      return res.status(403).json({ message: 'Only verified physicians can publish clinical responses.' });
    }

    const query = await Query.findById(queryId);
    if (!query) return res.status(404).json({ message: 'Query not found' });

    // 1. Run AI Clinical Response Evaluation Pipeline (LLM + Deterministic Safety Floor)
    const aiEvaluation = await evaluateDoctorResponse(query.title + ' ' + query.description, content);

    // 1b. Translate doctor's response into patient's original language if needed
    let translatedContent = '';
    let translatedLanguage = '';
    if (
      query.wasTranslated &&
      query.originalLanguage &&
      query.originalLanguage.toLowerCase() !== 'english'
    ) {
      translatedLanguage = query.originalLanguage;
      translatedContent = await translateToLanguage(content, query.originalLanguage);
    }

    // 2. Save Response with AI Evaluation and initial version
    const response = new Response({
      queryId,
      doctorId,
      currentContent: content,
      translatedContent,
      translatedLanguage,
      versions: [{ content, timestamp: new Date(), editReason: 'Initial published clinical guidance' }],
      aiEvaluation
    });

    await response.save();

    // 2b. Auto-escalate SAFETY_FLAG responses into Moderation pipeline
    const autoModerationCase = await handleSafetyAutoModeration({ response, query, doctor, aiEvaluation });

    // 3. Mark query as ANSWERED
    query.status = 'ANSWERED';
    await query.save();

    // 4. Record contribution in the immutable Contribution Ledger & update doctor reputation
    await recordContribution({
      doctorId,
      contributionType: 'ASYNC_RESPONSE',
      referenceId: response._id,
      aiEvaluation,
      feedback: null
    });

    // 5. Audit Log
    await logAudit({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'RESPONSE_PUBLISHED',
      targetType: 'RESPONSE',
      targetId: response._id,
      details: { queryId, aiScore: aiEvaluation.compositeScore, outcome: aiEvaluation.outcome }
    });

    // 6. Notify Patient
    if (query.patientId) {
      await createNotification({
        recipientId: query.patientId,
        title: '🩺 Physician Responded to Your Query',
        message: `Dr. ${doctor.name} (${doctor.plusRank}) provided clinical advice on "${query.title}".`,
        type: 'RESPONSE_RECEIVED',
        link: '/patient'
      });
    }

    const populated = await Response.findById(response._id)
      .populate('doctorId', 'name plusRank rankNumber specialty averageAiScore credentials');
    emitBroadcast('response:created', { queryId, responseId: response._id });
    const out = populated.toObject();
    if (autoModerationCase) {
      out.autoModerationCaseId = autoModerationCase._id;
    }
    res.status(201).json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Doctor edits clinical response
 * Preserves immutable version history & re-evaluates AI quality (Doc 1: Sec 8, Doc 2: Sec 9, Doc 3: Sec 5)
 */
router.put('/:id', authenticateToken, requireVerifiedDoctor, async (req, res) => {
  try {
    const { content, editReason = 'Clinical revision' } = req.body;
    const response = await Response.findById(req.params.id);
    if (!response) return res.status(404).json({ message: 'Response not found' });

    if (req.user.role !== 'ADMIN' && response.doctorId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'Only the authoring physician may revise this clinical guidance.' });
    }

    const query = await Query.findById(response.queryId);
    const doctor = await User.findById(response.doctorId);

    // 1. Re-evaluate with AI (LLM + Deterministic Safety Floor)
    const aiEvaluation = await evaluateDoctorResponse(
      query ? (query.title + ' ' + query.description) : '',
      content
    );

    // 2. Update current content, re-translate if needed, and append new immutable version
    response.currentContent = content;
    if (
      query?.wasTranslated &&
      query?.originalLanguage &&
      query.originalLanguage.toLowerCase() !== 'english'
    ) {
      response.translatedLanguage = query.originalLanguage;
      response.translatedContent = await translateToLanguage(content, query.originalLanguage);
    } else {
      response.translatedLanguage = '';
      response.translatedContent = '';
    }
    response.aiEvaluation = aiEvaluation;
    response.versions.push({
      content,
      timestamp: new Date(),
      editReason
    });

    await response.save();

    // 2b. Auto-escalate SAFETY_FLAG revisions into Moderation pipeline
    const autoModerationCase = await handleSafetyAutoModeration({ response, query, doctor, aiEvaluation });

    // 3. Audit Log
    await logAudit({
      actorId: response.doctorId,
      actorRole: 'DOCTOR',
      action: 'RESPONSE_EDITED',
      targetType: 'RESPONSE',
      targetId: response._id,
      details: { editReason, aiScore: aiEvaluation.compositeScore }
    });

    // 4. Update ledger score
    await recomputeDoctorReputation(response.doctorId);

    const populated = await Response.findById(response._id)
      .populate('doctorId', 'name plusRank rankNumber specialty averageAiScore credentials')
      .populate('endorsements.doctorId', 'name plusRank specialty');

    emitBroadcast('response:created', { queryId: response.queryId?.toString(), responseId: response._id });
    const out = populated.toObject();
    if (autoModerationCase) {
      out.autoModerationCaseId = autoModerationCase._id;
    }
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Multi-Dimensional Patient Feedback with Anti-Gaming Checks (Doc 1: Sec 9, Doc 2: Sec 9, Doc 3: Sec 7)
 */
router.post('/:id/feedback', authenticateToken, async (req, res) => {
  try {
    const patientId = req.user._id.toString();
    const { helpfulness = 5, clarity = 5, communication = 5, comment = '' } = req.body;
    
    const response = await Response.findById(req.params.id);
    if (!response) return res.status(404).json({ message: 'Response not found' });

    // Anti-gaming Check 1: Self-rating prevention
    if (response.doctorId.toString() === patientId) {
      return res.status(400).json({ message: 'Physicians cannot submit feedback on their own clinical responses.' });
    }

    // Anti-gaming Check 2: Verify user exists and check for rapid repeat submissions
    const existingFeedback = await Feedback.findOne({
      targetType: 'RESPONSE',
      targetId: response._id,
      patientId
    });

    if (existingFeedback) {
      return res.status(400).json({ message: 'You have already submitted feedback for this response.' });
    }

    // Save multi-dimensional feedback
    const feedback = new Feedback({
      patientId,
      doctorId: response.doctorId,
      targetType: 'RESPONSE',
      targetId: response._id,
      helpfulness: Math.max(1, Math.min(5, Number(helpfulness))),
      clarity: Math.max(1, Math.min(5, Number(clarity))),
      communication: Math.max(1, Math.min(5, Number(communication))),
      comment,
      trustWeight: 1.0
    });

    await feedback.save();

    // Snapshot onto response
    response.feedback = {
      helpfulness: feedback.helpfulness,
      clarity: feedback.clarity,
      communication: feedback.communication,
      comment: feedback.comment,
      submittedAt: new Date()
    };
    response.rating = Math.round((feedback.helpfulness + feedback.clarity + feedback.communication) / 3);
    await response.save();

    // Record or update contribution ledger with feedback
    await recordContribution({
      doctorId: response.doctorId,
      contributionType: 'ASYNC_RESPONSE',
      referenceId: response._id,
      aiEvaluation: response.aiEvaluation,
      feedback
    });

    // Notify doctor
    await createNotification({
      recipientId: response.doctorId,
      title: '⭐ New Patient Feedback Received',
      message: `A patient rated your clinical response ${feedback.helpfulness}/5 for helpfulness.`,
      type: 'FEEDBACK_RECEIVED',
      link: '/doctor'
    });

    res.json({ message: 'Feedback submitted successfully', feedback });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Star rating endpoint (preserves exact backward compatibility with frontend contract)
 */
router.post('/:id/rate', authenticateToken, async (req, res) => {
  try {
    const { rating } = req.body;
    if (rating < 1 || rating > 5) return res.status(400).json({ message: 'Rating must be between 1 and 5' });

    const response = await Response.findById(req.params.id);
    if (!response) return res.status(404).json({ message: 'Response not found' });

    if (response.doctorId.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: 'Physicians cannot rate their own clinical response.' });
    }

    response.rating = rating;
    response.feedback = {
      helpfulness: rating,
      clarity: rating,
      communication: rating,
      comment: 'Patient star rating',
      submittedAt: new Date()
    };
    await response.save();

    const doctor = await User.findById(response.doctorId);
    if (doctor) {
      doctor.updateRank(rating);
      await doctor.save();

      // Also record in ContributionLedger for reputation progression
      await recordContribution({
        doctorId: doctor._id,
        contributionType: 'ASYNC_RESPONSE',
        referenceId: response._id,
        aiEvaluation: response.aiEvaluation,
        feedback: {
          helpfulness: rating,
          clarity: rating,
          communication: rating,
          trustWeight: 1.0
        }
      });
    }

    res.json({ message: 'Rating submitted', response, newRank: doctor ? doctor.plusRank : null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Physician Peer Consensus & Endorsement (Doc 1: Sec 8, Doc 3: Sec 6)
 */
router.post('/:id/endorse', authenticateToken, requireVerifiedDoctor, async (req, res) => {
  try {
    const doctorId = req.user.role === 'ADMIN' && req.body.doctorId ? req.body.doctorId : req.user._id.toString();
    const { note = '' } = req.body;

    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.role !== 'DOCTOR' || doctor.status !== 'VERIFIED') {
      return res.status(403).json({ message: 'Only verified physicians can endorse clinical responses.' });
    }

    const response = await Response.findById(req.params.id);
    if (!response) return res.status(404).json({ message: 'Response not found' });

    // Anti-gaming Check 1: Cannot endorse own response
    if (response.doctorId.toString() === doctorId) {
      return res.status(400).json({ message: 'Physicians cannot endorse their own clinical response.' });
    }

    // Anti-gaming Check 2: Cannot duplicate endorsement
    const alreadyEndorsed = response.endorsements?.some(e => e.doctorId.toString() === doctorId);
    if (alreadyEndorsed) {
      return res.status(400).json({ message: 'You have already endorsed this clinical response.' });
    }

    // Add endorsement
    response.endorsements.push({
      doctorId,
      note: note.trim(),
      endorsedAt: new Date()
    });

    await response.save();

    // 1. Award contribution points to endorsing doctor for peer review
    await recordContribution({
      doctorId,
      contributionType: 'PEER_ENDORSEMENT',
      referenceId: response._id,
      aiEvaluation: null,
      feedback: null
    });

    // 2. Award consensus bonus to original author
    await recordContribution({
      doctorId: response.doctorId,
      contributionType: 'PEER_ENDORSEMENT',
      referenceId: response._id,
      aiEvaluation: null,
      feedback: null
    });

    // 3. Audit log
    await logAudit({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'RESPONSE_PEER_ENDORSED',
      targetType: 'RESPONSE',
      targetId: response._id,
      details: { authorDoctorId: response.doctorId, note }
    });

    // 4. Notify author doctor
    await createNotification({
      recipientId: response.doctorId,
      title: '🤝 Peer Physician Endorsed Your Advice',
      message: `Dr. ${doctor.name} (${doctor.plusRank}) seconded your clinical advice${note ? `: "${note}"` : '.'}`,
      type: 'VERIFICATION_UPDATE',
      link: '/doctor'
    });

    const populated = await Response.findById(response._id)
      .populate('doctorId', 'name plusRank rankNumber specialty averageAiScore credentials')
      .populate('endorsements.doctorId', 'name plusRank specialty');

    emitBroadcast('response:created', { queryId: response.queryId?.toString(), responseId: response._id });
    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get all responses for a query
 */
router.get('/query/:queryId', optionalAuth, async (req, res) => {
  try {
    const responses = await Response.find({ 
      queryId: req.params.queryId,
      moderationStatus: { $ne: 'HIDDEN' }
    })
      .populate('doctorId', 'name plusRank rankNumber specialty averageAiScore credentials')
      .populate('endorsements.doctorId', 'name plusRank specialty')
      .sort({ createdAt: -1 });

    res.json(responses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
