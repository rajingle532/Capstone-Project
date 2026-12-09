import React from 'react';
import { CheckCircle2, Loader2, X, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/languageContextStore';

interface AnalysisLoaderProps {
  imageUrl: string | null;
  currentStage: number; // 0 to 3
  onCancel: () => void;
}

const STAGES = [
  { en: 'Checking image quality.', hi: 'फोटो की गुणवत्ता जांची जा रही है।' },
  {
    en: 'Identifying visible skin abnormalities.',
    hi: 'दिखाई देने वाले त्वचा लक्षणों की पहचान की जा रही है।',
  },
  {
    en: 'Analyzing possible dermatological patterns.',
    hi: 'संभावित त्वचा पैटर्न का विश्लेषण किया जा रहा है।',
  },
  { en: 'Preparing your assessment.', hi: 'आपकी आकलन रिपोर्ट तैयार की जा रही है।' },
];

export const AnalysisLoader: React.FC<AnalysisLoaderProps> = ({
  imageUrl,
  currentStage,
  onCancel,
}) => {
  const { lang } = useLanguage();

  return (
    <div
      role="status"
      aria-live="polite"
      className="py-6 sm:py-10 flex flex-col items-center text-center space-y-6 max-w-xl mx-auto"
    >
      {/* Image with subtle animated scanning line */}
      <div className="relative w-52 h-52 sm:w-60 sm:h-60 rounded-2xl overflow-hidden bg-[#1E1050] border-2 border-purple-300 shadow-md">
        {imageUrl && (
          <img
            src={imageUrl}
            alt="Skin image under analysis"
            className="w-full h-full object-cover opacity-85"
          />
        )}

        <div
          className="absolute inset-x-0 h-1 bg-[#5B2BE0] shadow-[0_0_16px_#5B2BE0] animate-scan motion-reduce:hidden"
          aria-hidden="true"
        />

        <div className="absolute inset-3 border border-white/30 rounded-xl pointer-events-none" />
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl font-extrabold text-slate-900">
          {lang === 'hi' ? 'आपकी त्वचा की फोटो का विश्लेषण हो रहा है' : 'Analyzing Your Skin Image'}
        </h2>
        <p className="text-sm font-medium text-amber-700">
          {lang === 'hi'
            ? 'कृपया आकलन पूरा होने तक इस पेज को बंद न करें।'
            : 'Please do not close this page while the assessment is being processed.'}
        </p>
      </div>

      {/* 4 Animated Progress Stages */}
      <div className="w-full space-y-2.5 text-left">
        {STAGES.map((stage, idx) => {
          const completed = idx < currentStage;
          const active = idx === currentStage;
          return (
            <div
              key={idx}
              className={`p-3.5 rounded-xl border transition-all flex items-center space-x-3 ${
                active
                  ? 'bg-purple-50 border-[#5B2BE0] text-slate-900 font-semibold'
                  : completed
                  ? 'bg-white border-slate-200 text-slate-800'
                  : 'bg-[#F8F9FE] border-slate-200/60 text-slate-500'
              }`}
            >
              {completed ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : active ? (
                <Loader2 className="w-5 h-5 text-[#5B2BE0] animate-spin shrink-0" />
              ) : (
                <span className="w-5 h-5 rounded-full border-2 border-slate-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                  {idx + 1}
                </span>
              )}
              <span className="text-sm">{lang === 'hi' ? stage.hi : stage.en}</span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center space-x-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-[#5B2BE0]" />
        <span>
          {lang === 'hi'
            ? 'प्रोटोटाइप डेमो विश्लेषण चल रहा है (वास्तविक AI मॉडल बाद में जोड़ा जाएगा)'
            : 'Running prototype demo evaluation (labeled DEMO DATA)'}
        </span>
      </div>

      <button
        type="button"
        onClick={onCancel}
        className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 hover:bg-[#F8F9FE] text-slate-800 text-sm font-semibold inline-flex items-center space-x-1.5 cursor-pointer transition"
      >
        <X className="w-4 h-4" />
        <span>{lang === 'hi' ? 'रद्द करें' : 'Cancel Assessment'}</span>
      </button>
    </div>
  );
};

export default AnalysisLoader;
