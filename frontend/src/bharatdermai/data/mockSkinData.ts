import {
  AssessmentResult,
  PossibleCondition,
  SkinAbnormality,
  SkinKnowledgeCategory,
} from '../types/assessment';

export const DEMO_CONDITIONS_STANDARD: PossibleCondition[] = [
  {
    id: 'cond-psoriasis',
    name: 'Possible Psoriasis',
    nameHi: 'संभावित सोरायसिस (Psoriasis)',
    shortExplanation:
      'A chronic, non-contagious immune-mediated skin condition that speeds up skin cell turnover, leading to raised plaques. On Indian skin tones, plaques often appear dark brown, violaceous, or slate-grey rather than bright pink.',
    shortExplanationHi:
      'यह एक गैर-संक्रामक त्वचा स्थिति है जिसमें त्वचा की कोशिकाएं तेजी से बनती हैं और उभरे हुए धब्बे (plaques) बन जाते हैं। भारतीय त्वचा पर ये गहरे भूरे या बैंगनी रंग के दिख सकते हैं।',
    confidenceLabel: 'Moderate Signal',
    confidenceScoreText: 'DEMO Score: Pattern similarity observed',
    commonCharacteristics: [
      'Well-defined raised plaques with silvery-white or greyish scales',
      'Commonly affects elbows, knees, scalp, and lower back',
      'May cause mild to moderate itching or dryness',
    ],
    isDemo: true,
  },
  {
    id: 'cond-eczema',
    name: 'Possible Eczema',
    nameHi: 'संभावित एक्जिमा (Eczema)',
    shortExplanation:
      'An inflammatory skin condition (atopic dermatitis) that weakens the skin moisture barrier, causing dry, itchy, inflamed patches. Post-inflammatory hyperpigmentation is common in Indian skin.',
    shortExplanationHi:
      'यह त्वचा की सूजन से जुड़ी स्थिति है जिससे त्वचा रूखी, खुजलीदार और संवेदनशील हो जाती है। भारतीय त्वचा में ठीक होने के बाद काले निशान (pigmentation) दिख सकते हैं।',
    confidenceLabel: 'Moderate Signal',
    confidenceScoreText: 'DEMO Score: Secondary visual match',
    commonCharacteristics: [
      'Dry, rough, itchy patches with subtle hyperpigmentation',
      'Often visible in skin folds (inner elbows, behind knees, neck)',
      'Skin may thicken (lichenification) with repeated scratching',
    ],
    isDemo: true,
  },
  {
    id: 'cond-contact-dermatitis',
    name: 'Possible Contact Dermatitis',
    nameHi: 'संभावित कॉन्टैक्ट डर्मेटाइटिस (एलर्जी प्रतिक्रिया)',
    shortExplanation:
      'A localized skin reaction triggered by direct contact with an allergen or irritant such as soaps, fragrances, metals (nickel), topical creams, or plants.',
    shortExplanationHi:
      'किसी साबुन, इत्र, धातु, केमिकल या पौधे के संपर्क में आने से होने वाली स्थानीय एलर्जी या जलन की प्रतिक्रिया।',
    confidenceLabel: 'Low Signal',
    confidenceScoreText: 'DEMO Score: Differential possibility',
    commonCharacteristics: [
      'Localized border matching area of irritant contact',
      'Mild swelling, itching, small bumps, or occasional tiny blisters',
      'Usually improves once the trigger substance is removed',
    ],
    isDemo: true,
  },
];

export const DEMO_ABNORMALITIES_STANDARD: SkinAbnormality[] = [
  {
    id: 'abn-redness',
    name: 'Redness',
    nameHi: 'लालिमा (Redness)',
    explanation: 'Subtle darkening or erythematous tone around patch borders (appears deeper brown/violet on darker skin).',
    status: 'Detected',
  },
  {
    id: 'abn-scaling',
    name: 'Scaling',
    nameHi: 'पपड़ी / सूखापन (Scaling)',
    explanation: 'Dry, flaky surface texture suggesting accelerated epidermal shedding.',
    status: 'Detected',
  },
  {
    id: 'abn-discolouration',
    name: 'Skin discolouration',
    nameHi: 'त्वचा के रंग में बदलाव',
    explanation: 'Localized hyperpigmentation or uneven tone compared to surrounding healthy skin.',
    status: 'Detected',
  },
  {
    id: 'abn-swelling',
    name: 'Swelling',
    nameHi: 'सूजन (Swelling)',
    explanation: 'Mild localized elevation along the margin of the lesion.',
    status: 'Possible',
  },
  {
    id: 'abn-lesions',
    name: 'Lesions',
    nameHi: 'घाव या चकत्ते (Lesions)',
    explanation: 'Well-demarcated plaque formation visible within the central region.',
    status: 'Detected',
  },
  {
    id: 'abn-blisters',
    name: 'Blisters',
    nameHi: 'फफोले (Blisters)',
    explanation: 'No clear fluid-filled vesicles detected in the current photograph.',
    status: 'Not Observed',
  },
];

export const INITIAL_ASSESSMENT_HISTORY: AssessmentResult[] = [
  {
    id: 'BDA-2026-1042',
    createdAt: '2026-11-24T10:15:00.000Z',
    imageUrl: '',
    imageName: 'forearm_patch_sample.jpg',
    patientInfo: {
      ageGroup: 'Adult (18–45)',
      sex: 'Prefer not to say',
      location: 'Arms',
      duration: '1–2 weeks',
      isSpreading: 'no',
      hasItching: 'yes',
      hasPain: 'no',
      hasSwelling: 'no',
      hasRedness: 'yes',
      hasBurning: 'no',
      emergencyFlags: [],
    },
    status: 'Completed',
    isDemoData: true,
    isEmergencyOverride: false,
    emergencyReasons: [],
    imageQuality: 'Good',
    reliabilityStatus: 'Preliminary Demo Pattern Match',
    possibleConditions: DEMO_CONDITIONS_STANDARD,
    abnormalities: DEMO_ABNORMALITIES_STANDARD,
    recommendedNextSteps: [
      'Monitor changes in the affected area over the next 3–5 days.',
      'Avoid self-prescribing steroid creams or unverified OTC mixtures.',
      'Consult a qualified dermatologist for an accurate diagnosis.',
      'Seek urgent medical attention for serious or rapidly worsening symptoms.',
    ],
    disclaimer:
      'DEMO DATA: This AI-assisted preliminary assessment is for informational purposes only and is NOT a replacement for a professional dermatological examination.',
  },
  {
    id: 'BDA-2026-1039',
    createdAt: '2026-11-21T16:40:00.000Z',
    imageUrl: '',
    imageName: 'neck_lowlight_photo.webp',
    patientInfo: {
      ageGroup: 'Adult (18–45)',
      location: 'Neck',
      duration: '2–3 days',
      isSpreading: 'unsure',
      hasItching: 'yes',
      hasPain: 'no',
      hasSwelling: 'no',
      hasRedness: 'unsure',
      hasBurning: 'no',
      emergencyFlags: [],
    },
    status: 'Inconclusive',
    isDemoData: true,
    isEmergencyOverride: false,
    emergencyReasons: [],
    imageQuality: 'Unclear',
    reliabilityStatus: 'Unable to assess reliably',
    uncertaintyWarning:
      'Low ambient lighting and motion blur prevented reliable feature extraction. Please capture a sharper photo in natural daylight.',
    possibleConditions: [],
    abnormalities: DEMO_ABNORMALITIES_STANDARD.map((a) => ({ ...a, status: 'Not Observed' })),
    recommendedNextSteps: [
      'Retake the photograph in bright, natural daylight without camera filters.',
      'Ensure the affected skin area is clearly in focus before uploading.',
      'If symptoms persist or worsen, visit a nearby dermatologist.',
    ],
    disclaimer:
      'DEMO DATA: Unable to assess reliably due to image clarity. Never rely on inconclusive AI output for medical decisions.',
  },
];

export const SKIN_HEALTH_CATEGORIES: SkinKnowledgeCategory[] = [
  {
    slug: 'acne-inflammatory',
    title: 'Acne and Inflammatory Conditions',
    titleHi: 'मुंहासे और सूजन संबंधी स्थितियां',
    summary: 'Whiteheads, blackheads, papules, and post-acne marks common across adolescence and adulthood.',
    summaryHi: 'किशोरावस्था और वयस्कों में होने वाले मुंहासे, दाने और उनके बाद के गहरे निशान।',
    iconName: 'Sparkles',
    description:
      'Inflammatory acne occurs when hair follicles become clogged with oil (sebum) and dead skin cells, sometimes accompanied by localized bacterial growth. In Indian skin types, inflammation frequently leaves temporary dark spots known as post-inflammatory hyperpigmentation (PIH).',
    commonVisualSigns: [
      'Open or closed comedones (blackheads and whiteheads)',
      'Tender raised bumps (papules) or pus-filled spots (pustules)',
      'Darkened flat marks after lesions heal',
    ],
    whenToConsultDoctor: [
      'Deep, painful cysts or nodules under the skin',
      'Acne that is leaving permanent pitted scars or widespread dark marks',
      'No improvement after 6–8 weeks of gentle cleansing routines',
    ],
    indianSkinNote:
      'Avoid picking or squeezing pimples and avoid unprescribed fairness/steroid creams, which frequently trigger severe rebound breakouts and skin thinning.',
  },
  {
    slug: 'fungal-infections',
    title: 'Fungal Infections',
    titleHi: 'फंगल संक्रमण (दाद / खाज)',
    summary: 'Ringworm (Tinea), athlete’s foot, and humid-climate fungal rashes prevalent across India.',
    summaryHi: 'गर्मी और नमी में होने वाले दाद (Ringworm) और अन्य फंगल संक्रमण।',
    iconName: 'ShieldAlert',
    description:
      'Superficial fungal infections (dermatophytosis / Tinea) thrive in warm, humid Indian climates and sweat-prone skin folds. They affect the outer keratin layer of skin, nails, or scalp and are mildly contagious through shared towels or clothing.',
    commonVisualSigns: [
      'Ring-shaped (annular) patches with a raised, scaly outer border',
      'Intense itching, especially when sweating',
      'Darker central clearing or peeling skin between toes',
    ],
    whenToConsultDoctor: [
      'Rash spreads rapidly or covers multiple body regions',
      'Thickened, brittle nails or patchy hair loss on the scalp',
      'Previous misuse of OTC steroid combination creams ("ringworm creams" with clobetasol)',
    ],
    indianSkinNote:
      'India has seen widespread steroid-modified Tinea (Tinea incognito) from over-the-counter steroid creams. Always consult a doctor before applying medicated creams.',
  },
  {
    slug: 'bacterial-infections',
    title: 'Bacterial Infections',
    titleHi: 'बैक्टीरियल संक्रमण',
    summary: 'Impetigo, folliculitis, boils, and cellulitis requiring prompt clinical assessment.',
    summaryHi: 'फोड़े, रोमकूपों का संक्रमण और सेल्युलाइटिस जैसी बैक्टीरियल समस्याएं।',
    iconName: 'AlertCircle',
    description:
      'Bacterial skin infections enter through tiny breaks, insect bites, scratches, or hair follicles. While mild folliculitis may stay localized, deeper infections like cellulitis require timely oral or systemic medical therapy.',
    commonVisualSigns: [
      'Warm, tender, swollen skin with expanding redness or darkening',
      'Honey-colored crusts (common in impetigo) or pus-filled boils',
      'Localized tenderness when touched',
    ],
    whenToConsultDoctor: [
      'Redness spreads noticeably within hours',
      'Presence of fever, chills, or red streaks on the skin',
      'Severe throbbing pain or fluid/pus drainage',
    ],
    indianSkinNote:
      'Never squeeze boils or abscesses at home, as this can push bacteria deeper into the tissue.',
  },
  {
    slug: 'pigmentation-disorders',
    title: 'Pigmentation Disorders',
    titleHi: 'त्वचा के रंग (पिगमेंटेशन) विकार',
    summary: 'Melasma, vitiligo, sun-induced tanning, and post-inflammatory dark or light patches.',
    summaryHi: 'मेलास्मा (झाइयां), विटिलिगो (सफेद दाग) और रंग असमानता।',
    iconName: 'Sun',
    description:
      'Melanin-rich Indian skin responds strongly to ultraviolet rays, hormones, and skin inflammation. Pigmentation changes include hyperpigmentation (darker patches like melasma) and hypopigmentation/depigmentation (lighter or chalk-white patches like vitiligo).',
    commonVisualSigns: [
      'Symmetrical brown or grey-brown patches on cheeks, forehead, or upper lip (Melasma)',
      'Well-defined pale or milky-white patches (Vitiligo)',
      'Darkening left behind after healed rashes, burns, or insect bites',
    ],
    whenToConsultDoctor: [
      'Sudden appearance or expansion of pale/white patches',
      'Patches accompanied by loss of sensation (important to rule out treatable conditions like Hansen’s disease early)',
      'Any dark spot changing size, shape, or color rapidly',
    ],
    indianSkinNote:
      'Broad-spectrum sunscreen (SPF 30+) is one of the safest protective habits against worsening melasma and pigmentation in Indian sunlight.',
  },
  {
    slug: 'psoriasis-eczema',
    title: 'Psoriasis and Eczema',
    titleHi: 'सोरायसिस और एक्जिमा',
    summary: 'Chronic dry, scaly plaques and recurring itchy inflammatory skin patches.',
    summaryHi: 'लंबे समय तक रहने वाले सूखे, पपड़ीदार और खुजलीदार चकत्ते।',
    iconName: 'Layers',
    description:
      'Both psoriasis and eczema are non-contagious inflammatory conditions. Eczema causes a leaky skin barrier with intense itch, while psoriasis accelerates skin cell buildup into thick, well-bordered plaques.',
    commonVisualSigns: [
      'Thick, dry plaques with silvery or greyish scales (Psoriasis)',
      'Intensely itchy, dry, thickened skin folds (Eczema)',
      'Cracking or occasional pinpoint bleeding if scales are picked',
    ],
    whenToConsultDoctor: [
      'Joint stiffness or swelling along with scaly skin patches',
      'Sleep disruption due to constant itching',
      'Signs of secondary infection (yellow crusting, pus, fever)',
    ],
    indianSkinNote:
      'On medium to deep Indian skin tones, psoriasis and eczema rarely look bright red — they more often look purplish, slate-grey, or dark brown.',
  },
  {
    slug: 'skin-cancer-growths',
    title: 'Skin Cancer and Abnormal Growths',
    titleHi: 'असामान्य गांठें और त्वचा कैंसर की जांच',
    summary: 'Changing moles, non-healing sores, and pigmented spots checked using ABCDE signs.',
    summaryHi: 'बदलते मस्से, न भरने वाले घाव और असामान्य त्वचा वृद्धि की पहचान।',
    iconName: 'SearchCheck',
    description:
      'Although melanin offers partial UV protection, skin cancers (such as basal cell carcinoma, squamous cell carcinoma, and acral melanoma) still occur in Indian patients — frequently on sun-exposed areas, palms, soles, or under nails.',
    commonVisualSigns: [
      'Asymmetry, irregular Borders, multiple Colours, Diameter > 6mm, Evolving over time (ABCDE)',
      'A sore that repeatedly crusts, bleeds, and does not heal after 3–4 weeks',
      'New dark band under a fingernail or toenail, or dark spots on palms/soles',
    ],
    whenToConsultDoctor: [
      'Any mole or spot that bleeds, oozes, or changes shape/color',
      'Non-healing ulcer present for more than a month',
      'Rapidly growing firm lump on the skin',
    ],
    indianSkinNote:
      'Acral lentiginous melanoma (on palms, soles, and nail beds) is proportionally more important to monitor in Indian skin than sunburn-linked melanomas.',
  },
  {
    slug: 'burns-injuries',
    title: 'Burns and Physical Injuries',
    titleHi: 'जलने, कटने और शारीरिक चोट के घाव',
    summary: 'Thermal burns, scalds, abrasions, cuts, and slow-healing skin ulcers.',
    summaryHi: 'आग या गर्म पानी से जलना, कट, खरोंच और धीरे भरने वाले घाव।',
    iconName: 'Flame',
    description:
      'Physical skin trauma includes superficial to deep thermal/chemical burns, lacerations, friction blisters, and chronic ulcers (such as diabetic foot ulcers). Proper early cooling and sterile care prevent infection.',
    commonVisualSigns: [
      'Redness, peeling, or clear blistering after heat/chemical exposure',
      'Open skin breaks, bruising, or oozing tissue',
      'Charred, white, or numb areas in deep burns (medical emergency)',
    ],
    whenToConsultDoctor: [
      'Burns larger than the patient’s palm, or affecting face, hands, feet, or genitals',
      'Deep cuts with heavy bleeding or edges that do not stay closed',
      'Any foot wound in a person with diabetes',
    ],
    indianSkinNote:
      'For minor thermal burns, cool immediately under clean running tap water for 15–20 minutes. Never apply toothpaste, butter, ink, or turmeric directly onto fresh open burns.',
  },
  {
    slug: 'swelling-abnormalities',
    title: 'Skin Swelling and Visible Abnormalities',
    titleHi: 'त्वचा में सूजन, पित्ती और अन्य दृश्य लक्षण',
    summary: 'Hives (urticaria), localized angioedema, fluid-filled blisters, and acute allergic reactions.',
    summaryHi: 'पित्ती (Hives), सूजन, फफोले और अचानक होने वाली एलर्जी।',
    iconName: 'Activity',
    description:
      'Sudden skin swelling, raised welts (urticaria/hives), or unexplained blisters may arise from food allergies, medications, insect stings, or systemic inflammation. Sudden swelling near the face or throat requires emergency triage.',
    commonVisualSigns: [
      'Raised, itchy, migrating welts that appear and fade within hours (Hives)',
      'Puffy swelling around eyelids, lips, or extremities',
      'Tense fluid-filled bullae or grouped blisters',
    ],
    whenToConsultDoctor: [
      'EMERGENCY: Any swelling of lips, tongue, or throat, or difficulty breathing',
      'Blisters covering a large body area or inside the mouth/eyes',
      'Swelling triggered right after starting a new medicine',
    ],
    indianSkinNote:
      'If swelling affects your voice or breathing, skip online tools immediately and call emergency medical services (112 / 108).',
  },
];
