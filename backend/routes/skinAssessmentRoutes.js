const express = require('express');
const SkinAssessment = require('../models/SkinAssessment');
const { authenticateToken } = require('../middleware/auth');
const { persistMediaUrl } = require('../services/mediaStorage');

const router = express.Router();

/**
 * Save or update a patient's skin assessment report in MongoDB
 */
router.post('/', authenticateToken, async (req, res) => {
  try {
    const payload = req.body || {};
    const assessmentId = payload.id || payload.assessmentId;
    if (!assessmentId) {
      return res.status(400).json({ message: 'Assessment id is required' });
    }

    const [persistedImageUrl, persistedSaliencyUrl] = await Promise.all([
      persistMediaUrl(payload.imageUrl),
      persistMediaUrl(payload.saliencyMapUrl),
    ]);

    const doc = await SkinAssessment.findOneAndUpdate(
      { patientId: req.user._id, assessmentId },
      {
        $set: {
          assessmentId,
          patientId: req.user._id,
          imageUrl: persistedImageUrl,
          saliencyMapUrl: persistedSaliencyUrl,
          imageName: payload.imageName || 'skin-check.jpg',
          patientInfo: payload.patientInfo || {},
          status: payload.status || 'Completed',
          isDemoData: payload.isDemoData !== false,
          analysisSource: payload.analysisSource || 'DEMO_FALLBACK',
          modelName: payload.modelName || '',
          topConcepts: Array.isArray(payload.topConcepts) ? payload.topConcepts : [],
          isEmergencyOverride: Boolean(payload.isEmergencyOverride),
          emergencyReasons: Array.isArray(payload.emergencyReasons) ? payload.emergencyReasons : [],
          imageQuality: payload.imageQuality || 'Good',
          reliabilityStatus: payload.reliabilityStatus || 'Preliminary Demo Pattern Match',
          uncertaintyWarning: payload.uncertaintyWarning,
          possibleConditions: Array.isArray(payload.possibleConditions) ? payload.possibleConditions : [],
          abnormalities: Array.isArray(payload.abnormalities) ? payload.abnormalities : [],
          recommendedNextSteps: Array.isArray(payload.recommendedNextSteps) ? payload.recommendedNextSteps : [],
          disclaimer: payload.disclaimer || ''
        }
      },
      { upsert: true, returnDocument: 'after' }
    );

    res.status(201).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Fetch authenticated user's persisted skin assessment history
 */
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const items = await SkinAssessment.find({ patientId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(30);

    const mapped = items.map((item) => ({
      id: item.assessmentId,
      createdAt: item.createdAt.toISOString(),
      imageUrl: item.imageUrl,
      saliencyMapUrl: item.saliencyMapUrl || '',
      imageName: item.imageName,
      patientInfo: item.patientInfo,
      status: item.status,
      isDemoData: item.isDemoData,
      analysisSource: item.analysisSource,
      modelName: item.modelName,
      topConcepts: item.topConcepts || [],
      isEmergencyOverride: item.isEmergencyOverride,
      emergencyReasons: item.emergencyReasons,
      imageQuality: item.imageQuality,
      reliabilityStatus: item.reliabilityStatus,
      uncertaintyWarning: item.uncertaintyWarning,
      possibleConditions: item.possibleConditions,
      abnormalities: item.abnormalities,
      recommendedNextSteps: item.recommendedNextSteps,
      disclaimer: item.disclaimer
    }));

    res.json(mapped);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
