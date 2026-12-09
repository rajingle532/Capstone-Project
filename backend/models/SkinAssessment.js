const mongoose = require('mongoose');

const SkinAssessmentSchema = new mongoose.Schema(
  {
    assessmentId: { type: String, required: true, index: true },
    patientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    imageUrl: { type: String, default: '' },
    saliencyMapUrl: { type: String, default: '' },
    imageName: { type: String, default: 'skin-upload.jpg' },
    patientInfo: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['Completed', 'Inconclusive', 'Processing'], default: 'Completed' },
    isDemoData: { type: Boolean, default: true },
    analysisSource: { type: String, default: 'DEMO_FALLBACK' },
    modelName: { type: String, default: '' },
    topConcepts: [{ type: mongoose.Schema.Types.Mixed }],
    isEmergencyOverride: { type: Boolean, default: false },
    emergencyReasons: [{ type: String }],
    imageQuality: { type: String, default: 'Good' },
    reliabilityStatus: { type: String, default: 'Preliminary Demo Pattern Match' },
    uncertaintyWarning: { type: String },
    possibleConditions: [{ type: mongoose.Schema.Types.Mixed }],
    abnormalities: [{ type: mongoose.Schema.Types.Mixed }],
    recommendedNextSteps: [{ type: String }],
    disclaimer: { type: String, default: '' }
  },
  { timestamps: true }
);

SkinAssessmentSchema.index({ patientId: 1, assessmentId: 1 }, { unique: true });

module.exports = mongoose.model('SkinAssessment', SkinAssessmentSchema);
