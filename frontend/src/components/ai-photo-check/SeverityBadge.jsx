import React from 'react';
import { CheckCircle2, Clock, AlertTriangle, HelpCircle } from 'lucide-react';

const SEVERITY_CONFIGS = {
  low: {
    label: 'Low concern. Monitor at home.',
    bgColor: 'bg-emerald-50',
    borderColor: 'border-emerald-200',
    textColor: 'text-emerald-900',
    iconColor: 'text-emerald-600',
    icon: CheckCircle2,
    badgeText: 'Low Triage Concern'
  },
  moderate: {
    label: 'See a doctor within 24 hours',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-300',
    textColor: 'text-amber-950',
    iconColor: 'text-amber-600',
    icon: Clock,
    badgeText: 'Moderate Triage Concern'
  },
  high: {
    label: 'See a doctor in person soon',
    bgColor: 'bg-rose-50',
    borderColor: 'border-rose-300',
    textColor: 'text-rose-950',
    iconColor: 'text-rose-600',
    icon: AlertTriangle,
    badgeText: 'Urgent Clinic Evaluation'
  },
  unable_to_assess: {
    label: "We couldn't assess this photo",
    bgColor: 'bg-slate-100',
    borderColor: 'border-slate-300',
    textColor: 'text-slate-900',
    iconColor: 'text-slate-500',
    icon: HelpCircle,
    badgeText: 'Photo Quality Inconclusive'
  }
};

export const SeverityBadge = ({ severity = 'low' }) => {
  const config = SEVERITY_CONFIGS[severity] || SEVERITY_CONFIGS.unable_to_assess;
  const IconComponent = config.icon;

  return (
    <div 
      className={`p-4 rounded-xl border-2 ${config.bgColor} ${config.borderColor} flex items-center space-x-3.5 shadow-2xs`}
      role="status"
    >
      <div className={`w-10 h-10 rounded-xl bg-white shadow-xs flex items-center justify-center shrink-0`}>
        <IconComponent className={`w-6 h-6 ${config.iconColor}`} aria-hidden="true" />
      </div>
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
          {config.badgeText}
        </span>
        <h4 className={`text-sm sm:text-base font-extrabold ${config.textColor}`}>
          {config.label}
        </h4>
      </div>
    </div>
  );
};

export default SeverityBadge;
