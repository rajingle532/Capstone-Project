import React from 'react';
import { SkinAbnormality } from '../../types/assessment';
import { useLanguage } from '../../context/languageContextStore';

interface SkinAbnormalityCardProps {
  abnormality: SkinAbnormality;
}

export const SkinAbnormalityCard: React.FC<SkinAbnormalityCardProps> = ({ abnormality }) => {
  const { lang } = useLanguage();

  const statusStyles: Record<SkinAbnormality['status'], string> = {
    Detected: 'bg-purple-50 text-[#5B2BE0] border-purple-200',
    Possible: 'bg-amber-50 text-amber-800 border-amber-200',
    'Not Observed': 'bg-slate-100 text-slate-500 border-slate-200',
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200/80 p-4 space-y-2 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <h5 className="text-sm font-bold text-slate-900">
          {lang === 'hi' ? abnormality.nameHi : abnormality.name}
        </h5>
        <span
          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
            statusStyles[abnormality.status]
          }`}
        >
          {abnormality.status}
        </span>
      </div>
      <p className="text-xs text-slate-600 leading-relaxed">{abnormality.explanation}</p>
    </div>
  );
};

export default SkinAbnormalityCard;
