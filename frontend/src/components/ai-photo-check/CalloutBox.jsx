import React from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';

export const CalloutBox = ({ title = 'Get medical help right away if:', items = [] }) => {
  if (!items || items.length === 0) return null;

  return (
    <div 
      className="p-4 rounded-xl bg-amber-50/90 border border-amber-300 text-amber-950 space-y-2 shadow-2xs"
      role="region"
      aria-label="Critical warning indicators"
    >
      <div className="flex items-center space-x-2 font-bold text-xs sm:text-sm text-amber-900">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
        <span>{title}</span>
      </div>

      <ul className="space-y-1.5 pl-6 list-disc text-xs sm:text-sm text-amber-900 leading-relaxed font-medium">
        {items.map((item, idx) => (
          <li key={idx}>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default CalloutBox;
