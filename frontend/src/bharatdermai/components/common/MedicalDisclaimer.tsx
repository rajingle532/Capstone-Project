import React from 'react';
import { AlertCircle } from 'lucide-react';
import { useLanguage } from '../../context/languageContextStore';

interface MedicalDisclaimerProps {
  compact?: boolean;
  customText?: string;
}

export const MedicalDisclaimer: React.FC<MedicalDisclaimerProps> = ({ compact = false, customText }) => {
  const { lang } = useLanguage();

  const defaultText =
    lang === 'hi'
      ? 'महत्वपूर्ण सूचना: ByteMed AI त्वचा जांच केवल एक प्रारंभिक सहायता उपकरण है। यह किसी योग्य त्वचा विशेषज्ञ (Dermatologist) की चिकित्सीय जांच या निदान का विकल्प नहीं है।'
      : 'Medical Disclaimer: ByteMed AI Skin Assessment is a preliminary triage aid and is NOT a replacement for a professional examination or diagnosis by a qualified dermatologist.';

  return (
    <div
      role="note"
      className={`rounded-xl bg-amber-50/90 border border-amber-300 text-amber-950 flex items-start space-x-3 ${
        compact ? 'p-3 text-xs' : 'p-4 text-sm'
      }`}
    >
      <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
      <p className="leading-relaxed">{customText || defaultText}</p>
    </div>
  );
};

export default MedicalDisclaimer;
