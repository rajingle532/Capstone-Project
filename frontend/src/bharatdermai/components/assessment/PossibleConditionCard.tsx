import React from 'react';
import { Info, Check } from 'lucide-react';
import { PossibleCondition } from '../../types/assessment';
import { useLanguage } from '../../context/languageContextStore';

interface PossibleConditionCardProps {
  condition: PossibleCondition;
}

export const PossibleConditionCard: React.FC<PossibleConditionCardProps> = ({ condition }) => {
  const { lang } = useLanguage();

  return (
    <div className="bg-white rounded-2xl border border-purple-100/90 shadow-xs p-5 space-y-3.5 hover:border-purple-300 transition-colors">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          {condition.isDemo ? (
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold tracking-wide mb-1.5">
              DEMO DATA
            </span>
          ) : (
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-purple-100 text-[#5B2BE0] border border-purple-200 text-[11px] font-bold tracking-wide mb-1.5">
              PYTORCH SWIN-CBM AI
            </span>
          )}
          <h4 className="text-base sm:text-lg font-bold text-slate-900">
            {lang === 'hi' ? condition.nameHi : condition.name}
          </h4>
        </div>

        {condition.confidenceLabel && (
          <span className="px-3 py-1 rounded-full bg-purple-50 border border-purple-200 text-xs font-semibold text-[#5B2BE0]">
            {condition.confidenceLabel}
          </span>
        )}
      </div>

      <p className="text-sm text-slate-700 leading-relaxed">
        {lang === 'hi' ? condition.shortExplanationHi : condition.shortExplanation}
      </p>

      {condition.commonCharacteristics.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
            {lang === 'hi' ? 'सामान्य दिखाई देने वाले लक्षण:' : 'Common Visible Characteristics:'}
          </span>
          <ul className="space-y-1">
            {condition.commonCharacteristics.map((item, idx) => (
              <li key={idx} className="flex items-start space-x-2 text-xs sm:text-sm text-slate-700">
                <Check className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="pt-2 border-t border-slate-100 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-500">
        <span className="inline-flex items-center space-x-1.5 font-medium text-slate-800">
          <Info className="w-3.5 h-3.5 text-amber-600" />
          <span>
            {lang === 'hi'
              ? 'यह पुष्ट चिकित्सीय निदान नहीं है।'
              : 'Not a confirmed diagnosis.'}
          </span>
        </span>
        {condition.confidenceScoreText && <span>{condition.confidenceScoreText}</span>}
      </div>
    </div>
  );
};

export default PossibleConditionCard;
