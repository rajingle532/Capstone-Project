const express = require('express');
const Query = require('../models/Query');
const User = require('../models/User');
const Response = require('../models/Response');
const { analyzeQuery, analyzeQueryEnhanced, generateClinicalTitle } = require('../services/aiService');
const { translateClinicalQuery } = require('../services/geminiService');
const { transcribeAudioWithLLM } = require('../services/llmClient');
const { logAudit } = require('../services/auditService');
const { createNotification } = require('../services/notificationService');
const { recordContribution } = require('../services/reputationService');
const { emitToRole, emitBroadcast } = require('../services/realtimeBus');
const { optionalAuth, authenticateToken, requireRole, requireVerifiedDoctor } = require('../middleware/auth');
const { persistMediaUrl } = require('../services/mediaStorage');

const router = express.Router();

/**
 * Preview AI Triage & Categorization in real-time before patient submits
 */
router.post('/simulate-triage', (req, res) => {
  try {
    const { title, description, transcript, imageObservations } = req.body;
    const analysis = analyzeQuery({ title, description, transcript, imageObservations });
    res.json(analysis);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Real Voice Speech-to-Text Transcription via Gemini Multimodal Audio or Whisper API,
 * with explicit simulated preset mode when `voiceSampleType` is requested without audio.
 */
router.post('/transcribe-voice', authenticateToken, async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm', language = 'auto', voiceSampleType } = req.body || {};

    if (typeof audioBase64 === 'string' && audioBase64.trim().length > 0) {
      if (audioBase64.length > 12_000_000) {
        return res.status(413).json({ error: 'Audio recording is too large. Keep voice notes under 90 seconds.' });
      }

      try {
        const sttResult = await transcribeAudioWithLLM({
          audioBase64,
          mimeType,
          languageHint: language,
        });

        if (!sttResult) {
          return res.status(503).json({
            error: 'No Cloud STT provider configured. Set GEMINI_API_KEY, OPENAI_API_KEY, or GROQ_API_KEY in backend/.env.',
            sttAvailable: false,
          });
        }

        if (!sttResult.transcript) {
          return res.status(422).json({
            error: 'No clear speech detected in the recording. Please speak closer to your microphone and try again.',
            sttAvailable: true,
            provider: sttResult.provider,
            model: sttResult.model,
          });
        }

        const ext = String(mimeType).includes('wav')
          ? 'wav'
          : String(mimeType).includes('mp3') || String(mimeType).includes('mpeg')
          ? 'mp3'
          : 'webm';

        return res.json({
          transcript: sttResult.transcript,
          detectedLanguage: sttResult.detectedLanguage,
          confidence: sttResult.confidence,
          provider: sttResult.provider,
          model: sttResult.model,
          isSimulatedSample: false,
          audioUrl: `patient_voice_${Date.now()}.${ext}`,
        });
      } catch (sttErr) {
        const httpStatus = sttErr.status === 429 ? 429 : 502;
        return res.status(httpStatus).json({
          error: `Speech-to-text transcription failed: ${sttErr.message}`,
          sttAvailable: false,
          quotaExceeded: sttErr.status === 429,
          status: sttErr.status || null,
        });
      }
    }

    if (!voiceSampleType) {
      return res.status(400).json({ error: 'Provide audioBase64 for transcription or voiceSampleType for demo sample.' });
    }

    const samples = {
      cardio: {
        transcript: 'I have been experiencing a sudden heaviness in my chest since this afternoon, and it tingles down my left arm when I exert myself.',
        confidence: 0.96,
        audioUrl: 'mock_audio_sample_cardio.wav'
      },
      derm: {
        transcript: 'I developed this circular reddish ring on my forearm after yard work. It has a raised scaly border and itches intermittently.',
        confidence: 0.94,
        audioUrl: 'mock_audio_sample_derm.wav'
      },
      neuro: {
        transcript: 'Severe throbbing migraine centered behind my left temple for three days. Bright lights and computer screens make it much worse.',
        confidence: 0.93,
        audioUrl: 'mock_audio_sample_neuro.wav'
      },
      general: {
        transcript: 'Running a low-grade fever with muscle aches and a persistent dry cough for the past four days.',
        confidence: 0.95,
        audioUrl: 'mock_audio_sample_general.wav'
      }
    };

    const result = samples[voiceSampleType] || samples.general;
    return res.json({
      ...result,
      provider: 'demo-preset',
      isSimulatedSample: true,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/**
 * Create a new patient query with multi-modal attachments & AI categorization pipeline
 * Supports both minimal { description, patientId } payload and full multi-modal payload
 */
router.post('/', authenticateToken, async (req, res) => {
  try {
    let { 
      title, 
      description, 
      category, 
      patientId, 
      isAnonymous = false,
      voiceData = null, 
      images = [] 
    } = req.body;
    patientId = req.user.role === 'ADMIN' && patientId ? patientId : req.user._id.toString();

    if (!description || !description.trim()) {
      return res.status(400).json({ message: 'Please describe what you are experiencing.' });
    }

    const rawPatientText = description.trim();
    const { translatedText: patientText, originalLanguage, wasTranslated } =
      await translateClinicalQuery(rawPatientText);

    // Verify patient if ID is provided
    let patient = null;
    if (patientId) {
      patient = await User.findById(patientId);
    }

    // Run AI Categorization & Safety-Routing pipeline (with optional LLM title/ambiguous refinement)
    const aiAnalysis = await analyzeQueryEnhanced({
      title: title || '',
      description: patientText,
      transcript: voiceData?.transcript || '',
      imageObservations: images.map(img => img.aiObservation || '')
    });

    // Auto-select category if not specified or General
    const finalCategory = (category && category !== 'General') ? category : aiAnalysis.predictedCategory;

    // Auto-generate title if missing or too short
    const finalTitle = (title && title.trim().length > 3)
      ? title.trim()
      : (aiAnalysis.suggestedTitle || generateClinicalTitle(patientText, finalCategory));

    const hp = patient?.healthProfile || {};
    const patientSafetyContext = {
      bloodGroup: hp.bloodGroup || '',
      allergies: Array.isArray(hp.allergies) ? hp.allergies : [],
      chronicConditions: Array.isArray(hp.chronicConditions) ? hp.chronicConditions : [],
      currentMedications: Array.isArray(hp.currentMedications) ? hp.currentMedications : [],
    };

    const storedImages = await Promise.all(
      (Array.isArray(images) ? images : []).map(async (img) => ({
        url: await persistMediaUrl(img?.url),
        label: img?.label || 'Patient Clinical Upload',
        aiObservation: img?.aiObservation || 'Image attached for physician visual triage',
      }))
    );

    const query = new Query({
      title: finalTitle,
      description: patientText,
      originalDescription: wasTranslated ? rawPatientText : '',
      originalLanguage,
      wasTranslated,
      category: finalCategory,
      patientId: patientId || patient?._id,
      isAnonymous,
      patientSafetyContext,
      media: {
        voice: voiceData ? {
          hasVoice: true,
          audioUrl: voiceData.audioUrl || 'simulated_patient_audio.wav',
          transcript: voiceData.transcript,
          transcriptConfidence: voiceData.confidence || 0.94,
          isEditedByPatient: voiceData.isEdited || false
        } : { hasVoice: false },
        images: storedImages
      },
      // Both legacy and modern AI contracts populated
      aiTriage: {
        isEmergency: aiAnalysis.isEmergency,
        confidenceScore: aiAnalysis.confidenceScore
      },
      aiCategorization: {
        ...aiAnalysis,
        predictedCategory: finalCategory
      },
      status: 'OPEN'
    });

    await query.save();

    // Log to Audit trail
    if (patientId) {
      await logAudit({
        actorId: patientId,
        actorRole: 'PATIENT',
        action: 'QUERY_PUBLISHED',
        targetType: 'QUERY',
        targetId: query._id,
        details: { title: finalTitle, category: finalCategory, isEmergency: aiAnalysis.isEmergency }
      });
    }

    // Notify verified doctors in this category
    const doctorsInSpecialty = await User.find({
      role: 'DOCTOR',
      status: 'VERIFIED',
      $or: [{ specialty: finalCategory }, { specialty: 'General' }]
    }).limit(10);

    for (const doc of doctorsInSpecialty) {
      await createNotification({
        recipientId: doc._id,
        title: `🩺 New ${finalCategory} Case Published`,
        message: `A patient published an inquiry: "${finalTitle}". Clinical AI categorized it as ${finalCategory}.`,
        type: 'QUERY_PUBLISHED',
        link: '/doctor'
      });
    }

    emitToRole('DOCTOR', 'query:created', { queryId: query._id, category: finalCategory });
    res.status(201).json(query);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get queries with category filter, search, and status
 * Compatible with community feed and doctor dashboard
 */
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { category, patientId, status, myOnly } = req.query;
    const filter = { moderationStatus: { $ne: 'HIDDEN' } };

    // Explicit patient filter or private view (never expose anonymous identity correlation to third parties)
    if (patientId) {
      filter.patientId = patientId;
      const isSelf = req.user && req.user._id.toString() === String(patientId);
      if (!isSelf && req.user?.role !== 'ADMIN') {
        filter.isAnonymous = { $ne: true };
      }
    } else if (myOnly === 'true' && req.user && req.user.role === 'PATIENT') {
      filter.patientId = req.user._id;
    }

    if (category && category !== 'All') {
      filter.category = category;
    }
    if (status) {
      filter.status = status;
    }

    const queries = await Query.find(filter)
      .populate('patientId', 'name')
      .populate('followUps.patientId', 'name')
      .populate('followUps.doctorId', 'name specialty plusRank rankNumber')
      .sort({ createdAt: -1 });

    // Handle anonymity: if isAnonymous is true, hide patient name for other users
    const sanitizedQueries = queries.map(q => {
      const obj = q.toObject();
      // Ensure aiTriage is always present for legacy frontend consumers
      if (!obj.aiTriage) {
        obj.aiTriage = {
          isEmergency: obj.aiCategorization?.isEmergency || false,
          confidenceScore: obj.aiCategorization?.confidenceScore || 0.85
        };
      }
      if (obj.isAnonymous && obj.patientId) {
        const isSelf = req.user && req.user._id.toString() === obj.patientId._id.toString();
        if (!isSelf) {
          obj.patientId = { _id: obj.patientId._id, name: 'Anonymous Patient' };
        }
      }
      return obj;
    });

    res.json(sanitizedQueries);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Get single query by ID
 */
router.get('/:id', optionalAuth, async (req, res) => {
  try {
    const query = await Query.findById(req.params.id)
      .populate('patientId', 'name')
      .populate('followUps.patientId', 'name')
      .populate('followUps.doctorId', 'name specialty plusRank rankNumber');
    if (!query) return res.status(404).json({ message: 'Query not found' });

    const obj = query.toObject();
    if (!obj.aiTriage) {
      obj.aiTriage = {
        isEmergency: obj.aiCategorization?.isEmergency || false,
        confidenceScore: obj.aiCategorization?.confidenceScore || 0.85
      };
    }
    if (obj.isAnonymous && obj.patientId) {
      const isSelf = req.user && req.user._id.toString() === obj.patientId._id.toString();
      if (!isSelf) {
        obj.patientId = { _id: obj.patientId._id, name: 'Anonymous Patient' };
      }
    }
    res.json(obj);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Patient asks a follow-up question (Doc 1: Sec 6, 8; Doc 3: Sec 3)
 */
router.post('/:id/follow-up', authenticateToken, async (req, res) => {
  try {
    const { question } = req.body;
    const patientId = req.user._id.toString();
    if (!question || !question.trim()) {
      return res.status(400).json({ message: 'Question cannot be empty' });
    }

    const query = await Query.findById(req.params.id);
    if (!query) return res.status(404).json({ message: 'Query not found' });

    if (req.user.role !== 'ADMIN' && query.patientId.toString() !== patientId) {
      return res.status(403).json({ message: 'Only the patient who created this consultation may ask a follow-up question.' });
    }

    query.followUps.push({
      patientId,
      question: question.trim(),
      createdAt: new Date()
    });

    await query.save();

    // Audit log
    await logAudit({
      actorId: patientId,
      actorRole: 'PATIENT',
      action: 'QUERY_FOLLOWUP_CREATED',
      targetType: 'QUERY',
      targetId: query._id,
      details: { question: question.substring(0, 100) }
    });

    // Notify doctors who responded to this query
    const responses = await Response.find({ queryId: query._id });
    const doctorIds = [...new Set(responses.map(r => r.doctorId.toString()))];

    for (const docId of doctorIds) {
      await createNotification({
        recipientId: docId,
        title: '❓ Patient Asked a Follow-Up Question',
        message: `A patient requested clinical clarification on "${query.title}": "${question.substring(0, 80)}..."`,
        type: 'QUERY_PUBLISHED',
        link: '/doctor'
      });
    }

    const populated = await Query.findById(query._id)
      .populate('patientId', 'name')
      .populate('followUps.patientId', 'name')
      .populate('followUps.doctorId', 'name specialty plusRank rankNumber');

    emitBroadcast('query:updated', { queryId: query._id });
    res.status(201).json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Verified Doctor replies to patient follow-up question (Doc 1: Sec 8, Doc 3: Sec 3)
 */
router.post('/:id/follow-up/:followUpId/reply', authenticateToken, requireVerifiedDoctor, async (req, res) => {
  try {
    const { reply } = req.body;
    const doctorId = req.user.role === 'ADMIN' && req.body.doctorId ? req.body.doctorId : req.user._id.toString();
    if (!reply || !reply.trim()) {
      return res.status(400).json({ message: 'Reply cannot be empty' });
    }

    const doctor = await User.findById(doctorId);
    if (!doctor || doctor.role !== 'DOCTOR' || doctor.status !== 'VERIFIED') {
      return res.status(403).json({ message: 'Only verified physicians can reply to patient follow-ups.' });
    }

    const query = await Query.findById(req.params.id);
    if (!query) return res.status(404).json({ message: 'Query not found' });

    const followUp = query.followUps.id(req.params.followUpId);
    if (!followUp) return res.status(404).json({ message: 'Follow-up question not found' });

    followUp.doctorId = doctorId;
    followUp.reply = reply.trim();
    followUp.repliedAt = new Date();

    await query.save();

    // Record in Contribution Ledger for the doctor
    await recordContribution({
      doctorId,
      contributionType: 'FOLLOW_UP_REPLY',
      referenceId: query._id,
      aiEvaluation: null,
      feedback: null
    });

    // Audit log
    await logAudit({
      actorId: doctorId,
      actorRole: 'DOCTOR',
      action: 'QUERY_FOLLOWUP_REPLIED',
      targetType: 'QUERY',
      targetId: query._id,
      details: { followUpId: followUp._id, replySummary: reply.substring(0, 100) }
    });

    // Notify patient
    if (query.patientId) {
      await createNotification({
        recipientId: query.patientId,
        title: '🩺 Physician Replied to Your Follow-Up',
        message: `Dr. ${doctor.name} (${doctor.plusRank}) provided clarification to your question on "${query.title}".`,
        type: 'RESPONSE_RECEIVED',
        link: '/patient'
      });
    }

    const populated = await Query.findById(query._id)
      .populate('patientId', 'name')
      .populate('followUps.patientId', 'name')
      .populate('followUps.doctorId', 'name specialty plusRank rankNumber');

    emitBroadcast('query:updated', { queryId: query._id });
    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Close or Resolve query
 */
router.put('/:id/status', authenticateToken, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['OPEN', 'ANSWERED', 'RESOLVED', 'CLOSED'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const existingQuery = await Query.findById(req.params.id);
    if (!existingQuery) return res.status(404).json({ message: 'Query not found' });

    const isOwner = existingQuery.patientId?.toString() === req.user._id.toString();
    const isVerifiedDoctor = req.user.role === 'DOCTOR' && req.user.status === 'VERIFIED';
    if (status === 'CLOSED' && !isOwner && req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Only the patient who posted this inquiry or an admin may close it.' });
    }
    if (!isOwner && !isVerifiedDoctor && req.user.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Unauthorized status update on inquiry.' });
    }

    existingQuery.status = status;
    await existingQuery.save();
    res.json(existingQuery);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
