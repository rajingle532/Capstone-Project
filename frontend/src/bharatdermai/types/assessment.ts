export type Language = 'en' | 'hi';

export type BodyLocation =
  | 'Face'
  | 'Neck'
  | 'Arms'
  | 'Hands'
  | 'Legs'
  | 'Feet'
  | 'Chest'
  | 'Back'
  | 'Scalp'
  | 'Other';

export type SymptomAnswer = 'yes' | 'no' | 'unsure' | '';

export interface PatientInformation {
  ageGroup: string;
  sex?: string;
  location: BodyLocation | '';
  duration: string;
  isSpreading: SymptomAnswer;
  hasItching: SymptomAnswer;
  hasPain: SymptomAnswer;
  hasSwelling: SymptomAnswer;
  hasRedness: SymptomAnswer;
  hasBurning: SymptomAnswer;
  emergencyFlags: string[];
}

export interface PossibleCondition {
  id: string;
  name: string;
  nameHi: string;
  shortExplanation: string;
  shortExplanationHi: string;
  confidenceLabel?: 'High Signal' | 'Moderate Signal' | 'Low Signal';
  confidenceScoreText?: string; // Never arbitrary medical probabilities
  commonCharacteristics: string[];
  isDemo?: boolean;
}

export interface SkinAbnormality {
  id: string;
  name: 'Redness' | 'Swelling' | 'Scaling' | 'Skin discolouration' | 'Blisters' | 'Lesions';
  nameHi: string;
  explanation: string;
  status: 'Detected' | 'Possible' | 'Not Observed';
}

export type AssessmentStatus = 'Completed' | 'Inconclusive' | 'Processing';

export interface AssessmentResult {
  id: string;
  createdAt: string;
  imageUrl: string;
  saliencyMapUrl?: string;
  imageName: string;
  patientInfo: PatientInformation;
  status: AssessmentStatus;
  isDemoData: boolean;
  analysisSource?: 'REAL_ML' | 'DEMO_FALLBACK';
  modelName?: string;
  topConcepts?: Array<{ name: string; probability: number }>;
  isEmergencyOverride: boolean;
  emergencyReasons: string[];
  imageQuality: 'Good' | 'Fair' | 'Unclear';
  reliabilityStatus: string;
  uncertaintyWarning?: string;
  possibleConditions: PossibleCondition[];
  abnormalities: SkinAbnormality[];
  recommendedNextSteps: string[];
  disclaimer: string;
}

export interface SkinKnowledgeCategory {
  slug: string;
  title: string;
  titleHi: string;
  summary: string;
  summaryHi: string;
  iconName: string;
  description: string;
  commonVisualSigns: string[];
  whenToConsultDoctor: string[];
  indianSkinNote: string;
}
