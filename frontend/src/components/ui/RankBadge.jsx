import React from 'react';
import { Award, Sparkles, CheckCircle2 } from 'lucide-react';

const RANK_METADATA = {
  1: { level: 1, label: 'Level 1', legacyLabel: 'Plus 1', symbol: '+', title: 'Entry Contributor', patientLabel: 'Verified Doctor (Level 1)' },
  2: { level: 2, label: 'Level 2', legacyLabel: 'Plus 2', symbol: '++', title: 'Active Contributor', patientLabel: 'Active Doctor (Level 2)' },
  3: { level: 3, label: 'Level 3', legacyLabel: 'Plus 3', symbol: '+++', title: 'Trusted Contributor', patientLabel: 'Trusted Specialist (Level 3)' },
  4: { level: 4, label: 'Level 4', legacyLabel: 'Plus 4', symbol: '++++', title: 'Senior Contributor', patientLabel: 'Senior Specialist (Level 4)' },
  5: { level: 5, label: 'Level 5', legacyLabel: 'Plus 5', symbol: '+++++', title: 'Expert Contributor', patientLabel: 'Expert Specialist (Level 5)' },
  6: { level: 6, label: 'Level 6', legacyLabel: 'Plus 6', symbol: '++++++', title: 'Distinguished Contributor', patientLabel: 'Distinguished Specialist (Level 6)' },
  7: { level: 7, label: 'Level 7', legacyLabel: 'Plus 7', symbol: '+++++++', title: 'Elite Contributor', patientLabel: 'Elite Specialist (Level 7)' },
  8: { level: 8, label: 'Level 8', legacyLabel: 'Plus 8', symbol: '++++++++', title: 'Master Contributor', patientLabel: 'Master Specialist (Level 8)' },
};

export const parseRankLevel = (rankString) => {
  if (!rankString) return 1;
  if (typeof rankString === 'number') return Math.max(1, Math.min(8, rankString));
  
  // Extract number from "Plus 3" or count '+' symbols
  const match = rankString.match(/plus\s*(\d)/i);
  if (match) return parseInt(match[1], 10);
  
  const plusCount = (rankString.match(/\+/g) || []).length;
  if (plusCount > 0) return Math.min(8, plusCount);

  return 1;
};

const RankBadge = ({ 
  rank = 'Plus 1 (+)', 
  size = 'sm', 
  showTitle = false, 
  patientFriendly = true,
  className = '' 
}) => {
  const level = parseRankLevel(rank);
  const data = RANK_METADATA[level] || RANK_METADATA[1];

  // Minimum font size is strictly 12px (text-xs) to guarantee accessibility
  const sizeClasses = {
    xs: 'text-xs px-2.5 py-1 gap-1.5',
    sm: 'text-xs sm:text-sm px-3 py-1.5 gap-2',
    md: 'text-sm px-3.5 py-2 gap-2 font-medium',
    lg: 'text-base px-4 py-2.5 gap-2.5 font-semibold',
  };

  const badgeThemeClasses = {
    1: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    2: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    3: 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800',
    4: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
    5: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
    6: 'bg-violet-100 text-violet-900 border-violet-300 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-700',
    7: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800',
    8: 'bg-gradient-to-r from-amber-100 via-yellow-100 to-amber-50 text-amber-900 border-amber-300 shadow-xs dark:from-amber-950/60 dark:to-yellow-950/40 dark:text-amber-200 dark:border-amber-700',
  };

  const displayText = patientFriendly 
    ? (data.title || data.patientLabel)
    : `${data.legacyLabel} (${data.symbol})`;

  return (
    <span
      role="status"
      title={`Doctor Experience: Tier ${level} of 8 (${data.title}) — Peer reviewed clinical contributor`}
      className={`inline-flex items-center font-medium rounded-xl border transition-all duration-200 select-none ${badgeThemeClasses[level] || badgeThemeClasses[1]} ${sizeClasses[size] || sizeClasses.sm} ${className}`}
    >
      {level === 8 ? (
        <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
      ) : (
        <Award className="w-4 h-4 opacity-90 shrink-0" aria-hidden="true" />
      )}
      <span className="font-semibold">{displayText}</span>
      <span className="text-xs opacity-75 font-mono">
        (Tier {level}/8)
      </span>
      {showTitle && !patientFriendly && (
        <span className="opacity-80 font-sans border-l border-current pl-1.5 ml-0.5">
          {data.title}
        </span>
      )}
    </span>
  );
};

export default RankBadge;
