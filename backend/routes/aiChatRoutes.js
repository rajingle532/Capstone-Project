const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const Query = require('../models/Query');
const { authenticateToken, requireRole, requireVerifiedDoctor } = require('../middleware/auth');
const { analyzeQuery } = require('../services/aiService');
const { generateChatCompletion, generateStructuredJson, getLlmStatus } = require('../services/llmClient');

/**
 * Detect preferred response style: 'hi' (Devanagari Hindi), 'hinglish' (Roman Hindi), or 'en' (English).
 */
function detectConversationStyle(text = '', explicitLang = 'en') {
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  const lower = String(text || '').toLowerCase();
  const hinglishHits = lower.match(
    /\b(kya|hai|hain|ho|raha|rahi|rahe|dard|khujli|batao|bataiye|kaise|kab|bukhar|daane|karu|karna|krna|mujhe|muze|mera|meri|mere|nahi|nhi|halka|tez|din|hafte|mahine|chamdi|twacha|ilaj|dawa|dawai|khatarnak|thoda|bahut|jyada|zyada)\b/g
  );
  if (hinglishHits && hinglishHits.length >= 2) {
    return 'hinglish';
  }
  if (explicitLang === 'hi') {
    return 'hi';
  }
  return 'en';
}

/**
 * Helper to normalize top conditions from either frontend AssessmentResult (`possibleConditions`)
 * or raw assessment objects (`conditions`).
 */
function getNormalizedConditions(assessmentContext) {
  if (!assessmentContext || typeof assessmentContext !== 'object') return [];
  const raw = Array.isArray(assessmentContext.possibleConditions)
    ? assessmentContext.possibleConditions
    : Array.isArray(assessmentContext.conditions)
    ? assessmentContext.conditions
    : [];

  return raw.map((c) => ({
    name: c?.name || 'Skin Pattern',
    confidenceText:
      c?.confidenceScoreText ||
      (c?.confidencePercentage !== undefined ? `${c.confidencePercentage}%` : '') ||
      (c?.probability !== undefined ? `${c.probability}%` : '') ||
      c?.confidenceLabel ||
      '',
    confidenceLabel: c?.confidenceLabel || '',
    category: c?.category || 'Dermatology',
    shortExplanation: c?.shortExplanation || '',
  }));
}

/**
 * Extract structured clinical context across all user messages in the conversation.
 */
function extractClinicalSlots(userMessages = [], assessmentContext = null) {
  const combined = userMessages.map((m) => m.content).join('\n');
  const pInfo = assessmentContext?.patientInfo || null;

  const durationMatch = combined.match(
    /(\b\d+\s*(?:day|days|week|weeks|month|months|year|years|hour|hours|hr|hrs|din|dino|hafta|hafte|mahina|mahine|saal|ghante)\b|\bsince\s+(?:yesterday|last\s+\w+|morning|tonight)\b|\b(?:aaj|kal|parso)\s+se\b)/i
  );

  const severityMatch = combined.match(
    /(\b(?:mild|moderate|severe|unbearable|intense|slight|light|worsening|getting worse|halka|tez|bahut\s+zyada|zyada)\b|\b(?:[1-9]|10)\s*(?:\/|out\s+of)\s*10\b)/i
  );

  const symptoms = [];
  const symptomMatchers = [
    ['itching / pruritus', /\b(itch|itching|itchy|khujli)\b/i],
    ['pain / tenderness', /\b(pain|ache|aching|hurt|sore|dard)\b/i],
    ['burning sensation', /\b(burn|burning|sting|stinging|jalan)\b/i],
    ['fever / chills', /\b(fever|chills|temp|temperature|bukhar)\b/i],
    ['rash / lesions / spots', /\b(rash|lesion|patch|spot|bumps|daane|daag|chakte|papdi|scaling|scales|flaky)\b/i],
    ['depigmented / white patches', /\b(white\s+patch|vitiligo|depigment|safed\s+daag|safed)\b/i],
    ['swelling / redness', /\b(swell|swelling|swollen|red|redness|sujan|laal)\b/i],
    ['oozing / pus / bleeding', /\b(ooz|pus|discharge|bleed|bleeding|crust|mawad|khoon)\b/i],
    ['cough / sore throat / cold', /\b(cough|cold|sore\s+throat|khansi|zukam|gala)\b/i],
    ['stomach / GI discomfort', /\b(stomach|nausea|vomit|diarrhea|acidity|pet|ulti)\b/i],
    ['dizziness / headache', /\b(dizzy|dizziness|headache|migraine|chakkar|sar\s+dard)\b/i],
  ];

  for (const [label, regex] of symptomMatchers) {
    if (regex.test(combined)) {
      symptoms.push(label);
    }
  }

  if (pInfo) {
    if (pInfo.hasItching === 'yes' && !symptoms.includes('itching / pruritus')) symptoms.push('itching / pruritus');
    if (pInfo.hasPain === 'yes' && !symptoms.includes('pain / tenderness')) symptoms.push('pain / tenderness');
    if (pInfo.hasBurning === 'yes' && !symptoms.includes('burning sensation')) symptoms.push('burning sensation');
    if ((pInfo.hasRedness === 'yes' || pInfo.hasSwelling === 'yes') && !symptoms.includes('swelling / redness')) {
      symptoms.push('swelling / redness');
    }
    if (pInfo.isSpreading === 'yes') symptoms.push('spreading lesions');
  }

  const bodyLocations = [];
  const locationMatchers = [
    ['face / cheeks', /\b(face|cheek|forehead|chin|nose|chehra)\b/i],
    ['scalp / hairline', /\b(scalp|head|hairline|sar)\b/i],
    ['elbows / knees', /\b(elbow|elbows|knee|knees|kohni|ghutn)\b/i],
    ['hands / palms / fingers', /\b(hand|hands|palm|palms|finger|fingers|wrist|haath)\b/i],
    ['neck / trunk / back', /\b(neck|back|chest|trunk|abdomen|stomach|gardan|peeth)\b/i],
    ['legs / feet', /\b(leg|legs|foot|feet|ankle|toe|pair)\b/i],
  ];

  for (const [label, regex] of locationMatchers) {
    if (regex.test(combined)) {
      bodyLocations.push(label);
    }
  }
  if (pInfo?.location && !bodyLocations.some((l) => l.toLowerCase().includes(String(pInfo.location).toLowerCase()))) {
    bodyLocations.push(String(pInfo.location));
  }

  const medsOrTriggers = [];
  if (/\b(steroid|betnovate|panderm|clobetasol|cream|ointment|antibiotic|paracetamol|crocin|dolo|tablet|medicine|dawa|lotion|moisturizer)\b/i.test(combined)) {
    medsOrTriggers.push('patient mentioned prior cream/medication use');
  }
  if (/\b(allerg|new\s+soap|detergent|sunlight|heat|sweat|stress|food|dust|paseena|dhoop)\b/i.test(combined)) {
    medsOrTriggers.push('potential trigger/allergy exposure mentioned');
  }
  if (/\b(diabetes|sugar|bp|hypertension|thyroid|asthma|pregnant|pregnancy)\b/i.test(combined)) {
    medsOrTriggers.push('existing medical condition noted');
  }

  const conditions = getNormalizedConditions(assessmentContext);
  const topCondition = conditions[0] || null;
  const secondCondition = conditions[1] || null;
  const resolvedDuration = durationMatch ? durationMatch[0] : pInfo?.duration || null;

  return {
    duration: resolvedDuration,
    severity: severityMatch ? severityMatch[0] : null,
    symptoms,
    bodyLocations,
    medsOrTriggers,
    topCondition,
    secondCondition,
    hasRichHistory: userMessages.length >= 2 || (Boolean(resolvedDuration) && (symptoms.length > 0 || Boolean(topCondition))),
  };
}

/**
 * Build structured summary ready to prefill PatientDashboard's "Ask a ByteMed Doctor" form.
 */
function buildDoctorInquiryDraft(userMessages = [], slots, triageResult, assessmentContext = null) {
  const cleanedUserTurns = userMessages
    .map((m) => String(m.content || '').trim())
    .filter(Boolean);

  if (cleanedUserTurns.length === 0 && !slots.topCondition) {
    return null;
  }

  const parts = [];
  if (slots.topCondition) {
    const suffix = slots.topCondition.confidenceText ? ` (${slots.topCondition.confidenceText})` : '';
    parts.push(`Skin Check AI Pattern: ${slots.topCondition.name}${suffix}`);
    if (slots.secondCondition?.name) {
      parts.push(`Secondary Possibility: ${slots.secondCondition.name}`);
    }
  }

  if (slots.symptoms.length > 0) {
    parts.push(`Reported Symptoms: ${slots.symptoms.join(', ')}`);
  }
  if (slots.bodyLocations.length > 0) {
    parts.push(`Affected Area(s): ${slots.bodyLocations.join(', ')}`);
  }
  if (slots.duration) {
    parts.push(`Duration: ${slots.duration}`);
  }
  if (slots.severity) {
    parts.push(`Severity: ${slots.severity}`);
  }
  if (slots.medsOrTriggers.length > 0) {
    parts.push(`Context: ${slots.medsOrTriggers.join('; ')}`);
  }

  const latestConcern = cleanedUserTurns[cleanedUserTurns.length - 1] || '';
  if (latestConcern) {
    parts.push(`Patient Question: "${latestConcern.slice(0, 320)}"`);
  }

  return {
    description: parts.join('\n'),
    category: triageResult?.predictedCategory || (assessmentContext ? 'Dermatology' : 'General Medicine'),
  };
}

/**
 * Format assessment summary string for LLM prompt grounding.
 */
function formatAssessmentForPrompt(assessmentContext) {
  if (!assessmentContext || typeof assessmentContext !== 'object') {
    return 'None attached.';
  }
  const conditions = getNormalizedConditions(assessmentContext);
  const conds = conditions.length
    ? conditions
        .slice(0, 3)
        .map((c) => `${c.name} (${c.confidenceText || 'screened'} - ${c.category})`)
        .join('; ')
    : 'None';

  const concepts = Array.isArray(assessmentContext.topConcepts)
    ? assessmentContext.topConcepts
        .slice(0, 5)
        .map((c) => `${c.name} (${Math.round((c.probability || 0) * 100)}%)`)
        .join('; ')
    : Array.isArray(assessmentContext.abnormalities)
    ? assessmentContext.abnormalities
        .filter((a) => a.status !== 'Not Observed')
        .slice(0, 5)
        .map((a) => `${a.name} (${a.status})`)
        .join('; ')
    : 'None';

  const isDemo = Boolean(assessmentContext.isDemoData || assessmentContext.modelMetadata?.isDemoData);
  const modelName = assessmentContext.modelName || assessmentContext.modelMetadata?.modelType || 'ByteMed Dermatology Swin-CBM';

  return [
    `Model: ${modelName} (DemoFallback=${isDemo})`,
    `Top differential conditions: ${conds}`,
    `Visual/clinical concepts observed: ${concepts}`,
    `Urgent care flag: ${Boolean(assessmentContext.isEmergencyOverride || assessmentContext.urgentCareWarning)}`,
  ].join('\n');
}

/**
 * Optional external LLM (Gemini, OpenAI, or Groq) call when API key is configured.
 * Strictly grounded by Layer-1 safety context, attached image (optional), and ByteMed role boundaries.
 */
async function callExternalClinicalLLM({
  messages,
  assessmentContext,
  healthProfile = null,
  style,
  triageResult,
  imageBase64 = null,
  imageMimeType = 'image/jpeg',
}) {
  const styleInstruction =
    style === 'hi'
      ? 'Respond clearly in simple Devanagari Hindi (with medical terms in English in parentheses where helpful).'
      : style === 'hinglish'
      ? 'Respond in natural, clear Hinglish (Roman Hindi mixed with clear medical English terms), easy for an Indian patient to understand.'
      : 'Respond in clear, empathetic, patient-friendly English.';

  const hpParts = [];
  if (healthProfile?.allergies?.length) hpParts.push(`Known Allergies: ${healthProfile.allergies.join(', ')}`);
  if (healthProfile?.chronicConditions?.length) hpParts.push(`Chronic Conditions: ${healthProfile.chronicConditions.join(', ')}`);
  if (healthProfile?.currentMedications?.length) hpParts.push(`Current Medications: ${healthProfile.currentMedications.join(', ')}`);
  if (healthProfile?.bloodGroup) hpParts.push(`Blood Group: ${healthProfile.bloodGroup}`);
  const safetyContextStr = hpParts.length ? hpParts.join(' | ') : 'None disclosed.';

  const systemPrompt = [
    'You are ByteMed AI Clinical Copilot — a cautious, supportive pre-consultation triage and patient education assistant (never a replacement for a licensed doctor).',
    styleInstruction,
    'Rules:',
    '1. Never claim certainty or write final prescriptions/dosages for prescription drugs. Present possibilities and educational self-care.',
    '2. Respect emergency red flags immediately: if serious emergency signs appear (chest pain, breathing trouble, sudden weakness, swelling of lips/throat, high fever with stiff neck, severe bleeding), tell them clearly to seek emergency care / call 108 or 112 immediately.',
    '3. Keep answers structured, concise (under 240 words), with bullet points when helpful.',
    '4. Ask at most 2 focused clarifying questions if duration, severity, triggers, or prior creams/medicines are still missing.',
    '5. When a Skin Check AI assessment or patient photo is attached, explain what the top differential probabilities and visual concepts mean in plain language, warn against unprescribed steroid combination creams, and suggest sending the summary to a verified ByteMed dermatologist.',
    '6. Respect any disclosed Patient Health Safety Profile (never suggest remedies/OTC options conflicting with their allergies or chronic conditions).',
    `Safety Triage Signal: category=${triageResult.predictedCategory}, urgency=${triageResult.urgencyLevel}, emergency=${triageResult.isEmergency}`,
    `Patient Health Safety Profile: ${safetyContextStr}`,
    `Attached Skin Assessment Context:\n${formatAssessmentForPrompt(assessmentContext)}`,
  ].join('\n');

  return await generateChatCompletion({
    systemPrompt,
    messages,
    imageBase64,
    imageMimeType,
    temperature: 0.35,
    maxTokens: 900,
    timeoutMs: 20000,
  });
}

/**
 * Built-in deterministic + multi-turn Clinical RAG Copilot (works offline with zero API keys).
 */
function buildClinicalRagReply({ latestUserText, userMessages, slots, triageResult, assessmentContext, style }) {
  const lower = String(latestUserText || '').toLowerCase();

  // 1. Emergency override response
  if (triageResult.isEmergency) {
    if (style === 'hi') {
      return {
        reply:
          '⚠️ **तुरंत मेडिकल सहायता लें**: आपके द्वारा बताए गए लक्षण (जैसे सीने में दर्द, सांस लेने में कठिनाई, बेहोशी या गंभीर एलर्जी) आपातकालीन स्थिति के संकेत हो सकते हैं।\n\n' +
          '• **कृपया तुरंत नजदीकी अस्पताल की इमरजेंसी में जाएं** या भारत में **108 / 112** पर कॉल करें।\n' +
          '• ऑनलाइन चैट या रिपोर्ट के इंतजार में समय न गंवाएं।',
        suggestedPrompts: [
          'एम्बुलेंस (108) आने तक मुझे क्या सावधानी रखनी चाहिए?',
          'ByteMed डॉक्टर के लिए आपातकालीन सारांश तैयार करें',
        ],
      };
    }
    if (style === 'hinglish') {
      return {
        reply:
          '⚠️ **Turant Emergency Medical Help Lein**: Aapke symptoms (jaise chest pain, saans lene mein takleef, behoshi ya severe reaction) urgent medical emergency ho sakte hain.\n\n' +
          '• **Abhi nearest hospital emergency jayein** ya **108 / 112** par call karein.\n' +
          '• Online reply ka wait na karein.',
        suggestedPrompts: [
          'Hospital pahunchne tak kya safety step follow karein?',
          'Doctor ke liye emergency summary draft karein',
        ],
      };
    }
    return {
      reply:
        '⚠️ **Seek Immediate Emergency Care**: The symptoms you described may indicate a serious medical emergency.\n\n' +
        '• **Go to the nearest Emergency Room immediately** or call **108 / 112** (or your local emergency number).\n' +
        '• Do not wait for an asynchronous consultation or home remedy if breathing, chest pain, or rapid swelling is involved.',
      suggestedPrompts: [
        'What immediate safety steps should we take while heading to ER?',
        'Prepare urgent doctor handoff summary',
      ],
    };
  }

  // 2. Check specific medical Q&A intents (skin assessment explanation, contagious check, steroid cream warning, prevention/care)
  const asksAboutAssessment =
    getNormalizedConditions(assessmentContext).length > 0 &&
    (userMessages.length <= 1 ||
      /\b(explain|result|report|scan|photo|skin|image|condition|mean|matlab|kya hai|vitiligo|psoriasis|eczema|fungal|tinea|contagious|phailta|failta|khatarnak|danger|treat|ilaj|cream|dawa)\b/i.test(
        lower
      ));

  const asksContagious = /\b(contagious|spread\s+to\s+others|infect\s+others|phailta|failta|chhoone\s+se|touch)\b/i.test(lower);
  const asksSteroidOrCream = /\b(cream|ointment|steroid|panderm|betnovate|clobetasol|quadriderm|lagau|lagaun|apply)\b/i.test(lower);

  // Condition-specific educational knowledge base
  const topName = (slots.topCondition?.name || '').toLowerCase();
  const mentionsPsoriasis = topName.includes('psoriasis') || /\bpsoriasis\b/i.test(lower);
  const mentionsVitiligo = topName.includes('vitiligo') || /\bvitiligo|safed\s+daag\b/i.test(lower);
  const mentionsEczema = topName.includes('eczema') || topName.includes('dermatitis') || /\beczema\b/i.test(lower);
  const mentionsFungal = topName.includes('tinea') || topName.includes('fungal') || /\bfungal|ringworm|dad|daad|tinea\b/i.test(lower);

  if (asksContagious && (mentionsPsoriasis || mentionsVitiligo || mentionsEczema || mentionsFungal)) {
    const isFungalOnly = mentionsFungal && !mentionsPsoriasis && !mentionsVitiligo;
    if (style === 'hinglish' || style === 'hi') {
      const msg = isFungalOnly
        ? '**Fungal / Ringworm (Daad) contagious ho sakta hai**: Yeh skin-to-skin contact ya shared towel/kapdon se phail sakta hai. Area ko dry rakhein, towel alag rakhein, aur dermatologist se confirmed antifungal course lein.'
        : `**Nahi — ${mentionsVitiligo ? 'Vitiligo' : mentionsPsoriasis ? 'Psoriasis' : 'Eczema'} chhoone se nahi phailta (Not Contagious)**:\n\n• Yeh autoimmune / inflammatory skin response hota hai, infection nahi.\n• Saath khane, haath milane, ya saath rehne se kisi doosre ko nahi hota.\n• Par agar scan mein fungal/bacterial possibility bhi listed hai, to doctor se confirm hone tak personal towel alag rakhna safe rehta hai.`;
      return {
        reply: msg,
        suggestedPrompts: [
          'Kya mujhe koi OTC steroid cream lagani chahiye?',
          'Dermatologist se puchhne ke liye summary ready karein',
          'Iske main triggers kya hote hain?',
        ],
      };
    }
    return {
      reply: isFungalOnly
        ? '**Fungal skin infections (Tinea / Ringworm) can spread** through direct skin contact or shared towels/clothing. Keep the area clean and dry, avoid sharing personal items, and confirm targeted antifungal treatment with a doctor.'
        : `**No — ${mentionsVitiligo ? 'Vitiligo' : mentionsPsoriasis ? 'Psoriasis' : 'Eczema'} is NOT contagious**:\n\n• It cannot spread through touch, sharing meals, or close family contact.\n• It is driven by pigment/immune regulation rather than an infectious germ.\n• Because visual screening weighs multiple differentials, keep personal towels separate until a dermatologist confirms whether a secondary infection is present.`,
      suggestedPrompts: [
        'Should I avoid over-the-counter steroid creams?',
        'What should I tell the ByteMed dermatologist?',
        'What triggers flare-ups?',
      ],
    };
  }

  if (asksSteroidOrCream) {
    if (style === 'hinglish' || style === 'hi') {
      return {
        reply:
          '⚠️ **Bina doctor ki salah ke strong steroid ya mix creams (jaise Betnovate/Panderm/Quadriderm) lagane se bachein**:\n\n' +
          '• Agar lesion fungal (daad) nikla to steroid lagane se infection aur tezi se badhta hai (*tinea incognito*).\n' +
          '• Strong steroids skin ko patla (thinning) aur discoloured bhi kar sakte hain.\n' +
          '• **Safe interim care**: Mild fragrance-free moisturizer aur gentle cleanser use karein, khujli mein thanda compress rakhein, aur ByteMed doctor ko photo + history dikha kar sahi cream confirm karein.',
        suggestedPrompts: [
          'Meri skin history note kar lo aur doctor inquiry draft banao',
          'Kaunse red flags par turant doctor ko dikhana hai?',
          'Daily safe skincare kya rakhein?',
        ],
      };
    }
    return {
      reply:
        '⚠️ **Avoid unprescribed combination or potent steroid creams** (such as multi-drug steroid/antifungal/antibiotic mixes):\n\n' +
        '• If the underlying rash is fungal, steroids can temporarily mask redness while making the infection spread deeper.\n' +
        '• Potent topical steroids on sensitive skin can cause skin thinning and rebound flares.\n' +
        '• **Safe interim step**: Use a gentle fragrance-free cleanser and plain barrier moisturizer until a verified ByteMed dermatologist reviews your photo and prescribes targeted therapy.',
      suggestedPrompts: [
        'Draft my consultation summary for a ByteMed dermatologist',
        'What red-flag signs mean I need urgent care?',
        'Can I take photos over time to track changes?',
      ],
    };
  }

  // 3. Assessment explanation mode
  if (asksAboutAssessment && slots.topCondition) {
    const pct = slots.topCondition.confidencePercentage ?? slots.topCondition.probability ?? '—';
    const topConcepts = Array.isArray(assessmentContext?.abnormalities)
      ? assessmentContext.abnormalities.slice(0, 3).map((a) => a.name).join(', ')
      : '';
    const isDemo = Boolean(assessmentContext?.isDemoData || assessmentContext?.modelMetadata?.isDemoData);

    const conditionTipEn = mentionsPsoriasis
      ? 'Psoriasis typically presents as well-defined pink/red plaques with silvery scaling and is inflammatory (not contagious).'
      : mentionsVitiligo
      ? 'Vitiligo involves loss of skin pigment creating sharply bordered pale/white patches and is non-contagious.'
      : mentionsEczema
      ? 'Eczema/dermatitis causes dry, itchy, inflamed skin and benefits from barrier moisturizers and trigger avoidance.'
      : mentionsFungal
      ? 'Superficial fungal infections often show raised active borders and central clearing; confirm before using steroids.'
      : 'Dermatology image screening compares visual surface patterns against clinical differentials to guide your doctor visit.';

    const conditionTipHinglish = mentionsPsoriasis
      ? 'Psoriasis mein aksar saaf border wale red/pink patches aur safed/chandi jaise papdi (scales) dikhte hain — yeh chhoone se nahi phailta.'
      : mentionsVitiligo
      ? 'Vitiligo mein skin ka pigment kam hone se safed daag bante hain — yeh chhoone se nahi phailta aur early evaluation se control hota hai.'
      : mentionsEczema
      ? 'Eczema mein skin dry, laal aur khujli wali hoti hai; triggers se bachav aur barrier moisturizer madad karta hai.'
      : mentionsFungal
      ? 'Fungal infection mein aksar gol border hota hai; bina confirm kiye steroid mix cream lagana risky hota hai.'
      : 'Yeh screening model surface pattern ke hisaab se top possibilities dikhata hai taaki doctor ko sahi context mil sake.';

    const missingQs = [];
    if (!slots.duration) missingQs.push(style === 'hinglish' ? 'Yeh patch/problem kab se hai (din/hafte)?' : 'How long has this patch been present?');
    if (!slots.symptoms.some((s) => s.includes('itch') || s.includes('pain'))) {
      missingQs.push(style === 'hinglish' ? 'Kya ismein khujli, jalan ya dard bhi hota hai?' : 'Is it itchy, painful, or tender?');
    }

    if (style === 'hi') {
      return {
        reply:
          `आपकी **Skin Check रिपोर्ट** में प्रमुख संभावित पैटर्न **${slots.topCondition.name} (~${pct}%)**${
            slots.secondCondition ? ` और वैकल्पिक संभावना **${slots.secondCondition.name}**` : ''
          } दिखाई गई है।${isDemo ? ' (नोट: यह अभी Demo Fallback डेटा है)' : ''}\n\n` +
          (topConcepts ? `• **देखे गए मुख्य संकेत**: ${topConcepts}\n` : '') +
          `• **इसका मतलब**: यह अंतिम निदान (diagnosis) नहीं, बल्कि डॉक्टर को दिखाने से पहले एक AI मार्गदर्शन है।\n` +
          (missingQs.length
            ? `\nसटीक सारांश बनाने के लिए बताएं: **${missingQs[0]}**`
            : '\nआप नीचे **"Use in Doctor Inquiry"** बटन दबाकर यह रिपोर्ट डॉक्टर को भेज सकते हैं।'),
        suggestedPrompts: [
          'क्या यह छूने से दूसरों को फैल सकता है?',
          'डॉक्टर को दिखाने से पहले क्या सावधानी रखूं?',
          'ByteMed डॉक्टर के लिए पूरा सारांश तैयार करें',
        ],
      };
    }

    if (style === 'hinglish') {
      return {
        reply:
          `Aapki **Skin Check report** mein top visual match **${slots.topCondition.name} (~${pct}%)**${
            slots.secondCondition ? ` aur secondary possibility **${slots.secondCondition.name}**` : ''
          } dikhayi gayi hai.${isDemo ? ' *(Note: Demo fallback output)*' : ''}\n\n` +
          (topConcepts ? `• **Detected visual concepts**: ${topConcepts}\n` : '') +
          `• **Clinical samajh**: ${conditionTipHinglish}\n` +
          `• **Important**: AI image result final diagnosis nahi hota — sahi dawa confirm karne ke liye ByteMed dermatologist review zaroori hai.\n` +
          (missingQs.length
            ? `\nMain aapka case aur clear karne ke liye 1-2 details poochh sakta hoon:\n• ${missingQs.join('\n• ')}`
            : '\nAapki details achhi tarah capture ho gayi hain — ab aap **"Use in Doctor Inquiry"** click karke verified doctor ko bhej sakte hain!'),
        suggestedPrompts: [
          'Kya yeh chhoone se phailta hai?',
          'Kya koi cream ya steroid laga sakte hain?',
          'Yeh mujhe 3 hafte se hai aur halki khujli hai',
        ],
      };
    }

    return {
      reply:
        `Your **Skin Check screening** highlights **${slots.topCondition.name} (~${pct}%)**${
          slots.secondCondition ? ` alongside secondary differential **${slots.secondCondition.name}**` : ''
        }.${isDemo ? ' *(Demo fallback preview)*' : ''}\n\n` +
        (topConcepts ? `• **Key visual signals**: ${topConcepts}\n` : '') +
        `• **What this means**: ${conditionTipEn}\n` +
        `• **Next safe step**: Visual AI screening is decision-support, not a final diagnosis. Avoid unprescribed steroid mixes until a dermatologist reviews your case.\n` +
        (missingQs.length
          ? `\nTo tailor your doctor summary, could you tell me:\n• ${missingQs.join('\n• ')}`
          : '\nYour summary is ready — you can click **"Use in Doctor Inquiry"** below to consult a verified ByteMed specialist.'),
      suggestedPrompts: [
        'Is this condition contagious to family members?',
        'What creams or treatments should I avoid right now?',
        'I have had this for 2 weeks with mild itching',
      ],
    };
  }

  // 4. General multi-turn clinical triage conversation (remembers prior turns via extracted slots!)
  const followUpQuestions = [];
  if (!slots.duration) {
    followUpQuestions.push(
      style === 'hi'
        ? 'यह समस्या **कितने दिनों/हफ्तों से** है और क्या अचानक शुरू हुई?'
        : style === 'hinglish'
        ? 'Yeh problem **kitne din ya hafte se** hai, aur kya dheere-dheere badh rahi hai?'
        : '**How long** have you had these symptoms, and are they worsening over time?'
    );
  }
  if (!slots.severity) {
    followUpQuestions.push(
      style === 'hi'
        ? 'लक्षण कितने गंभीर हैं (हल्का, मध्यम या 1–10 के पैमाने पर)?'
        : style === 'hinglish'
        ? 'Severity kaisi hai (1–10 scale par halka, moderate, ya tez)?'
        : '**How severe** is the discomfort on a 1–10 scale?'
    );
  }
  if (slots.medsOrTriggers.length === 0 && followUpQuestions.length < 2) {
    followUpQuestions.push(
      style === 'hi'
        ? 'क्या आपने पहले कोई दवा/क्रीम ली है या किसी चीज़ से एलर्जी है?'
        : style === 'hinglish'
        ? 'Kya aapne koi cream/dawa li hai ya kisi cheez se allergy/diabetes jaise history hai?'
        : 'Have you tried **any medications or creams** already, or do you have allergies/chronic conditions?'
    );
  }

  const capturedSummaryParts = [];
  if (slots.symptoms.length) capturedSummaryParts.push(`Symptoms: ${slots.symptoms.join(', ')}`);
  if (slots.bodyLocations.length) capturedSummaryParts.push(`Location: ${slots.bodyLocations.join(', ')}`);
  if (slots.duration) capturedSummaryParts.push(`Duration: ${slots.duration}`);
  if (slots.severity) capturedSummaryParts.push(`Severity: ${slots.severity}`);

  if (style === 'hi') {
    const header = capturedSummaryParts.length
      ? `मैंने आपकी जानकारी नोट कर ली है (${capturedSummaryParts.join(' | ')})।\n• **सुझाया गया विभाग**: ${triageResult.predictedCategory}\n\n`
      : `मैं आपके लक्षणों को समझने में मदद कर रहा हूँ।\n• **संभावित विभाग**: ${triageResult.predictedCategory}\n\n`;

    const body = followUpQuestions.length
      ? `डॉक्टर के लिए सटीक सारांश तैयार करने हेतु कृपया बताएं:\n• ${followUpQuestions.slice(0, 2).join('\n• ')}\n\n• **सावधानी**: तेज बुखार, सांस लेने में तकलीफ, या तेजी से फैलती सूजन दिखे तो तुरंत अस्पताल जाएं।`
      : `आपकी प्राथमिक क्लिनिकल जानकारी अब तैयार है! आप **"Use in Doctor Inquiry"** बटन पर क्लिक करके इसे सीधे सत्यापित **${triageResult.predictedCategory}** डॉक्टर को भेज सकते हैं।`;

    return {
      reply: header + body,
      suggestedPrompts: [
        'यह समस्या लगभग 5 दिन से है और हल्का दर्द है',
        'क्या मुझे तुरंत डॉक्टर को दिखाना चाहिए?',
        'ByteMed डॉक्टर के लिए मेरा केस सारांश बनाएं',
      ],
    };
  }

  if (style === 'hinglish') {
    const header = capturedSummaryParts.length
      ? `Theek hai, maine abhi tak yeh note kiya hai: **${capturedSummaryParts.join(' • ')}**.\n• **Recommended Specialist Category**: ${triageResult.predictedCategory}\n\n`
      : `Main aapki clinical help karne ke liye ready hoon.\n• **Initial Routing Category**: ${triageResult.predictedCategory}\n\n`;

    const body = followUpQuestions.length
      ? `Aapka case doctor ke liye clearly prepare karne ke liye 1–2 sawal:\n• ${followUpQuestions.slice(0, 2).join('\n• ')}\n\n• *Safety note*: Agar high fever, tez saans phoolna, ya rapid swelling aaye to turant nearby emergency clinic jayein.`
      : `Bahut achha — aapki **${triageResult.predictedCategory}** consultation summary almost complete hai!\n\nNeeche **"Use in Doctor Inquiry"** par click karke aap seedha verified ByteMed doctor se poochh sakte hain, ya mujhse koi bhi aur follow-up sawaal poochhein.`;

    return {
      reply: header + body,
      suggestedPrompts: [
        !slots.duration ? 'Yeh problem 1 hafte se hai aur moderate intensity hai' : 'Ismein kaunse red flags ka dhyan rakhna chahiye?',
        'Kya mujhe video consultation leni chahiye ya text query?',
        'Meri medicine safety aur self-care tips batao',
      ],
    };
  }

  const header = capturedSummaryParts.length
    ? `Got it — here is what I have captured so far: **${capturedSummaryParts.join(' • ')}**.\n• **Suggested Specialty**: ${triageResult.predictedCategory}\n\n`
    : `I can help organize your symptoms before you consult a doctor.\n• **Initial Routing**: ${triageResult.predictedCategory}\n\n`;

  const body = followUpQuestions.length
    ? `To make your ByteMed doctor brief as useful as possible:\n• ${followUpQuestions.slice(0, 2).join('\n• ')}\n\n• *Safety reminder*: Seek prompt in-person care if you develop high fever, spreading swelling, dizziness, or breathing trouble.`
    : `Your intake summary looks clear and ready for review by a verified **${triageResult.predictedCategory}** physician.\n\nClick **"Use in Doctor Inquiry"** below to transfer this summary directly into your ByteMed consultation form, or ask any follow-up questions here.`;

  return {
    reply: header + body,
    suggestedPrompts: [
      !slots.duration ? 'It started 4 days ago and feels moderate (5/10)' : 'What warning signs should I watch for?',
      'Should I book a video consultation or ask a text question?',
      'What safe self-care steps can I take meanwhile?',
    ],
  };
}

/**
 * GET /api/ai/status
 * Probes configured Cloud LLM and honestly surfaces availability, errors, and runtime metrics.
 */
router.get('/status', async (req, res) => {
  try {
    const forceProbe = req.query.probe === 'true';
    const status = await getLlmStatus({ probe: forceProbe });
    return res.json(status);
  } catch (err) {
    return res.status(500).json({
      cloudLlmEnabled: false,
      healthy: false,
      status: 'ERROR',
      activeProvider: 'bytemed-clinical-rag',
      model: 'ByteMed Clinical RAG + Safety v1',
      lastError: { message: err.message, at: new Date().toISOString() },
    });
  }
});

/**
 * POST /api/ai/chat
 * Multi-turn conversational AI copilot with Layer-1 safety guardrail,
 * optional Gemini/OpenAI/Groq multimodal LLM routing, and built-in bilingual Clinical RAG fallback.
 */
router.post('/chat', authenticateToken, async (req, res) => {
  try {
    const {
      messages = [],
      assessmentContext = null,
      language = 'en',
      imageBase64 = null,
      imageMimeType = 'image/jpeg',
    } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one message in messages array.' });
    }

    const sanitizedMessages = messages
      .slice(-14)
      .map((m) => ({
        role: m?.role === 'assistant' ? 'assistant' : 'user',
        content: String(m?.content || '').trim().slice(0, 2000),
      }))
      .filter((m) => m.content.length > 0);

    const userMessages = sanitizedMessages.filter((m) => m.role === 'user');
    if (userMessages.length === 0) {
      return res.status(400).json({ error: 'At least one non-empty user message is required.' });
    }

    const cleanImageBase64 =
      typeof imageBase64 === 'string' && imageBase64.length > 100 && imageBase64.length < 3_500_000
        ? imageBase64.replace(/^data:[^;]+;base64,/, '')
        : null;

    const latestUserText = userMessages[userMessages.length - 1].content;
    const allUserText = userMessages.map((m) => m.content).join('\n');
    const style = detectConversationStyle(allUserText, language);

    // Layer 1: Deterministic emergency & specialty routing check
    const topCondName = getNormalizedConditions(assessmentContext)?.[0]?.name || '';
    const imageObs = topCondName ? `Skin check top differential: ${topCondName}` : '';

    const triageResult = analyzeQuery({
      title: topCondName ? `Skin Assessment Discussion: ${topCondName}` : 'AI Clinical Copilot Conversation',
      description: latestUserText,
      transcript: allUserText,
      imageObservations: imageObs,
    });

    const slots = extractClinicalSlots(userMessages, assessmentContext);
    const draftInquiry = buildDoctorInquiryDraft(userMessages, slots, triageResult, assessmentContext);

    const safetyNotice = triageResult.isEmergency
      ? style === 'hinglish' || style === 'hi'
        ? 'EMERGENCY ALERT: Turant 108 / 112 par call karein ya nearest hospital ER jayein.'
        : 'EMERGENCY ALERT: Please seek immediate emergency medical care or call 108 / 112.'
      : null;

    // Layer 2: Try external LLM if API key configured (never blocks if offline/unconfigured)
    let llmResult = null;
    let llmError = null;
    try {
      llmResult = await callExternalClinicalLLM({
        messages: sanitizedMessages,
        assessmentContext,
        healthProfile: req.user?.healthProfile || null,
        style,
        triageResult,
        imageBase64: cleanImageBase64,
        imageMimeType,
      });
    } catch (llmErr) {
      llmError = {
        status: llmErr.status || null,
        message: llmErr.message || 'External LLM request failed',
        providerErrors: llmErr.providerErrors || undefined,
      };
      console.warn('[AI Copilot] External LLM fallback:', llmErr.message);
    }

    // Layer 3: Built-in multi-turn Clinical RAG engine
    const ragOutput = buildClinicalRagReply({
      latestUserText,
      userMessages,
      slots,
      triageResult,
      assessmentContext,
      style,
    });

    let finalReply = llmResult?.text || ragOutput.reply;
    if (triageResult.isEmergency && llmResult?.text && !/108|112|emergency/i.test(llmResult.text)) {
      finalReply = `⚠️ **${safetyNotice}**\n\n${llmResult.text}`;
    }

    return res.json({
      reply: finalReply,
      isEmergency: Boolean(triageResult.isEmergency),
      urgencyLevel: triageResult.urgencyLevel,
      safetyNotice,
      predictedCategory: triageResult.predictedCategory,
      suggestedPrompts: ragOutput.suggestedPrompts,
      draftInquiry,
      provider: llmResult?.provider || 'bytemed-clinical-rag',
      model: llmResult?.model || 'ByteMed Clinical RAG + Safety v1',
      fallbackUsed: Boolean(!llmResult),
      llmError,
    });
  } catch (error) {
    console.error('[AI Copilot Error]:', error);
    return res.status(500).json({ error: 'Unable to generate clinical copilot response right now.' });
  }
});

const VISION_CATEGORIES = new Set([
  'General Medicine',
  'Cardiology',
  'Dermatology',
  'Neurology',
  'Orthopedics',
  'Pediatrics',
  'Psychiatry',
  'Gastroenterology',
  'Pulmonology',
  'Endocrinology',
  'Ophthalmology',
]);

// GET /api/ai/ml-health — Probe local fine-tuned PyTorch Swin-CBM dermatology service
router.get('/ml-health', async (req, res) => {
  const mlUrl = (process.env.ML_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
  try {
    const mlRes = await fetch(`${mlUrl}/health`, {
      signal: AbortSignal.timeout(2500),
    });
    if (!mlRes.ok) {
      return res.json({ online: false, status: 'OFFLINE', mlUrl });
    }
    const data = await mlRes.json();
    return res.json({
      online: data?.status === 'ONLINE',
      ...data,
    });
  } catch (err) {
    return res.json({
      online: false,
      status: 'OFFLINE',
      error: err.message,
    });
  }
});

// GET /api/ai/fairness-benchmark — Clinical AI Equity & Holdout Evaluation Metrics (Admin / Moderator)
router.get('/fairness-benchmark', authenticateToken, requireRole('ADMIN', 'MODERATOR'), async (req, res) => {
  try {
    const mlCandidatePath = path.join(__dirname, '..', '..', 'ml_service', 'benchmark_report.json');
    const bundledReportPath = path.join(__dirname, '..', 'benchmark_report.json');
    const reportPath =
      process.env.BENCHMARK_REPORT_PATH ||
      (fs.existsSync(mlCandidatePath) ? mlCandidatePath : bundledReportPath);
    if (!fs.existsSync(reportPath)) {
      return res.status(404).json({
        available: false,
        message: 'Fairness benchmark report not found. Run evaluate_checkpoints.py first.',
      });
    }

    const raw = await fs.promises.readFile(reportPath, 'utf-8');
    const report = JSON.parse(raw);

    const fstEntries = Object.entries(report.fitzpatrickFairness || {});
    const mstEntries = Object.entries(report.monkSkinToneFairness || {});

    const weightedMean = (entries) => {
      let totalN = 0;
      let weightedSum = 0;
      for (const [, val] of entries) {
        const count = Number(val?.count || 0);
        const acc = Number(val?.accuracy || 0);
        totalN += count;
        weightedSum += count * acc;
      }
      return totalN > 0 ? Number((weightedSum / totalN).toFixed(4)) : null;
    };

    const darkerFst = fstEntries.filter(([k]) => /FST\s*[56]/i.test(k));
    const darkerMst = mstEntries.filter(([k]) => /MST\s*[678]/i.test(k));
    const fstAccs = fstEntries.map(([, v]) => Number(v?.accuracy || 0));
    const mstAccs = mstEntries.map(([, v]) => Number(v?.accuracy || 0));

    let liveMl = { online: false, status: 'OFFLINE' };
    const mlUrl = (process.env.ML_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
    try {
      const mlRes = await fetch(`${mlUrl}/health`, { signal: AbortSignal.timeout(1500) });
      if (mlRes.ok) {
        const data = await mlRes.json();
        liveMl = { online: data?.status === 'ONLINE', ...data };
      }
    } catch {
      // Non-blocking runtime check
    }

    return res.json({
      available: true,
      report,
      derived: {
        darkerFitzpatrickParity: weightedMean(darkerFst),
        darkerMonkParity: weightedMean(darkerMst),
        fitzpatrickSpread: fstAccs.length ? Number((Math.max(...fstAccs) - Math.min(...fstAccs)).toFixed(4)) : 0,
        monkSpread: mstAccs.length ? Number((Math.max(...mstAccs) - Math.min(...mstAccs)).toFixed(4)) : 0,
        confidenceAbstentionGate: 0.30,
      },
      liveMl,
      evaluatedAt: (await fs.promises.stat(reportPath)).mtime.toISOString(),
    });
  } catch (err) {
    console.error('[Fairness Benchmark Read Error]:', err);
    return res.status(500).json({ error: 'Unable to load skin-tone fairness benchmark report.' });
  }
});

// POST /api/ai/derm-assess — Authenticated backend proxy to PyTorch Swin-CBM microservice
router.post('/derm-assess', authenticateToken, async (req, res) => {
  try {
    const { imageBase64, mimeType, filename = 'skin-check.jpg', patientInfo = {} } = req.body || {};
    const rawStr = String(imageBase64 || '').trim();
    const dataUrlMatch = rawStr.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanMime = String(mimeType || (dataUrlMatch ? dataUrlMatch[1] : 'image/jpeg'))
      .split(';')[0]
      .trim()
      .toLowerCase();
    const cleanB64 = (dataUrlMatch ? dataUrlMatch[2] : rawStr).replace(/\s+/g, '');

    if (!cleanB64 || cleanB64.length < 32) {
      return res.status(400).json({ error: 'Valid base64 image payload is required.' });
    }
    if (!cleanMime.startsWith('image/')) {
      return res.status(400).json({ error: 'Uploaded file must be an image.' });
    }

    const mlUrl = (process.env.ML_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
    const form = new FormData();
    form.append(
      'file',
      new Blob([Buffer.from(cleanB64, 'base64')], { type: cleanMime }),
      String(filename || 'skin-check.jpg').slice(0, 120)
    );
    form.append('patientInfo', JSON.stringify(patientInfo || {}));

    const mlTimeoutMs = Number(process.env.ML_ASSESS_TIMEOUT_MS || 25000);
    const mlRes = await fetch(`${mlUrl}/v1/derm/assess`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(mlTimeoutMs),
    });

    if (!mlRes.ok) {
      const errText = await mlRes.text().catch(() => '');
      return res.status(502).json({
        error: 'ML inference service returned an error.',
        detail: errText.slice(0, 200),
      });
    }
    const mlData = await mlRes.json();
    return res.json(mlData);
  } catch (err) {
    return res.status(503).json({
      error: 'Dermatology ML microservice is offline or unreachable.',
      detail: err.message,
    });
  }
});

// POST /api/ai/vision-triage — Preliminary multimodal triage note for uploaded patient photos
router.post('/vision-triage', authenticateToken, async (req, res) => {
  try {
    const { imageBase64, mimeType, filename = 'photo.jpg', contextText = '' } = req.body || {};
    const rawStr = String(imageBase64 || '').trim();
    const dataUrlMatch = rawStr.match(/^data:([^;]+);base64,(.+)$/s);
    const cleanMime = String(mimeType || (dataUrlMatch ? dataUrlMatch[1] : 'image/jpeg'))
      .split(';')[0]
      .trim()
      .toLowerCase();
    const cleanB64 = (dataUrlMatch ? dataUrlMatch[2] : rawStr).replace(/\s+/g, '');

    if (!cleanB64 || cleanB64.length < 32) {
      return res.status(400).json({ error: 'Valid base64 image payload is required.' });
    }
    if (cleanB64.length > 6_000_000) {
      return res.status(400).json({ error: 'Image payload too large (max ~4.5 MB).' });
    }
    if (!cleanMime.startsWith('image/')) {
      return res.status(400).json({ error: 'Uploaded file must be an image.' });
    }

    const cleanContext = String(contextText || '').slice(0, 600).trim();
    const cleanFilename = String(filename || 'photo.jpg').slice(0, 120);

    // Layer A: Fast check against dedicated BharatDerm Swin-CBM microservice when online & skin-relevant
    const isNonSkinDoc = /\b(lab|report|blood|cbc|x-ray|xray|ecg|ekg|prescription|rx|mri|ct)\b/i.test(cleanContext);
    let mlUnclearNotice = null;
    if (!isNonSkinDoc && typeof fetch === 'function' && typeof FormData !== 'undefined' && typeof Blob !== 'undefined') {
      const mlUrl = (process.env.ML_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
      try {
        const form = new FormData();
        form.append('file', new Blob([Buffer.from(cleanB64, 'base64')], { type: cleanMime }), cleanFilename);
        if (cleanContext) {
          form.append('patientInfo', JSON.stringify({ duration: cleanContext.slice(0, 120) }));
        }
        const mlTimeoutMs = Number(process.env.ML_ASSESS_TIMEOUT_MS || 25000);
        const mlRes = await fetch(`${mlUrl}/v1/derm/assess`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(mlTimeoutMs),
        });
        if (mlRes.ok) {
          const mlData = await mlRes.json();
          const topCond = Array.isArray(mlData?.possibleConditions) ? mlData.possibleConditions[0] : null;
          const topMainEntry = Object.entries(mlData?.mainClassProbabilities || {})[0];
          const topMainName = topMainEntry?.[0] || '';
          const topMainProb = Number(topMainEntry?.[1] || 0);
          if (mlData?.status === 'Completed' && topCond && topMainProb >= 0.3) {
            const concepts = Array.isArray(mlData.topConcepts)
              ? mlData.topConcepts
                  .map((c) => (typeof c === 'string' ? c : c.name || c.concept || '').replace(/^(Descriptor_|Body_part_)/, ''))
                  .filter(Boolean)
                  .slice(0, 4)
                  .join(', ')
              : '';
            const signalText =
              topCond.confidenceScoreText ||
              `${Math.round(topMainProb * 100)}% ${topMainName || 'confidence'}`;
            const condName = topCond.name || topCond.condition || 'skin finding';
            const aiObservation = `Swin-CBM Pre-Screen: Possible ${condName} (${signalText})${
              concepts ? ` • Visual cues: ${concepts}` : ''
            }. Clinician confirmation recommended.`;
            return res.json({
              aiObservation,
              predictedCategory: 'Dermatology',
              isUrgent: Boolean(mlData.isEmergencyOverride),
              imageQuality: mlData.imageQuality || 'Good',
              confidenceScore: Math.min(0.95, Math.max(0.35, topMainProb || 0.72)),
              provider: 'bharatderm-swin-cbm',
              model: mlData.modelName || 'Swin-CBM',
              possibleConditions: mlData.possibleConditions.slice(0, 3),
              topConcepts: mlData.topConcepts || [],
              analyzed: true,
            });
          }
          if (mlData?.status === 'Inconclusive' && mlData?.uncertaintyWarning) {
            mlUnclearNotice = {
              warning: mlData.uncertaintyWarning,
              imageQuality: mlData.imageQuality || 'Unclear',
              model: mlData.modelName || 'Swin-CBM',
              topMainProb,
            };
          }
        }
      } catch (_) {
        // Dedicated ML service offline or unreachable; fall through to Multimodal Cloud LLM
      }
    }

    // Layer B: Multimodal Cloud LLM (Gemini Vision / GPT-4o-mini Vision)
    let llmError = null;
    try {
      const systemPrompt = [
        'You are a clinical visual triage assistant helping physicians pre-screen patient-uploaded images',
        '(skin lesions/rashes, wounds, eye/throat photos, swellings, lab reports, or prescriptions).',
        'Never issue a definitive diagnosis. Describe only visible features objectively in 1-2 concise clinical sentences.',
        'Return strict JSON with keys:',
        '- aiObservation (string, 1-2 sentences summarizing visual findings or unreadable/non-clinical image note)',
        '- predictedCategory (one of: General Medicine, Cardiology, Dermatology, Neurology, Orthopedics, Pediatrics, Psychiatry, Gastroenterology, Pulmonology, Endocrinology, Ophthalmology)',
        '- isUrgent (boolean: true only for acute red-flag visual signs like severe bleeding, deep burn, necrotic tissue, airway/facial swelling, critical lab value, or ocular trauma)',
        '- imageQuality (one of: Good, Fair, Poor)',
        '- confidenceScore (number between 0.1 and 0.95)',
      ].join(' ');

      const userPrompt = [
        `Inspect this patient image (filename: ${cleanFilename}).`,
        cleanContext ? `Patient symptom context: ${cleanContext}` : 'No extra text context provided.',
        'Provide a concise clinical observation note for the triaging doctor.',
      ].join(' ');

      const result = await generateStructuredJson({
        systemPrompt,
        userPrompt,
        imageBase64: cleanB64,
        imageMimeType: cleanMime,
        temperature: 0.15,
        maxTokens: 450,
        timeoutMs: 16000,
      });

      if (result?.data && typeof result.data.aiObservation === 'string' && result.data.aiObservation.trim()) {
        const rawCat = String(result.data.predictedCategory || '').trim();
        const predictedCategory = VISION_CATEGORIES.has(rawCat) ? rawCat : 'General Medicine';
        const rawQuality = String(result.data.imageQuality || 'Fair').trim();
        const imageQuality = ['Good', 'Fair', 'Poor'].includes(rawQuality) ? rawQuality : 'Fair';
        const confNum = Number(result.data.confidenceScore);
        const confidenceScore = Number.isFinite(confNum)
          ? Math.min(0.95, Math.max(0.1, Number(confNum.toFixed(2))))
          : 0.72;

        return res.json({
          aiObservation: result.data.aiObservation.trim().slice(0, 500),
          predictedCategory,
          isUrgent: Boolean(result.data.isUrgent),
          imageQuality,
          confidenceScore,
          provider: result.provider,
          model: result.model,
          analyzed: true,
        });
      }
    } catch (err) {
      llmError = err;
      console.warn('[Vision Triage LLM Fallback]:', err.message);
    }

    // Layer C: ML uncertainty feedback (if local model saw unclear photo) or deterministic safe offline fallback
    if (mlUnclearNotice) {
      return res.json({
        aiObservation: mlUnclearNotice.warning,
        predictedCategory: 'Dermatology',
        isUrgent: false,
        imageQuality: mlUnclearNotice.imageQuality,
        confidenceScore: Number((mlUnclearNotice.topMainProb || 0.25).toFixed(2)),
        provider: 'bharatderm-swin-cbm',
        model: mlUnclearNotice.model,
        analyzed: false,
      });
    }

    const localTriage = analyzeQuery({ description: cleanContext || cleanFilename });
    return res.json({
      aiObservation: 'Attached by patient for visual clinical triage (automated vision unavailable — clinician review needed).',
      predictedCategory: localTriage.predictedCategory,
      isUrgent: Boolean(localTriage.isEmergency),
      imageQuality: 'Pending Review',
      confidenceScore: localTriage.confidenceScore || 0.5,
      provider: 'offline-fallback',
      model: null,
      analyzed: false,
      fallbackReason: llmError ? llmError.message : 'No multimodal vision provider configured',
    });
  } catch (error) {
    console.error('[Vision Triage Error]:', error);
    return res.status(500).json({ error: 'Unable to analyze uploaded image.' });
  }
});

/**
 * POST /api/ai/doctor-draft
 * Physician-only AI Clinical Scribe Copilot: drafts structured, allergy-aware clinical guidance
 * with red-flag escalation & follow-up points for human doctor review before publishing.
 */
router.post('/doctor-draft', authenticateToken, requireVerifiedDoctor, async (req, res) => {
  try {
    const {
      queryId = null,
      title = '',
      description = '',
      category = 'General Medicine',
      imageObservations = [],
      patientSafetyContext = null,
      clinicalFocus = '',
    } = req.body || {};

    let qDoc = null;
    if (queryId) {
      qDoc = await Query.findById(queryId).lean();
    }

    const effectiveTitle = String(title || qDoc?.title || 'Patient Clinical Inquiry').trim();
    const effectiveDesc = String(description || qDoc?.description || '').trim();
    if (!effectiveDesc) {
      return res.status(400).json({ error: 'Case description or queryId is required to draft clinical guidance.' });
    }

    const effectiveCategory = String(category || qDoc?.category || 'General Medicine').trim();
    const obsList = Array.isArray(imageObservations) && imageObservations.length
      ? imageObservations
      : Array.isArray(qDoc?.media?.images)
      ? qDoc.media.images.map((img) => img.aiObservation).filter(Boolean)
      : [];
    const safety = patientSafetyContext || qDoc?.patientSafetyContext || {};
    const allergies = Array.isArray(safety?.allergies) ? safety.allergies : [];
    const conditions = Array.isArray(safety?.chronicConditions) ? safety.chronicConditions : [];
    const meds = Array.isArray(safety?.currentMedications) ? safety.currentMedications : [];

    const allergyAlert = allergies.length
      ? `ALLERGY ALERT: Patient reports sensitivity to ${allergies.join(', ')} — verify zero cross-reactivity before recommending medications.`
      : null;

    const triage = analyzeQuery({
      title: effectiveTitle,
      description: effectiveDesc,
      transcript: qDoc?.media?.voice?.transcript || '',
      imageObservations: obsList,
    });

    let draftPayload = null;
    let provider = 'bytemed-doctor-scribe-fallback';
    let model = 'ByteMed Clinical Scribe v1';
    let fallbackUsed = true;

    try {
      const systemPrompt = [
        'You are a clinical medical scribe assisting a licensed ByteMed physician drafting a patient response.',
        'Your output is strictly a DRAFT for physician review and editing before publishing.',
        'Include 4 clear sections: Clinical Impression, Recommended Steps, When to Seek In-Person Care, and Follow-up.',
        'Always honor disclosed patient allergies, chronic conditions, and active medications.',
        'Return strict JSON with keys:',
        '- draftResponse (string, well-structured, compassionate, ~160-240 words using headings Clinical Impression:, Recommended Steps:, When to Seek In-Person Care:, Follow-up:)',
        '- redFlagsChecklist (array of 3 concise red flag strings specific to this case)',
        '- differentialConsiderations (array of 2-3 concise possibilities)',
      ].join(' ');

      const userPrompt = [
        `Specialty: ${effectiveCategory}`,
        `Case Title: ${effectiveTitle}`,
        `Patient Description: ${effectiveDesc}`,
        obsList.length ? `Visual AI / Photo Notes: ${obsList.join(' | ')}` : '',
        allergies.length ? `Patient Known Allergies (CRITICAL): ${allergies.join(', ')}` : 'Allergies: None reported',
        conditions.length ? `Chronic Conditions: ${conditions.join(', ')}` : '',
        meds.length ? `Current Medications: ${meds.join(', ')}` : '',
        clinicalFocus ? `Doctor Emphasis Request: ${clinicalFocus}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const llmRes = await generateStructuredJson({
        systemPrompt,
        userPrompt,
        temperature: 0.25,
        maxTokens: 750,
        timeoutMs: 18000,
      });

      if (llmRes?.data && typeof llmRes.data.draftResponse === 'string' && llmRes.data.draftResponse.trim().length > 40) {
        draftPayload = {
          draftResponse: llmRes.data.draftResponse.trim(),
          redFlagsChecklist: Array.isArray(llmRes.data.redFlagsChecklist)
            ? llmRes.data.redFlagsChecklist.slice(0, 4).map(String)
            : [],
          differentialConsiderations: Array.isArray(llmRes.data.differentialConsiderations)
            ? llmRes.data.differentialConsiderations.slice(0, 4).map(String)
            : [],
        };
        provider = llmRes.provider;
        model = llmRes.model;
        fallbackUsed = false;
      }
    } catch (err) {
      console.warn('[Doctor Scribe LLM Fallback]:', err.message);
    }

    if (!draftPayload) {
      const safetyCautions = [];
      if (allergies.length) {
        safetyCautions.push(`Check cross-reactivity against reported allergies (${allergies.join(', ')}) before initiating any pharmacotherapy.`);
      }
      if (conditions.length) {
        safetyCautions.push(`Factor in history of ${conditions.join(', ')} when selecting symptomatic relief.`);
      }
      if (meds.length) {
        safetyCautions.push(`Screen for drug interactions with current medications (${meds.join(', ')}).`);
      }

      const redFlagBlock = triage.isEmergency
        ? 'Seek immediate emergency medical evaluation (call 108 / 112 or visit the nearest ER right away) — do not wait for outpatient follow-up.'
        : 'Seek immediate in-person evaluation (call 108 / 112 or visit an urgent clinic) if you develop severe worsening pain, persistent high fever (>101°F), shortness of breath, spreading redness/pus, dizziness, or allergic swelling.';

      const obsSummary = obsList.length
        ? `\nVisual Findings Context: ${obsList[0]}`
        : '';

      const fallbackDraft = [
        `Clinical Impression: Based on your described presentation (${effectiveTitle}) within ${effectiveCategory}, a focused differential evaluation is warranted rather than confirming a single cause remotely.${obsSummary}`,
        '',
        'Recommended Steps:',
        '1. Follow gentle supportive symptom care (hydration, rest, and avoiding known irritants/unprescribed combination creams).',
        safetyCautions.length
          ? `2. Safety Check: ${safetyCautions.join(' ')}`
          : '2. Track symptom onset, severity trend, and triggers over the next 24–48 hours.',
        '',
        `When to Seek In-Person Care:\n${redFlagBlock}`,
        '',
        'Follow-up:\nIf symptoms do not meaningfully improve within 48–72 hours, arrange an in-person physical examination or ByteMed live video consultation for targeted diagnostic testing.',
      ].join('\n');

      draftPayload = {
        draftResponse: fallbackDraft,
        redFlagsChecklist: triage.isEmergency
          ? ['Immediate ER evaluation (108 / 112)', 'Monitor vital signs & consciousness', 'Avoid driving yourself to emergency care']
          : ['Worsening pain or spreading lesions', 'High fever (>101°F) or systemic chills', 'Breathing difficulty or facial swelling'],
        differentialConsiderations: [
          `Primary ${effectiveCategory} evaluation`,
          'Secondary inflammatory vs infectious overlap',
        ],
      };
    }

    return res.json({
      ...draftPayload,
      allergyAlert,
      safetyApplied: {
        allergies,
        chronicConditions: conditions,
        currentMedications: meds,
      },
      provider,
      model,
      fallbackUsed,
    });
  } catch (error) {
    console.error('[Doctor AI Scribe Error]:', error);
    return res.status(500).json({ error: 'Unable to draft clinical response right now.' });
  }
});

module.exports = router;
