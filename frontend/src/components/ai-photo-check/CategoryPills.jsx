import React from 'react';
import { Sparkles, Info } from 'lucide-react';

const CATEGORIES = [
  { id: 'Skin', label: 'Skin', enabled: true },
  { id: 'Mouth', label: 'Mouth', enabled: false, reason: 'Coming soon, send to a doctor instead' },
  { id: 'Eye', label: 'Eye', enabled: false, reason: 'Coming soon, send to a doctor instead' },
  { id: 'Wound', label: 'Wound / Other', enabled: false, reason: 'Coming soon, send to a doctor instead' },
];

export const CategoryPills = ({ selected = 'Skin', onSelect, disabled }) => {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
        Condition Type
      </label>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Condition Category">
        {CATEGORIES.map((cat) => {
          const isSelected = selected === cat.id;

          if (!cat.enabled) {
            return (
              <div key={cat.id} className="relative group">
                <button
                  type="button"
                  disabled
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 text-slate-400 border border-slate-200 text-xs sm:text-sm font-medium cursor-not-allowed flex items-center space-x-1.5 opacity-60"
                  aria-label={`${cat.label} - ${cat.reason}`}
                >
                  <span>{cat.label}</span>
                  <span className="text-[10px] font-semibold bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded-full">
                    Soon
                  </span>
                </button>
                {/* Tooltip */}
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 hidden group-hover:flex flex-col items-center z-30 pointer-events-none">
                  <div className="bg-slate-900 text-white text-xs rounded-lg py-1 px-2.5 shadow-md whitespace-nowrap">
                    {cat.reason}
                  </div>
                  <div className="w-2 h-2 bg-slate-900 rotate-45 -mt-1" />
                </div>
              </div>
            );
          }

          return (
            <button
              key={cat.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(cat.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                isSelected
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
              }`}
              role="radio"
              aria-checked={isSelected}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default CategoryPills;
