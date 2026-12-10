import React from 'react';
import { AlertTriangle, PhoneCall, Hospital, ExternalLink } from 'lucide-react';
import { useLanguage } from '../../context/languageContextStore';

interface EmergencySafetyAlertProps {
  reasons?: string[];
}

export const EmergencySafetyAlert: React.FC<EmergencySafetyAlertProps> = ({ reasons = [] }) => {
  const { lang } = useLanguage();

  return (
    <div
      role="alert"
      className="rounded-2xl bg-rose-50 border-2 border-rose-400 p-5 sm:p-6 text-rose-950 space-y-4 shadow-xs"
    >
      <div className="flex items-start space-x-3.5">
        <div className="w-11 h-11 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-base sm:text-lg font-extrabold text-rose-950">
            {lang === 'hi'
              ? 'तत्काल चिकित्सा सहायता की सलाह (Urgent Medical Attention)'
              : 'Urgent Medical Attention Recommended'}
          </h3>
          <p className="text-sm text-rose-900 leading-relaxed">
            {lang === 'hi'
              ? 'आपके द्वारा बताए गए गंभीर लक्षणों के लिए तुरंत डॉक्टर या नजदीकी अस्पताल के इमरजेंसी विभाग में जांच कराना आवश्यक है। कृपया ऑनलाइन AI परिणाम पर निर्भर न रहें।'
              : 'Based on the severe symptoms reported, ByteMed safety triage recommends seeking immediate in-person emergency care rather than relying on an AI skin check.'}
          </p>

          {reasons.length > 0 && (
            <div className="pt-1 flex flex-wrap gap-1.5">
              {reasons.map((r, i) => (
                <span
                  key={i}
                  className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-xs font-semibold text-rose-900"
                >
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <a
          href="tel:112"
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold inline-flex items-center space-x-2 shadow-xs transition"
        >
          <PhoneCall className="w-4 h-4" />
          <span>{lang === 'hi' ? '112 / 108 पर कॉल करें' : 'Call 112 / 108 (Emergency)'}</span>
        </a>

        <a
          href="https://www.google.com/maps/search/nearest+hospital+emergency+department"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-rose-100/60 border border-rose-300 text-rose-900 text-sm font-semibold inline-flex items-center space-x-2 transition"
        >
          <Hospital className="w-4 h-4" />
          <span>{lang === 'hi' ? 'नजदीकी अस्पताल खोजें' : 'Find Nearest Hospital'}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
};

export default EmergencySafetyAlert;
