import React, { useState, useEffect } from 'react';
import { Sparkles, X, Brain } from 'lucide-react';

const STEPS = [
  'Checking photo quality',
  'Analyzing the image',
  'Preparing your report'
];

export const ScanProgress = ({ photo, onCancel }) => {
  const [currentStepIndex, setCurrentStepIndex] = useState(0);

  useEffect(() => {
    const timer1 = setTimeout(() => setCurrentStepIndex(1), 1000);
    const timer2 = setTimeout(() => setCurrentStepIndex(2), 2100);
    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
    };
  }, []);

  return (
    <div 
      className="p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm space-y-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="relative mx-auto w-36 h-36 rounded-2xl overflow-hidden bg-slate-900 border-2 border-purple-200 shadow-md">
        {photo?.previewUrl && (
          <img
            src={photo.previewUrl}
            alt="Scanning uploaded photo"
            className="w-full h-full object-cover opacity-80"
          />
        )}

        {/* Laser Scanning Animation Bar (Disabled under prefers-reduced-motion via CSS) */}
        <div 
          className="absolute inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#5B2BE0] to-transparent shadow-[0_0_12px_#5B2BE0] animate-scan motion-reduce:hidden" 
          aria-hidden="true"
        />

        {/* Pulsing Center Icon */}
        <div className="absolute inset-0 flex items-center justify-center bg-black/20 backdrop-blur-[1px]">
          <div className="w-10 h-10 rounded-full bg-white/90 text-[#5B2BE0] flex items-center justify-center shadow-lg animate-pulse motion-reduce:animate-none">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Stepped Honest Labels */}
      <div className="space-y-3 max-w-sm mx-auto">
        <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center justify-center space-x-2">
          <Brain className="w-5 h-5 text-[#5B2BE0] animate-pulse" />
          <span>{STEPS[currentStepIndex]}...</span>
        </h3>

        {/* Visual Stepper */}
        <div className="grid grid-cols-3 gap-2">
          {STEPS.map((step, idx) => {
            const isCompleted = idx < currentStepIndex;
            const isCurrent = idx === currentStepIndex;

            return (
              <div key={idx} className="space-y-1">
                <div 
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    isCompleted || isCurrent ? 'bg-[#5B2BE0]' : 'bg-slate-200'
                  }`} 
                />
                <span className={`text-[11px] block truncate ${
                  isCurrent ? 'font-bold text-[#5B2BE0]' : 'text-slate-400'
                }`}>
                  {step}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Cancel Button */}
      <div className="pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-1.5 mx-auto"
        >
          <X className="w-4 h-4" />
          <span>Cancel Analysis</span>
        </button>
      </div>
    </div>
  );
};

export default ScanProgress;
