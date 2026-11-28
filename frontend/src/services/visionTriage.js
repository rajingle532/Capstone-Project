/**
 * =============================================================================
 * ByteMed Vision Triage Service Layer
 * =============================================================================
 * 
 * Provides an abstracted clinical vision triage interface:
 * - Mock provider simulating stepped clinical evaluation (3-4s latency)
 * - 4 calibrated mock scenarios: low, moderate, high, unable_to_assess
 * - Pluggable architecture ready to connect to real POST /api/ai/vision-triage
 * - Full AbortController support for instant request cancellation
 * =============================================================================
 */

const MOCK_SCENARIOS = {
  low: {
    severity: 'low',
    imageQuality: 'good',
    observation: 'Localized superficial pinkish papules with mild scaling and minimal flaking. No irregular borders, ulceration, or purulent exudate observed.',
    possibleConditions: [
      { name: 'Mild Contact Dermatitis', confidence: 'high' },
      { name: 'Dry Skin Eczema (Asteatotic)', confidence: 'medium' },
      { name: 'Mild Heat Rash (Miliaria)', confidence: 'low' }
    ],
    homeCare: [
      'Apply a fragrance-free hypoallergenic emollient cream 2–3 times daily.',
      'Wash gently with lukewarm water and avoid harsh scented soaps.',
      'Wear loose, breathable cotton clothing over the area to prevent friction.'
    ],
    redFlags: [
      'Rapid spread of redness or itching beyond the localized area.',
      'Appearance of fluid-filled blisters, yellow crusting, or pus.',
      'Onset of fever or tender swollen lymph nodes.'
    ],
    followUpDays: 5,
    disclaimer: 'AI photo check gives general guidance only. It does not replace a doctor\'s examination or diagnosis.'
  },

  moderate: {
    severity: 'moderate',
    imageQuality: 'good',
    observation: 'Annular erythematous plaque with a raised, distinct scaly outer margin and central clearing. Morphological presentation is consistent with a fungal skin infection.',
    possibleConditions: [
      { name: 'Tinea Corporis (Ringworm)', confidence: 'high' },
      { name: 'Nummular Eczema', confidence: 'medium' },
      { name: 'Pityriasis Rosea Herald Patch', confidence: 'low' }
    ],
    homeCare: [
      'Keep the affected skin thoroughly clean, dry, and exposed to fresh air.',
      'Do not apply topical steroid creams without prescription, as steroids can accelerate fungal growth.',
      'Do not share bath towels, clothing, or bed linens with family members.'
    ],
    redFlags: [
      'Significant increase in pain, burning sensation, or swelling.',
      'Lesion spreading towards the scalp, face, or groin area.',
      'Crusting, oozing pus, or skin peeling.'
    ],
    followUpDays: 3,
    disclaimer: 'AI photo check gives general guidance only. It does not replace a doctor\'s examination or diagnosis.'
  },

  high: {
    severity: 'high',
    imageQuality: 'good',
    observation: 'Expanding area of diffuse, intense erythema with noticeable edema, marked warmth, and indistinct margins. Clinical signs are concerning for acute bacterial soft-tissue involvement.',
    possibleConditions: [
      { name: 'Acute Cellulitis (Bacterial)', confidence: 'high' },
      { name: 'Erysipelas', confidence: 'medium' },
      { name: 'Severe Contact Stasis Dermatitis', confidence: 'low' }
    ],
    homeCare: [
      'Elevate the affected limb or area above heart level to reduce swelling.',
      'Do not massage, scratch, or compress the inflamed skin.',
      'Use a skin-safe pen to trace the red border so doctors can evaluate whether it is expanding.'
    ],
    redFlags: [
      'Red streaks extending upwards toward the heart or groin.',
      'Body temperature over 38°C (100.4°F), chills, nausea, or dizziness.',
      'Rapidly worsening throbbing pain or dark purple/black skin discoloration.'
    ],
    followUpDays: 1,
    disclaimer: 'AI photo check gives general guidance only. It does not replace a doctor\'s examination or diagnosis.'
  },

  unable_to_assess: {
    severity: 'unable_to_assess',
    imageQuality: 'poor',
    observation: 'The photo is out of focus, motion-blurred, or taken under insufficient lighting. Key dermatological features such as border sharpness, surface texture, and erythema depth cannot be clinically analyzed.',
    possibleConditions: [],
    homeCare: [
      'Move to a well-lit area with bright natural daylight or direct white lamp lighting.',
      'Hold the smartphone steady 15–20 cm away and tap the screen on the lesion to lock focus.',
      'Place a small coin or clean ruler nearby for scale and remove any flash glares.'
    ],
    redFlags: [
      'If you have severe pain, fever, or spreading redness, do not wait for another photo — seek medical evaluation in person immediately.'
    ],
    followUpDays: 2,
    disclaimer: 'AI photo check gives general guidance only. It does not replace a doctor\'s examination or diagnosis.'
  }
};

/**
 * Mock Provider implementation with stepped cancellation support
 */
class MockVisionProvider {
  async analyze({ file, category, notes, signal, mockResultType }) {
    // Check if aborted prior to start
    if (signal?.aborted) {
      throw new DOMException('Analysis canceled by patient', 'AbortError');
    }

    // Simulate 3.2s network and neural evaluation latency
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(resolve, 3200);
      if (signal) {
        signal.addEventListener('abort', () => {
          clearTimeout(timeout);
          reject(new DOMException('Analysis canceled by patient', 'AbortError'));
        });
      }
    });

    // Select scenario: explicit dev override or random distribution
    if (mockResultType && MOCK_SCENARIOS[mockResultType]) {
      return JSON.parse(JSON.stringify(MOCK_SCENARIOS[mockResultType]));
    }

    // Weighted random selection: 45% moderate, 35% low, 12% high, 8% unable_to_assess
    const rand = Math.random();
    if (rand < 0.45) return JSON.parse(JSON.stringify(MOCK_SCENARIOS.moderate));
    if (rand < 0.80) return JSON.parse(JSON.stringify(MOCK_SCENARIOS.low));
    if (rand < 0.92) return JSON.parse(JSON.stringify(MOCK_SCENARIOS.high));
    return JSON.parse(JSON.stringify(MOCK_SCENARIOS.unable_to_assess));
  }

  async sendToDoctor({ caseData, anonymous = true }) {
    // Simulate private asynchronous case dispatch
    await new Promise(resolve => setTimeout(resolve, 1200));
    return {
      success: true,
      caseId: `PVT-${Math.floor(100000 + Math.random() * 900000)}`,
      status: 'QUEUED_PRIVATE_REVIEW',
      message: 'Case forwarded privately to on-duty physicians. Not visible on the community board.'
    };
  }
}

// Active provider instance (can be swapped with RealApiVisionProvider)
const activeProvider = new MockVisionProvider();

/**
 * Public Service API
 */
export async function analyzePhoto({ file, category = 'Skin', notes = '', signal, mockResultType = null }) {
  if (!file) throw new Error('A photo file is required for AI evaluation.');
  return await activeProvider.analyze({ file, category, notes, signal, mockResultType });
}

export async function sendToDoctor({ caseData, anonymous = true }) {
  return await activeProvider.sendToDoctor({ caseData, anonymous });
}

export { MOCK_SCENARIOS };
