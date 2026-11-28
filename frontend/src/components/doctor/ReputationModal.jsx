import React, { useState } from 'react';
import { Award, RefreshCw, Sparkles, TrendingUp } from 'lucide-react';
import api from '../../api';
import { useToast } from '../../context/ToastContext';
import { Modal, RankBadge, Button } from '../ui';

const FALLBACK_TIERS = [
  { rank: 1, name: 'Plus 1 (+)', description: 'Entry contribution tier upon credential verification.' },
  { rank: 2, name: 'Plus 2 (++)', description: 'Early sustained helpful contributions.' },
  { rank: 3, name: 'Plus 3 (+++)', description: 'Established contributor with consistent community feedback.' },
  { rank: 4, name: 'Plus 4 (++++)', description: 'Trusted contributor with high response quality score.' },
  { rank: 5, name: 'Plus 5 (+++++)', description: 'Senior contributor active across specialty consultations.' },
  { rank: 6, name: 'Plus 6 (++++++)', description: 'Expert contributor with peer review audit recognition.' },
  { rank: 7, name: 'Plus 7 (+++++++)', description: 'Distinguished physician with exemplary rating marks.' },
  { rank: 8, name: 'Plus 8 (++++++++)', description: 'ByteMed Master Contributor (Highest Platform Rank).' }
];

const ReputationModal = ({
  isOpen,
  onClose,
  doctorId,
  currentRankLevel,
  reputationData,
  onRecalculated
}) => {
  const toast = useToast();
  const [recalculating, setRecalculating] = useState(false);

  const ranking = reputationData?.ranking;
  const docMetrics = reputationData?.doctor;
  const tiers = reputationData?.formulaExplainer?.allRanks || FALLBACK_TIERS;
  const components = reputationData?.formulaExplainer?.components || [];
  const recentContributions = reputationData?.recentContributions || [];

  const handleRecalculate = async () => {
    if (!doctorId) return;
    setRecalculating(true);
    try {
      await api.post(`/reputation/recalculate/${doctorId}`);
      toast.success('Reputation score synced cleanly from immutable ledger.');
      if (onRecalculated) await onRecalculated();
    } catch {
      toast.error('Could not recalculate reputation');
    } finally {
      setRecalculating(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="ByteMed Plus-Rank & Contribution Ledger"
      subtitle="Byte = 8 Bits → 8 Contribution Tiers (Plus 1 through Plus 8 Master)"
      variant="light"
      size="lg"
    >
      <div className="space-y-5">
        <div className="p-3.5 rounded-xl bg-purple-50 border border-purple-200 text-xs text-slate-700 leading-relaxed">
          <strong className="text-[#5B2BE0]">Architecture Boundary Rule:</strong> A high Plus rank reflects verified contribution history, peer endorsements, and patient helpfulness ratings. It measures community trust and never replaces formal medical licensure.
        </div>

        {/* Live Progress to Next Rank */}
        {docMetrics && ranking && (
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#160B3B] to-[#5B2BE0] text-white space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs text-purple-200 font-medium">Current Ledger Total</div>
                <div className="text-2xl font-extrabold tabular-nums">
                  {docMetrics.totalReputationScore ?? 100} pts
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-purple-200 font-medium">
                  {ranking.nextRank ? `Next Tier: ${ranking.nextRank.name}` : 'Maximum Rank Reached'}
                </div>
                <div className="text-sm font-bold text-emerald-300">
                  {ranking.nextRank
                    ? `${ranking.pointsNeeded} pts remaining (${ranking.progressPercent}%)`
                    : 'Plus 8 Master Achieved'}
                </div>
              </div>
            </div>

            <div className="h-2.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-300"
                style={{ width: `${ranking.progressPercent ?? 100}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-purple-100">
              <span>AI Avg Score: <strong>{docMetrics.averageAiScore || 90}%</strong></span>
              <span>Contributions: <strong>{docMetrics.contributionsCount || 0}</strong></span>
              <span>Live Sessions: <strong>{docMetrics.liveSessionsCount || 0}</strong></span>
            </div>
          </div>
        )}

        {/* Formula Components */}
        {components.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-[#5B2BE0]" />
              <span>Transparent Scoring Formula</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              {components.map((comp) => (
                <div key={comp.name} className="p-2.5 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs">
                  <div className="font-bold text-slate-900">{comp.name}</div>
                  <div className="text-slate-600 mt-0.5">{comp.points}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Immutable Ledger Entries */}
        {recentContributions.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Recent Immutable Ledger Activity</span>
              </div>
              <Button
                size="sm"
                variant="lightSecondary"
                isLoading={recalculating}
                onClick={handleRecalculate}
                icon={RefreshCw}
              >
                Sync Ledger
              </Button>
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {recentContributions.map((entry) => (
                <div
                  key={entry._id}
                  className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">
                      {entry.explanation || entry.contributionType}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {entry.contributionType} • {new Date(entry.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-bold shrink-0">
                    +{entry.pointsAwarded} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 8-Tier Progression Table */}
        <div className="space-y-2">
          <div className="text-xs font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-[#5B2BE0]" />
            <span>8-Bit Rank Tiers</span>
          </div>
          <div className="space-y-1.5 text-xs">
            {tiers.map((tier) => (
              <div
                key={tier.rank}
                className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                  tier.rank === currentRankLevel
                    ? 'bg-purple-50 border-[#5B2BE0] ring-1 ring-[#5B2BE0]/30'
                    : 'bg-[#F8F9FE] border-slate-200 text-slate-600'
                }`}
              >
                <div className="flex items-center space-x-2.5 min-w-0">
                  <RankBadge rank={tier.name} size="xs" patientFriendly={false} />
                  <span className="text-xs text-slate-700">{tier.description}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {tier.minScore != null && (
                    <span className="font-mono text-[11px] text-slate-500">{tier.minScore}+ pts</span>
                  )}
                  {tier.rank === currentRankLevel && (
                    <span className="text-[11px] font-extrabold text-[#5B2BE0] uppercase tracking-wider">
                      Current Rank
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default ReputationModal;
