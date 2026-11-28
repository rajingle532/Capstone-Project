import React, { useState } from 'react';
import { Stethoscope, HelpCircle, Check } from 'lucide-react';

const CONFIDENCE_LEVELS = {
  high: {
    label: 'High match',
    bars: 3,
    color: 'bg-emerald-500',
    desc: 'Visual features strongly align with documented clinical patterns.'
  },
  medium: {
    label: 'Moderate match',
    bars: 2,
    color: 'bg-amber-500',
    desc: 'Several features match, but variations or overlapping symptoms exist.'
  },
  low: {
    label: 'Possible match',
    bars: 1,
    color: 'bg-slate-400',
    desc: 'Fewer direct features match; alternative conditions must be considered.'
  }
};

export const ConditionList = ({ conditions = [] }) => {
  const [activeTooltip, setActiveTooltip] = useState(null);

  if (!conditions || conditions.length === 0) return null;

  const mostLikely = conditions[0];
  const others = conditions.slice(1);

  const renderConfidenceMeter = (confidence) => {
    const config = CONFIDENCE_LEVELS[confidence] || CONFIDENCE_LEVELS.low;

    return (
      <div className="relative flex items-center space-x-1.5">
        <div className="flex items-center space-x-0.5">
          {[1, 2, 3].map((bar) => (
            <span
              key={bar}
              className={`w-2.5 h-1.5 rounded-xs ${
                bar <= config.bars ? config.color : 'bg-slate-200'
              }`}
            />
          ))}
        </div>
        <span className="text-xs font-semibold text-slate-600">
          {config.label}
        </span>

        {/* Info button with tooltip */}
        <button
          type="button"
          onClick={() => setActiveTooltip(activeTooltip === confidence ? null : confidence)}
          className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
          title={config.desc}
          aria-label={`Confidence explanation: ${config.desc}`}
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
          What it could be (Differential possibilities):
        </span>

        {/* Most Likely Condition */}
        {mostLikely && (
          <div className="p-3.5 rounded-xl bg-purple-50/60 border border-purple-200 space-y-1">
            <span className="text-[11px] font-bold uppercase text-[#5B2BE0] tracking-wider block">
              Most Likely
            </span>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
              <h5 className="font-bold text-sm sm:text-base text-slate-900">
                Possible {mostLikely.name}
              </h5>
              {renderConfidenceMeter(mostLikely.confidence)}
            </div>
          </div>
        )}

        {/* Also Possible */}
        {others.length > 0 && (
          <div className="space-y-2 pt-1">
            <span className="text-[11px] font-bold uppercase text-slate-500 tracking-wider block">
              Also Possible
            </span>
            <div className="space-y-1.5">
              {others.map((cond, idx) => (
                <div 
                  key={idx}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs sm:text-sm"
                >
                  <span className="font-semibold text-slate-800">
                    Possible {cond.name}
                  </span>
                  {renderConfidenceMeter(cond.confidence)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Doctor Confirmation Line */}
      <div className="p-3 rounded-xl bg-slate-100 text-xs text-slate-600 flex items-center space-x-2">
        <Stethoscope className="w-4 h-4 text-[#5B2BE0] shrink-0" />
        <span>
          <strong>Not sure?</strong> A doctor can confirm the diagnosis with an examination or swab test.
        </span>
      </div>
    </div>
  );
};

export default ConditionList;
