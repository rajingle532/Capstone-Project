import React, { useState } from 'react';
import { Info, X } from 'lucide-react';

export const AiDisclaimer = () => {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700 flex items-start justify-between gap-3">
      <div className="flex items-start space-x-2 min-w-0">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          <strong>AI Clinical Disclaimer:</strong> AI photo check gives general guidance only. It does not replace a doctor's examination, physical palpation, or diagnostic biopsy.
        </p>
      </div>

      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="text-slate-400 hover:text-slate-600 p-1 rounded-md transition cursor-pointer"
        aria-label="Dismiss disclaimer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export default AiDisclaimer;
