import React from 'react';
import { AlertTriangle, PhoneCall, ExternalLink, ShieldAlert } from 'lucide-react';

const TriageAlert = ({ 
  isEmergency = false, 
  confidenceScore = 0.92, 
  matchedKeywords = [],
  compact = false,
  className = '' 
}) => {
  if (!isEmergency && (!matchedKeywords || matchedKeywords.length === 0)) {
    return null;
  }

  const confidencePercent = Math.round((confidenceScore || 0.9) * 100);

  if (compact) {
    return (
      <div 
        role="alert"
        className={`p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 shadow-xs dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200 ${className}`}
      >
        <div className="flex items-center space-x-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 animate-bounce" aria-hidden="true" />
          <span className="font-bold truncate">Urgent Medical Triage Flag</span>
        </div>
        <span className="font-mono text-xs bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 px-2.5 py-1 rounded-md border border-rose-200 dark:border-rose-700 font-semibold shrink-0">
          High Priority ({confidencePercent}%)
        </span>
      </div>
    );
  }

  return (
    <div 
      role="alert"
      className={`p-4 sm:p-5 rounded-2xl bg-rose-50/95 border-2 border-rose-300 shadow-md text-slate-900 space-y-3 dark:bg-rose-950/50 dark:border-rose-800 dark:text-rose-100 ${className}`}
    >
      <div className="flex items-start gap-3.5">
        <div className="w-9 h-9 rounded-xl bg-rose-100 border border-rose-300 flex items-center justify-center shrink-0 mt-0.5 text-rose-600 dark:bg-rose-900/60 dark:border-rose-700 dark:text-rose-300">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 animate-pulse" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-extrabold text-sm sm:text-base text-rose-950 dark:text-rose-100 tracking-tight">
              Emergency Medical Warning
            </h4>
            <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 dark:bg-rose-900/60 dark:text-rose-200 dark:border-rose-700">
              Immediate Triage Suggested
            </span>
          </div>
          <p className="text-xs sm:text-sm text-rose-900 dark:text-rose-200 mt-1 leading-relaxed">
            The symptoms or keywords described suggest a possible acute emergency. ByteMed provides educational guidance and is not an emergency response service. <strong>Do not wait or delay in-person emergency care!</strong>
          </p>
        </div>
      </div>

      {matchedKeywords && matchedKeywords.length > 0 && (
        <div className="flex items-center space-x-2 text-xs text-rose-800 dark:text-rose-300 pl-0 sm:pl-12 flex-wrap gap-y-1">
          <span className="font-semibold shrink-0">Detected urgent symptoms:</span>
          <div className="flex flex-wrap gap-1.5">
            {matchedKeywords.map((kw, i) => (
              <span key={i} className="px-2.5 py-0.5 rounded-md bg-white dark:bg-rose-900/80 border border-rose-200 dark:border-rose-700 font-mono text-rose-900 dark:text-rose-100 text-xs font-semibold">
                {kw}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Emergency Immediate Action Bar */}
      <div className="pt-1 sm:pl-12 flex flex-wrap items-center gap-3">
        <a
          href="tel:911"
          className="inline-flex items-center justify-center space-x-2 min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold shadow-sm transition active:scale-98 focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:outline-none"
        >
          <PhoneCall className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Call 911 / 112 (Emergency Services)</span>
        </a>
        <a
          href="https://www.google.com/maps/search/nearest+hospital+emergency+room"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center space-x-2 min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold border border-slate-300 shadow-2xs transition dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-700 focus-visible:ring-2 focus-visible:ring-[#5B2BE0] focus-visible:outline-none"
        >
          <ExternalLink className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
          <span>Locate Nearest Emergency Room (ER)</span>
        </a>
      </div>
    </div>
  );
};

export default TriageAlert;
