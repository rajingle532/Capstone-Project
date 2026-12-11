import React from 'react';
import { AlertTriangle, PhoneCall, X } from 'lucide-react';

/**
 * Dismissible top medical emergency notice bar (always shown when red-flag symptoms are typed).
 */
const EmergencyBanner = ({ visible, emergencyNumber, isEmergencyTyping, onDismiss }) => {
  if (!visible) return null;

  return (
    <aside
      role="region"
      aria-label="Medical Emergency Notice"
      className="w-full bg-rose-50 border-b border-rose-200 text-rose-900 px-4 sm:px-6 lg:px-8 py-2.5 text-xs sm:text-sm font-medium z-50 transition-all duration-200"
    >
      <div className="max-w-[1780px] mx-auto flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-center space-x-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
          <p className="leading-snug">
            <strong className="text-rose-950 font-bold">Medical Emergency Notice:</strong> If
            you are experiencing chest pain, difficulty breathing, sudden severe bleeding, or
            slurred speech, call your local emergency service immediately.
          </p>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <a
            href={`tel:${emergencyNumber}`}
            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
            aria-label={`Call local emergency dispatch at ${emergencyNumber}`}
          >
            <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Call {emergencyNumber}</span>
          </a>

          {!isEmergencyTyping && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-1.5 rounded-md text-rose-700 hover:text-rose-900 hover:bg-rose-100 transition cursor-pointer"
              aria-label="Dismiss emergency notice for this session"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};

export default EmergencyBanner;
