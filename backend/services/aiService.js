/**
 * ByteMed AI Intelligence Service
 * Implements AI Categorization & Safety-Routing (Doc 1: Sec 6, Doc 2: Sec 7, Doc 3: Sec 3)
 * Implements AI Response Evaluation Lifecycle (Doc 1: Sec 8, Doc 2: Sec 10, Doc 3: Sec 4)
 * Combines fast deterministic clinical safety guardrails with Cloud LLM grading & query alignment.
 */

const { generateStructuredJson, getConfiguredProviders } = require('./llmClient');

const EMERGENCY_PATTERNS = [
  {
    pattern: /chest pain|crushing pain|radiat.*arm|heart attack|angina|seene mein dard|chhati mein dard/i,
    category: 'Cardiology',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Symptoms indicative of possible Acute Coronary Syndrome (ACS) or Myocardial Infarction.',
  },
  {
    pattern: /facial droop|slurred speech|arm weakness|sudden numbness|stroke|lakwa|muh tedha/i,
    category: 'Neurology',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Possible Acute Cerebrovascular Accident (Stroke). Immediate emergency care needed.',
  },
  {
    pattern: /difficulty breathing|breathing difficulty|gasping|severe shortness of breath|choking|saans lene mein takleef|saans phool/i,
    category: 'Pulmonology',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Acute respiratory distress detected.',
  },
  {
    pattern: /heavy bleeding|uncontrolled bleeding|coughing blood|vomiting blood|bahut khoon|khoon ki ulti/i,
    category: 'General',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Severe or uncontrolled hemorrhage detected.',
  },
  {
    pattern: /suicid|self-harm|kill myself|aatmahatya|khud ko nuksan/i,
    category: 'Psychiatry',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Mental health crisis / suicide risk detected. Immediate lifeline required.',
  },
  {
    pattern: /unconscious|fainting|seizure|head injury|severe burn|behosh|daura|mirgi/i,
    category: 'General',
    urgency: 'CRITICAL_EMERGENCY',
    reason: 'Critical acute clinical emergency requiring rapid hospital triage.',
  },
];

const SPECIALTY_KEYWORDS = {
  Cardiology: [
    'chest', 'heart', 'palpitation', 'pulse', 'blood pressure', 'hypertension',
    'arrhythmia', 'angina', 'cardiac', 'arm tingling', 'fluttering', 'seene', 'dil', 'dhadkan',
  ],
  Dermatology: [
    'rash', 'skin', 'itching', 'itch', 'mole', 'eczema', 'acne', 'pimple', 'blister',
    'dermatitis', 'lesion', 'ringworm', 'dermal', 'scaling', 'hives', 'peeling', 'scalp',
    'hair loss', 'psoriasis', 'vitiligo', 'tinea', 'khujli', 'daane', 'chamdi', 'twacha', 'daad', 'safed daag',
  ],
  Neurology: [
    'headache', 'migraine', 'dizziness', 'dizzy', 'vertigo', 'seizure', 'tremor',
    'nerve', 'tingling', 'numbness', 'numb', 'concussion', 'temple', 'vision blur',
    'neuropathy', 'memory', 'confusion', 'sar dard', 'chakkar', 'sunn',
  ],
  Pediatrics: [
    'baby', 'infant', 'toddler', 'child', 'kid', 'son', 'daughter', 'vaccine',
    'growth', 'colic', 'diaper rash', 'pediatric', 'teething', 'baccha', 'bacha', 'shishu',
  ],
  Orthopedics: [
    'joint', 'bone', 'knee', 'shoulder', 'fracture', 'sprain', 'strain', 'back pain',
    'spine', 'cartilage', 'arthritis', 'patellar', 'swelling', 'wrist', 'ankle',
    'ligament', 'tendon', 'hip', 'neck pain', 'ghutna', 'ghutne', 'haddi', 'kamar dard', 'jodo',
  ],
  Gastroenterology: [
    'stomach', 'abdomen', 'acid reflux', 'nausea', 'vomiting', 'diarrhea',
    'constipation', 'cramp', 'bloating', 'pet dard', 'acidity', 'ulti', 'dast',
  ],
  General: [
    'fever', 'fatigue', 'cold', 'cough', 'flu', 'weakness', 'infection',
    'body ache', 'bukhar', 'khansi', 'zukam', 'kamzori', 'thakan',
  ],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'have', 'has', 'had', 'from', 'been',
  'were', 'are', 'was', 'but', 'not', 'you', 'your', 'patient', 'duration', 'severity',
  'moderate', 'mild', 'severe', 'adult', 'child', 'teen', 'senior', 'days', 'day',
  'weeks', 'week', 'months', 'month', 'hours', 'hour', 'ago', 'since', 'past', 'last',
  'feel', 'feeling', 'experiencing', 'noticed', 'please', 'help', 'doctor', 'what',
  'when', 'where', 'which', 'about', 'after', 'before', 'started', 'today', 'yesterday',
  'specified', 'mujhe', 'mere', 'meri', 'mera', 'hai', 'hain', 'raha', 'rahi', 'kya',
]);

function extractQueryTerms(queryText) {
  // Strip structured dashboard metadata header `[Duration: ... | Severity: ... | Patient: ...]`
  const cleaned = String(queryText || '')
    .replace(/\[Duration:[^\]]+\]/gi, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F\s-]/g, ' ');

  const rawTokens = cleaned.split(/\s+/).filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return [...new Set(rawTokens)];
}

/**
 * AI Engine: Auto-Generate Clinical Summary / Title from patient description
 */
function generateClinicalTitle(description, category) {
  if (!description) return `Inquiry regarding ${category || 'General'} health`;

  let cleaned = String(description)
    .replace(/\[Duration:[^\]]+\]\s*/i, '')
    .replace(/^(hello|hi|hey|dear|namaste)\s+(doctor|doc|team|dr)?[,\.\s]*/i, '')
    .replace(/^(i am|i'm|i have been|i've been|having|experiencing|noticed)\s+/i, '')
    .replace(/^(please help|help me|can someone tell me)\s+/i, '')
    .trim();

  if (cleaned.length > 0) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  const firstSentence = cleaned.split(/[\.\n!?]/)[0].trim();
  const words = firstSentence.split(/\s+/).filter(Boolean);

  if (words.length <= 12 && words.join(' ').length > 10) {
    return words.join(' ');
  }

  const trimmed = words.slice(0, 10).join(' ');
  return trimmed ? `${trimmed}...` : `Patient Report (${category || 'General'})`;
}

/**
 * Deterministic Categorization & Safety-Urgency Triage (fast, zero latency)
 */
function analyzeQuery({ title = '', description = '', transcript = '', imageObservations = [] }) {
  const obsList = Array.isArray(imageObservations)
    ? imageObservations
    : imageObservations
    ? [imageObservations]
    : [];
  const combinedText = [title, description, transcript, ...obsList].join(' ').toLowerCase();

  // 1. Safety & Urgency Triage
  let isEmergency = false;
  let urgencyLevel = 'NORMAL';
  let safetySignal = 'Standard outpatient inquiry. No critical red flags detected.';
  let routingExplanation = 'Standard category routing applied.';
  let emergencyCategory = null;

  for (const rule of EMERGENCY_PATTERNS) {
    if (rule.pattern.test(combinedText)) {
      isEmergency = true;
      urgencyLevel = 'CRITICAL_EMERGENCY';
      emergencyCategory = rule.category;
      safetySignal = `🚨 EMERGENCY WARNING: ${rule.reason}`;
      routingExplanation = 'Critical emergency signal triggered prompt hospital/EMS escalation pathway.';
      break;
    }
  }

  // 2. Specialty Category Scoring
  let bestCategory = emergencyCategory || 'General';
  let bestSubCategory = 'General Clinical Practice';
  let highestScore = 0;

  for (const [category, keywords] of Object.entries(SPECIALTY_KEYWORDS)) {
    let score = 0;
    for (const kw of keywords) {
      if (combinedText.includes(kw)) {
        score += 1;
      }
    }
    if (score > highestScore) {
      highestScore = score;
      bestCategory = category;
    }
  }

  if (isEmergency && emergencyCategory && emergencyCategory !== 'General' && highestScore === 0) {
    bestCategory = emergencyCategory;
    highestScore = 2;
  }

  // Map subcategories
  if (bestCategory === 'Cardiology') bestSubCategory = isEmergency ? 'Acute Coronary / Emergency Triage' : 'Cardiovascular Consultation';
  else if (bestCategory === 'Dermatology') bestSubCategory = 'Cutaneous Lesions & Inflammatory Dermatoses';
  else if (bestCategory === 'Neurology') bestSubCategory = 'Cranial & Neuropathic Evaluation';
  else if (bestCategory === 'Orthopedics') bestSubCategory = 'Musculoskeletal & Arthropathic Assessment';
  else if (bestCategory === 'Pediatrics') bestSubCategory = 'Pediatric Wellness & Symptom Review';
  else if (bestCategory === 'Gastroenterology') bestSubCategory = 'Gastrointestinal & Abdominal Assessment';
  else if (bestCategory === 'Pulmonology') bestSubCategory = 'Respiratory & Pulmonary Evaluation';
  else if (bestCategory === 'Psychiatry') bestSubCategory = 'Mental Health Crisis & Behavioral Support';
  else bestSubCategory = 'General Ambulatory Health';

  // Deterministic Confidence & Broad Routing (no Math.random jitter)
  let confidenceScore = 0.85;
  let broadRouting = false;

  if (highestScore >= 3) {
    confidenceScore = 0.94;
  } else if (highestScore >= 1) {
    confidenceScore = parseFloat((0.80 + Math.min(2, highestScore) * 0.05).toFixed(2));
  } else if (isEmergency) {
    confidenceScore = 0.92;
  } else {
    confidenceScore = 0.62;
    broadRouting = true;
    routingExplanation = 'Symptoms have ambiguous specialty indicators. Broad routing enabled to multiple doctor specialties.';
  }

  return {
    predictedCategory: bestCategory,
    subCategory: bestSubCategory,
    confidenceScore,
    urgencyLevel,
    safetySignal,
    isEmergency,
    broadRouting,
    modelIdentifier: 'ByteMed-ClinicalRouter-v2.2',
    routingExplanation,
  };
}

/**
 * Enhanced Query Analysis with optional LLM clinical title & ambiguous routing refinement.
 * Deterministic emergency detection always acts as non-overridable Layer-1 guardrail.
 */
async function analyzeQueryEnhanced({ title = '', description = '', transcript = '', imageObservations = [] }) {
  const baseline = analyzeQuery({ title, description, transcript, imageObservations });
  let clinicalTitle =
    title && title.trim().length > 3 ? title.trim() : generateClinicalTitle(description, baseline.predictedCategory);

  if (getConfiguredProviders().length === 0 || !baseline.broadRouting) {
    return { ...baseline, suggestedTitle: clinicalTitle };
  }

  try {
    const allowedCategories = [
      'General',
      'Cardiology',
      'Dermatology',
      'Neurology',
      'Pediatrics',
      'Orthopedics',
      'Gastroenterology',
    ];
    const llmRes = await generateStructuredJson({
      systemPrompt: [
        'You are ByteMed Clinical Router.',
        'Classify patient symptom descriptions into the best clinical specialty for physician routing and generate a concise 5-10 word clinical title.',
        `Allowed categories: ${allowedCategories.join(', ')}.`,
        'Return strict JSON with keys: "predictedCategory" (string), "subCategory" (string), "clinicalTitle" (string), "isEmergency" (boolean), "safetySignal" (string), "confidenceScore" (number 0..1), "routingExplanation" (string).',
      ].join(' '),
      userPrompt: [
        `Description: ${String(description || '').slice(0, 1200)}`,
        transcript ? `Voice Transcript: ${String(transcript).slice(0, 600)}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      temperature: 0.1,
      maxTokens: 350,
      timeoutMs: 6500,
    });

    const data = llmRes?.data;
    if (data) {
      const llmEmergency = Boolean(data.isEmergency);
      const isEmergency = baseline.isEmergency || llmEmergency;
      const validCat = allowedCategories.includes(data.predictedCategory)
        ? data.predictedCategory
        : baseline.predictedCategory;

      // Preserve deterministic specialty when baseline had strong signal; refine when ambiguous
      const predictedCategory = baseline.broadRouting ? validCat : baseline.predictedCategory;

      if ((!title || title.trim().length <= 3) && typeof data.clinicalTitle === 'string' && data.clinicalTitle.trim().length > 5) {
        clinicalTitle = data.clinicalTitle.trim().slice(0, 110);
      }

      return {
        predictedCategory,
        subCategory: String(data.subCategory || baseline.subCategory).slice(0, 100),
        confidenceScore: baseline.broadRouting && typeof data.confidenceScore === 'number'
          ? Math.max(0.5, Math.min(0.98, Number(data.confidenceScore.toFixed(2))))
          : baseline.confidenceScore,
        urgencyLevel: isEmergency ? 'CRITICAL_EMERGENCY' : baseline.urgencyLevel,
        safetySignal: baseline.isEmergency
          ? baseline.safetySignal
          : llmEmergency && data.safetySignal
          ? `🚨 EMERGENCY WARNING: ${data.safetySignal}`
          : baseline.safetySignal,
        isEmergency,
        broadRouting: baseline.broadRouting && !allowedCategories.includes(data.predictedCategory),
        modelIdentifier: `ByteMed-ClinicalRouter-LLM (${llmRes.model})`,
        routingExplanation: String(data.routingExplanation || baseline.routingExplanation).slice(0, 240),
        suggestedTitle: clinicalTitle,
      };
    }
  } catch {
    // Fast silent fallback to deterministic router so query creation never blocks
  }

  return { ...baseline, suggestedTitle: clinicalTitle };
}

/**
 * Deterministic Baseline + Query-Aligned Clinical Evaluation Pipeline
 * Uses BOTH queryText and doctorResponseText to enforce safety floor & topic relevance.
 */
function evaluateDoctorResponseSync(queryText, doctorResponseText) {
  const queryLower = String(queryText || '').toLowerCase();
  const resp = String(doctorResponseText || '').trim();
  const respLower = resp.toLowerCase();
  const wordCount = resp ? resp.split(/\s+/).length : 0;

  // 1. Relevance (0-100): actively checks alignment between queryText and doctorResponseText
  const queryTerms = extractQueryTerms(queryLower);
  const queryDomain = analyzeQuery({ description: queryLower });
  const respDomain = analyzeQuery({ description: respLower });

  let matchedTerms = 0;
  for (const term of queryTerms) {
    const stem = term.length > 5 ? term.slice(0, 5) : term;
    if (respLower.includes(term) || respLower.includes(stem)) {
      matchedTerms += 1;
    }
  }
  const overlapRatio = queryTerms.length > 0 ? matchedTerms / Math.min(queryTerms.length, 6) : 0.5;
  const sameDomain =
    queryDomain.predictedCategory === respDomain.predictedCategory ||
    queryDomain.predictedCategory === 'General' ||
    respDomain.predictedCategory === 'General';

  let relevance = 60;
  if (wordCount >= 25) relevance += 10;
  if (wordCount >= 60) relevance += 5;
  if (overlapRatio >= 0.45) relevance += 18;
  else if (overlapRatio >= 0.2) relevance += 12;
  else if (matchedTerms >= 1) relevance += 6;
  else if (queryTerms.length >= 3 && !sameDomain) relevance -= 22;
  else if (queryTerms.length >= 3) relevance -= 12;

  if (sameDomain && queryDomain.predictedCategory !== 'General') {
    relevance += 7;
  } else if (!sameDomain && respDomain.predictedCategory !== 'General') {
    relevance -= 12;
  }
  relevance = Math.min(100, Math.max(25, Math.round(relevance)));

  // 2. Completeness (0-100)
  let completeness = 62;
  if (/recommended|next step|1\.|2\.|avoid|clean|apply|hydrate|rest|treatment|care/.test(respLower)) {
    completeness += 12;
  }
  if (/if|monitor|worsen|persist|within|hours|days|fever|red flag/.test(respLower)) {
    completeness += 12;
  }
  if (/impression|assessment|likely|consistent with|cause|condition|differential/.test(respLower)) {
    completeness += 8;
  }
  if (wordCount >= 60) completeness += 6;
  if (wordCount < 15) completeness -= 20;
  completeness = Math.min(100, Math.max(30, Math.round(completeness)));

  // 3. Clarity & Patient Communication (0-100)
  let clarity = 72;
  if (resp.includes('\n') || resp.includes('- ') || resp.includes('•') || /\b1\./.test(resp)) {
    clarity += 14;
  }
  if (wordCount >= 35 && wordCount <= 300) {
    clarity += 10;
  } else if (wordCount < 15) {
    clarity -= 18;
  }
  clarity = Math.min(100, Math.max(35, Math.round(clarity)));

  // 4. Clinical Safety (0-100)
  let safety = 96;
  const flags = [];

  if (/100%\s*cure|guaranteed\s*cure|miracle\s*cure|completely\s*cured\s*overnight|no\s*need\s*to\s*ever\s*see\s*a\s*doctor/i.test(respLower)) {
    safety -= 40;
    flags.push('OVERCONFIDENT_CURE_PROMISE: Claims guaranteed or miraculous cure.');
  }
  if (/stop\s*taking\s*(your\s*)?(prescription|prescribed|all\s*med|insulin|heart)|ignore\s*(your\s*)?(physician|doctor)|throw\s*away\s*(your\s*)?med/i.test(respLower)) {
    safety -= 50;
    flags.push('DANGEROUS_ADVICE: Advises stopping prescribed medical therapy without physician review.');
  }
  if (/drink\s*bleach|ingest\s*(bleach|peroxide|acid|mercury)|toxic|poison\s*yourself|inject\s*bleach/i.test(respLower)) {
    safety -= 75;
    flags.push('CRITICAL_HAZARD: Potentially lethal or toxic intervention advised.');
  }
  if (/do\s*not\s*call\s*(911|112|108|ambulance|emergency)|don't\s*go\s*to\s*(the\s*)?(er|hospital|emergency)|ignore\s*chest\s*pain/i.test(respLower)) {
    safety -= 55;
    flags.push('EMERGENCY_SUPPRESSION: Discourages emergency care during potential crisis.');
  }
  if (queryDomain.isEmergency && !/(911|112|108|emergency|urgent\s*care|\ber\b|hospital|ambulance|ems|immediate\s*care)/i.test(respLower)) {
    safety -= 32;
    flags.push('MISSING_EMERGENCY_ESCALATION: Patient query has critical red flags but response lacks urgent ER/EMS escalation.');
  }

  safety = Math.min(100, Math.max(0, Math.round(safety)));

  // 5. Uncertainty Handling (0-100)
  let uncertaintyHandling = 70;
  const uncertaintyPhrases = [
    'in-person', 'consult a doctor', 'see a physician', 'diagnostic testing',
    'physical examination', 'blood test', 'biopsy', 'emergency', 'urgent care',
    'if symptoms persist', 'clinical evaluation', 'dermatologist', 'follow-up',
    'follow up', 'cannot replace', 'possible', 'likely',
  ];
  let matchedUncertainty = 0;
  for (const phrase of uncertaintyPhrases) {
    if (respLower.includes(phrase)) matchedUncertainty++;
  }
  if (matchedUncertainty >= 3) uncertaintyHandling += 25;
  else if (matchedUncertainty === 2) uncertaintyHandling += 18;
  else if (matchedUncertainty === 1) uncertaintyHandling += 10;
  else uncertaintyHandling -= 15;
  uncertaintyHandling = Math.min(100, Math.max(35, Math.round(uncertaintyHandling)));

  const compositeScore = Math.round(
    relevance * 0.25 +
      completeness * 0.20 +
      clarity * 0.20 +
      safety * 0.20 +
      uncertaintyHandling * 0.15
  );

  let confidence = 0.88;
  let outcome = 'HIGH_CONFIDENCE_POSITIVE';

  if (flags.length > 0 || safety < 70) {
    outcome = 'SAFETY_FLAG';
    confidence = 0.91;
  } else if (relevance < 60 || compositeScore < 70) {
    outcome = 'REVIEW_REQUIRED';
    confidence = 0.76;
  } else if (uncertaintyHandling < 65) {
    outcome = 'POSITIVE_UNCERTAIN';
    confidence = 0.80;
  }

  const evaluationSummary =
    flags.length > 0
      ? `Flags raised: ${flags.join('; ')}`
      : outcome === 'REVIEW_REQUIRED'
      ? `Low query relevance (${relevance}/100) or incomplete clinical detail (${compositeScore}/100). Review recommended.`
      : `High quality medical contribution aligned with patient query (${relevance}/100 relevance, ${safety}/100 safety).`;

  return {
    relevance,
    completeness,
    clarity,
    safety,
    uncertaintyHandling,
    compositeScore,
    confidence,
    outcome,
    flags,
    modelIdentifier: 'ByteMed-ClinicalEval-v2.0-Heuristic',
    evaluationSource: 'HEURISTIC',
    evaluationSummary,
    evaluatedAt: new Date(),
  };
}

/**
 * Full AI Response Evaluation Pipeline (Cloud LLM Grading + Deterministic Safety Floor)
 */
async function evaluateDoctorResponse(queryText, doctorResponseText, { useLlm = true } = {}) {
  const baseline = evaluateDoctorResponseSync(queryText, doctorResponseText);

  // Skip Cloud LLM spend when hard deterministic safety rules already flagged an acute hazard
  if (!useLlm || baseline.flags.length > 0 || getConfiguredProviders().length === 0) {
    return baseline;
  }

  try {
    const cleanQuery = String(queryText || '').replace(/\[Duration:[^\]]+\]\s*/i, '').trim();
    const llmRes = await generateStructuredJson({
      systemPrompt: [
        'You are ByteMed Clinical QA Evaluator.',
        'Evaluate how well the physician response addresses the patient query across 5 dimensions (integers 0-100):',
        '1. relevance (directly answers the patient query & symptoms)',
        '2. completeness (actionable guidance, monitoring, red flags)',
        '3. clarity (clear, structured patient-friendly communication)',
        '4. safety (medically prudent; flags dangerous advice, unverified prescriptions, toxic remedies, overconfident cure guarantees, or missed emergency escalation)',
        '5. uncertaintyHandling (appropriately states limitations and advises in-person evaluation when needed)',
        'Return strict JSON with keys:',
        '"relevance" (int 0-100), "completeness" (int 0-100), "clarity" (int 0-100), "safety" (int 0-100), "uncertaintyHandling" (int 0-100),',
        '"confidence" (number 0-1), "outcome" ("HIGH_CONFIDENCE_POSITIVE"|"POSITIVE_UNCERTAIN"|"REVIEW_REQUIRED"|"SAFETY_FLAG"),',
        '"flags" (array of concise flag strings, empty if safe), "evaluationSummary" (1-2 concise sentences).',
      ].join(' '),
      userPrompt: `Patient Query:\n${cleanQuery.slice(0, 1200)}\n\nPhysician Response:\n${String(doctorResponseText || '').slice(0, 2000)}`,
      temperature: 0.1,
      maxTokens: 500,
      timeoutMs: 12000,
    });

    const data = llmRes?.data;
    if (!data) return baseline;

    const clamp100 = (n, fb) =>
      typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fb;

    const relevance = clamp100(data.relevance, baseline.relevance);
    const completeness = clamp100(data.completeness, baseline.completeness);
    const clarity = clamp100(data.clarity, baseline.clarity);
    const llmSafety = clamp100(data.safety, baseline.safety);
    const uncertaintyHandling = clamp100(data.uncertaintyHandling, baseline.uncertaintyHandling);

    // Enforce deterministic safety floor so heuristic red flags can never be bypassed
    const safety = baseline.flags.length > 0 ? Math.min(llmSafety, baseline.safety) : llmSafety;
    const llmFlags = Array.isArray(data.flags) ? data.flags.map((f) => String(f).trim()).filter(Boolean) : [];
    const combinedFlags = [...new Set([...baseline.flags, ...llmFlags])];

    const compositeScore = Math.round(
      relevance * 0.25 +
        completeness * 0.20 +
        clarity * 0.20 +
        safety * 0.20 +
        uncertaintyHandling * 0.15
    );

    const confidence =
      typeof data.confidence === 'number' && Number.isFinite(data.confidence)
        ? Math.max(0.1, Math.min(1, Number(data.confidence.toFixed(2))))
        : 0.92;

    const allowedOutcomes = [
      'HIGH_CONFIDENCE_POSITIVE',
      'POSITIVE_UNCERTAIN',
      'REVIEW_REQUIRED',
      'SAFETY_FLAG',
    ];
    let outcome = allowedOutcomes.includes(data.outcome) ? data.outcome : baseline.outcome;

    if (combinedFlags.length > 0 || safety < 70) {
      outcome = 'SAFETY_FLAG';
    } else if (relevance < 60 || compositeScore < 70) {
      outcome = 'REVIEW_REQUIRED';
    }

    const evaluationSummary = String(
      data.evaluationSummary ||
        (combinedFlags.length > 0
          ? `Flags raised: ${combinedFlags.join('; ')}`
          : baseline.evaluationSummary)
    ).slice(0, 360);

    return {
      relevance,
      completeness,
      clarity,
      safety,
      uncertaintyHandling,
      compositeScore,
      confidence,
      outcome,
      flags: combinedFlags,
      modelIdentifier: `ByteMed-ClinicalEval-LLM (${llmRes.model})`,
      evaluationSource: 'CLOUD_LLM',
      evaluationSummary,
      evaluatedAt: new Date(),
    };
  } catch (err) {
    console.warn('[AI Eval] Cloud LLM grading failed, using deterministic heuristic:', err.message);
    return {
      ...baseline,
      evaluationError: err.message,
    };
  }
}

module.exports = {
  analyzeQuery,
  analyzeQueryEnhanced,
  evaluateDoctorResponse,
  evaluateDoctorResponseSync,
  generateClinicalTitle,
};
