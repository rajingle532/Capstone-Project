import React from 'react';
import { 
  Heart, 
  Brain, 
  Smile, 
  Bone, 
  Stethoscope, 
  Activity, 
  Sparkles 
} from 'lucide-react';

const CATEGORY_MAP = {
  general: {
    label: 'General Medicine',
    colorClasses: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    icon: Stethoscope,
  },
  cardiology: {
    label: 'Cardiology',
    colorClasses: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
    icon: Heart,
  },
  dermatology: {
    label: 'Dermatology',
    colorClasses: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
    icon: Sparkles,
  },
  neurology: {
    label: 'Neurology',
    colorClasses: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
    icon: Brain,
  },
  pediatrics: {
    label: 'Pediatrics',
    colorClasses: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    icon: Smile,
  },
  orthopedics: {
    label: 'Orthopedics',
    colorClasses: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800',
    icon: Bone,
  },
};

const CategoryBadge = ({ category = 'General', size = 'sm', showIcon = true, className = '' }) => {
  const key = (category || 'General').toLowerCase().trim();
  const config = CATEGORY_MAP[key] || {
    label: category,
    colorClasses: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
    icon: Activity,
  };

  const IconComponent = config.icon;

  // Strict minimum 12px for accessibility
  const sizeStyles = {
    xs: 'text-xs px-2.5 py-1 gap-1.5',
    sm: 'text-xs sm:text-sm px-3 py-1 gap-1.5 font-medium',
    md: 'text-sm px-3.5 py-1.5 gap-2 font-medium',
  };

  return (
    <span
      className={`inline-flex items-center font-semibold rounded-full border tracking-wide transition-colors ${config.colorClasses} ${sizeStyles[size] || sizeStyles.sm} ${className}`}
    >
      {showIcon && <IconComponent className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      <span>{config.label}</span>
    </span>
  );
};

export default CategoryBadge;
