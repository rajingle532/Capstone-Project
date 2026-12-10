import React from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import {
  BodyLocation,
  PatientInformation,
  SymptomAnswer,
} from '../../types/assessment';
import { useLanguage } from '../../context/languageContextStore';
import EmergencySafetyAlert from '../common/EmergencySafetyAlert';

interface PatientInformationFormProps {
  value: PatientInformation;
  onChange: (next: PatientInformation) => void;
}

const BODY_LOCATIONS: BodyLocation[] = [
  'Face',
  'Neck',
  'Arms',
  'Hands',
  'Legs',
  'Feet',
  'Chest',
  'Back',
  'Scalp',
  'Other',
];

const EMERGENCY_SYMPTOMS = [
  {
    id: 'breathing',
    en: 'Difficulty breathing or swelling of the tongue/throat',
    hi: 'सांस लेने में कठिनाई या जीभ/गले में सूजन',
  },
  {
    id: 'fever_rash',
    en: 'Rapidly spreading redness with fever or chills',
    hi: 'बुखार या ठंड लगने के साथ तेजी से फैलती लालिमा',
  },
  {
    id: 'severe_pain',
    en: 'Severe pain or rapidly worsening skin damage',
    hi: 'तेज दर्द या तेजी से खराब होता त्वचा का घाव',
  },
  {
    id: 'burns_bleeding',
    en: 'Serious burns or uncontrolled bleeding',
    hi: 'गंभीर जलन या अनियंत्रित रक्तस्राव',
  },
];

export const PatientInformationForm: React.FC<PatientInformationFormProps> = ({
  value,
  onChange,
}) => {
  const { lang } = useLanguage();

  const updateField = <K extends keyof PatientInformation>(
    key: K,
    fieldVal: PatientInformation[K]
  ) => {
    onChange({ ...value, [key]: fieldVal });
  };

  const toggleEmergencyFlag = (label: string) => {
    const exists = value.emergencyFlags.includes(label);
    const updated = exists
      ? value.emergencyFlags.filter((f) => f !== label)
      : [...value.emergencyFlags, label];
    updateField('emergencyFlags', updated);
  };

  const symptomQuestions: Array<{
    key: keyof Pick<
      PatientInformation,
      'isSpreading' | 'hasItching' | 'hasPain' | 'hasSwelling' | 'hasRedness' | 'hasBurning'
    >;
    en: string;
    hi: string;
  }> = [
    { key: 'isSpreading', en: 'Is the condition spreading?', hi: 'क्या यह समस्या फैल रही है?' },
    { key: 'hasItching', en: 'Is there itching?', hi: 'क्या खुजली हो रही है?' },
    { key: 'hasPain', en: 'Is there pain?', hi: 'क्या दर्द हो रहा है?' },
    { key: 'hasSwelling', en: 'Is there swelling?', hi: 'क्या सूजन है?' },
    { key: 'hasRedness', en: 'Is there redness?', hi: 'क्या लालिमा दिखाई दे रही है?' },
    { key: 'hasBurning', en: 'Any burning sensation?', hi: 'क्या जलन महसूस हो रही है?' },
  ];

  const answerOptions: Array<{ val: SymptomAnswer; en: string; hi: string }> = [
    { val: 'yes', en: 'Yes', hi: 'हाँ' },
    { val: 'no', en: 'No', hi: 'नहीं' },
    { val: 'unsure', en: 'Not sure', hi: 'पता नहीं' },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {lang === 'hi' ? 'रोगी और लक्षणों की जानकारी (वैकल्पिक)' : 'Patient Context & Symptoms'}
          </h2>
          <span className="text-xs font-semibold text-[#5B2BE0] bg-purple-50 border border-purple-200 px-3 py-1 rounded-full">
            {lang === 'hi' ? 'सभी प्रश्न वैकल्पिक हैं' : 'All fields optional — skip if unsure'}
          </span>
        </div>
        <p className="text-sm text-slate-600">
          {lang === 'hi'
            ? 'कोई अनावश्यक व्यक्तिगत जानकारी नहीं मांगी जाती। आप किसी भी प्रश्न को छोड़ सकते हैं।'
            : 'Provide brief symptom context to accompany your assessment. We do not ask for unnecessary personal details.'}
        </p>
      </div>

      {/* Emergency Screening */}
      <div className="rounded-2xl border border-slate-200 bg-[#F8F9FE] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center space-x-2 text-sm font-bold text-slate-900">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>
              {lang === 'hi'
                ? 'त्वरित सुरक्षा जांच (यदि कोई गंभीर लक्षण हो तो चुनें)'
                : 'Quick Safety Check (Select only if present)'}
            </span>
          </div>
          <span className="text-xs text-slate-500">
            {lang === 'hi' ? 'सामान्य स्थिति में खाली छोड़ें' : 'Leave unchecked if none apply'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {EMERGENCY_SYMPTOMS.map((item) => {
            const label = lang === 'hi' ? item.hi : item.en;
            const checked = value.emergencyFlags.includes(item.en);
            return (
              <label
                key={item.id}
                className={`flex items-start space-x-2.5 p-3 rounded-xl border text-xs sm:text-sm cursor-pointer transition ${
                  checked
                    ? 'bg-rose-50 border-rose-400 text-rose-900 font-semibold'
                    : 'bg-white border-slate-200 text-slate-800 hover:border-purple-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleEmergencyFlag(item.en)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>

        {value.emergencyFlags.length > 0 && (
          <EmergencySafetyAlert reasons={value.emergencyFlags} />
        )}
      </div>

      {/* Basic Demographics & Duration */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label htmlFor="age-group" className="block text-xs font-bold text-slate-700 mb-1.5">
            {lang === 'hi' ? 'आयु वर्ग' : 'Age Group'}
          </label>
          <select
            id="age-group"
            value={value.ageGroup}
            onChange={(e) => updateField('ageGroup', e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          >
            <option value="">{lang === 'hi' ? 'चुनें (वैकल्पिक)...' : 'Select (optional)...'}</option>
            <option value="Child (0–12)">{lang === 'hi' ? 'बच्चा (0–12)' : 'Child (0–12)'}</option>
            <option value="Teen (13–17)">{lang === 'hi' ? 'किशोर (13–17)' : 'Teen (13–17)'}</option>
            <option value="Adult (18–45)">{lang === 'hi' ? 'वयस्क (18–45)' : 'Adult (18–45)'}</option>
            <option value="Middle Age (46–64)">{lang === 'hi' ? 'मध्य आयु (46–64)' : 'Middle Age (46–64)'}</option>
            <option value="Senior (65+)">{lang === 'hi' ? 'वरिष्ठ (65+)' : 'Senior (65+)'}</option>
          </select>
        </div>

        <div>
          <label htmlFor="sex-select" className="block text-xs font-bold text-slate-700 mb-1.5">
            {lang === 'hi' ? 'लिंग (वैकल्पिक)' : 'Sex (Optional)'}
          </label>
          <select
            id="sex-select"
            value={value.sex || ''}
            onChange={(e) => updateField('sex', e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          >
            <option value="">{lang === 'hi' ? 'बताना नहीं चाहते' : 'Prefer not to say'}</option>
            <option value="Female">{lang === 'hi' ? 'महिला' : 'Female'}</option>
            <option value="Male">{lang === 'hi' ? 'पुरुष' : 'Male'}</option>
            <option value="Other">{lang === 'hi' ? 'अन्य' : 'Other'}</option>
          </select>
        </div>

        <div>
          <label htmlFor="duration-select" className="block text-xs font-bold text-slate-700 mb-1.5">
            {lang === 'hi' ? 'यह समस्या कब से है?' : 'How long has it been present?'}
          </label>
          <select
            id="duration-select"
            value={value.duration}
            onChange={(e) => updateField('duration', e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          >
            <option value="">{lang === 'hi' ? 'अवधि चुनें...' : 'Select duration...'}</option>
            <option value="Less than 24 hours">{lang === 'hi' ? '24 घंटे से कम' : 'Less than 24 hours'}</option>
            <option value="2–6 days">{lang === 'hi' ? '2–6 दिन' : '2–6 days'}</option>
            <option value="1–2 weeks">{lang === 'hi' ? '1–2 सप्ताह' : '1–2 weeks'}</option>
            <option value="2–4 weeks">{lang === 'hi' ? '2–4 सप्ताह' : '2–4 weeks'}</option>
            <option value="More than a month">{lang === 'hi' ? '1 महीने से अधिक' : 'More than a month'}</option>
          </select>
        </div>
      </div>

      {/* Affected Body Location */}
      <div className="space-y-2">
        <label className="block text-xs font-bold text-slate-700">
          {lang === 'hi' ? 'प्रभावित शरीर का स्थान चुनें' : 'Affected Body Location'}
        </label>
        <div className="flex flex-wrap gap-2">
          {BODY_LOCATIONS.map((loc) => {
            const active = value.location === loc;
            return (
              <button
                key={loc}
                type="button"
                onClick={() => updateField('location', active ? '' : loc)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-[#5B2BE0] text-white border-[#5B2BE0]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:bg-purple-50/50'
                }`}
              >
                {loc}
              </button>
            );
          })}
        </div>
      </div>

      {/* Symptom Check Grid */}
      <div className="space-y-3">
        <label className="block text-xs font-bold text-slate-700">
          {lang === 'hi' ? 'संबंधित लक्षण (वैकल्पिक)' : 'Symptom Questions (Optional)'}
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {symptomQuestions.map((q) => (
            <div
              key={q.key}
              className="p-3.5 rounded-xl bg-[#F8F9FE] border border-slate-200/80 flex items-center justify-between gap-2"
            >
              <span className="text-xs sm:text-sm font-medium text-slate-800">
                {lang === 'hi' ? q.hi : q.en}
              </span>
              <div className="flex items-center space-x-1 shrink-0">
                {answerOptions.map((opt) => {
                  const selected = value[q.key] === opt.val;
                  return (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => updateField(q.key, selected ? '' : opt.val)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        selected
                          ? 'bg-[#5B2BE0] text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:text-[#5B2BE0]'
                      }`}
                    >
                      {lang === 'hi' ? opt.hi : opt.en}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center space-x-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-[#5B2BE0] shrink-0" />
        <span>
          {lang === 'hi'
            ? 'आप बिना किसी व्यक्तिगत पहचान के सुरक्षित रूप से अगले चरण पर जा सकते हैं।'
            : 'No name, phone number, or address is required to run an assessment.'}
        </span>
      </div>
    </div>
  );
};

export default PatientInformationForm;
