import React from 'react';
import { AlertTriangle, PhoneCall, Hospital, ExternalLink } from 'lucide-react';

export const EmergencyBanner = () => {
  return (
    <div 
      role="alert"
      className="p-4 sm:p-5 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-950 space-y-3 shadow-xs animate-in fade-in duration-200"
    >
      <div className="flex items-start space-x-3">
        <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="space-y-1">
          <h4 className="text-sm sm:text-base font-extrabold text-rose-950">
            Immediate In-Person Medical Attention Recommended
          </h4>
          <p className="text-xs sm:text-sm text-rose-900 leading-relaxed">
            The visual signs in this photograph suggest an acute or spreading condition. Please do not wait for an online doctor reply — have this examined by a healthcare provider in person.
          </p>
        </div>
      </div>

      <div className="flex items-center space-x-3 flex-wrap gap-y-2 pt-1">
        <a
          href="tel:112"
          className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-bold transition flex items-center space-x-2 shadow-xs cursor-pointer"
        >
          <PhoneCall className="w-4 h-4" />
          <span>Call 112 (Emergency)</span>
        </a>

        <a
          href="https://www.google.com/maps/search/nearest+hospital+emergency+room"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-rose-100/60 border border-rose-300 text-rose-900 text-xs sm:text-sm font-bold transition flex items-center space-x-2 cursor-pointer"
        >
          <Hospital className="w-4 h-4 text-rose-700" />
          <span>Find Nearest Hospital / Clinic</span>
          <ExternalLink className="w-3.5 h-3.5 text-rose-500" />
        </a>
      </div>
    </div>
  );
};

export default EmergencyBanner;
