import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Clock,
  Flag,
  History,
  Info,
  ShieldCheck,
} from 'lucide-react';
import api from '../../api';
import { getSocket } from '../../socket';
import { useToast } from '../../context/useToast';
import { Modal } from '../ui';
import ReportModal from '../ReportModal';

function parseStructuredAdvice(text) {
  if (!text) return { summary: '', steps: [], warning: '', note: '' };

  const lines = text.split('\n');
  let currentSection = 'summary';
  let summaryLines = [];
  const stepsLines = [];
  const warningLines = [];
  const noteLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^(?:Recommended Steps|Next Steps|Plan of Care|Suggested Actions|What you should do):?/i.test(trimmed)) {
      currentSection = 'steps';
      continue;
    }
    if (/^(?:When to Seek In-Person Care|Immediate Action Required|When to Seek Immediate Care|🚨 CRITICAL EMERGENCY ADVICE|Red Flags|Emergency Warning):?/i.test(trimmed)) {
      currentSection = 'warning';
      continue;
    }
    if (/^(?:Note|Medical Disclaimer|Important Note|Follow-up):?/i.test(trimmed)) {
      currentSection = 'note';
      continue;
    }

    if (currentSection === 'steps') {
      const cleanStep = trimmed.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '');
      if (cleanStep) stepsLines.push(cleanStep);
    } else if (currentSection === 'warning') {
      const cleanWarn = trimmed.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, '');
      if (cleanWarn) warningLines.push(cleanWarn);
    } else if (currentSection === 'note') {
      noteLines.push(trimmed);
    } else {
      summaryLines.push(trimmed);
    }
  }

  if (stepsLines.length === 0) {
    const retainedSummary = [];
    for (const l of summaryLines) {
      if (/^[-*•]\s+/.test(l) || /^\d+[.)]\s+/.test(l)) {
        stepsLines.push(l.replace(/^[-*•]\s+/, '').replace(/^\d+[.)]\s+/, ''));
      } else {
        retainedSummary.push(l);
      }
    }
    if (stepsLines.length > 0) {
      summaryLines = retainedSummary;
    }
  }

  return {
    summary: summaryLines.join(' '),
    steps: stepsLines,
    warning: warningLines.join(' '),
    note: noteLines.join(' '),
  };
}

/**
 * Structured physician responses list with live Socket.IO updates, star feedback, revision history, and reporting.
 */
const ResponsesSection = ({ queryId }) => {
  const [responses, setResponses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [versionModalData, setVersionModalData] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const toast = useToast();

  const fetchResponses = async () => {
    try {
      const { data } = await api.get(`/responses/query/${queryId}`);
      setResponses(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const syncResponses = async () => {
      try {
        const { data } = await api.get(`/responses/query/${queryId}`);
        if (active) setResponses(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    syncResponses();
    const socket = getSocket();
    const onResponseCreated = (payload) => {
      if (!payload?.queryId || payload.queryId === queryId) {
        syncResponses();
      }
    };
    socket.on('response:created', onResponseCreated);
    return () => {
      active = false;
      socket.off('response:created', onResponseCreated);
    };
  }, [queryId]);

  const handleRate = async (responseId, rating) => {
    try {
      await api.post(`/responses/${responseId}/rate`, { rating });
      toast.success(`Thank you! Submitted ${rating}-star feedback.`);
      fetchResponses();
    } catch {
      toast.error('Could not submit rating. Please try again.');
    }
  };

  if (loading) {
    return (
      <div className="text-xs text-slate-500 flex items-center space-x-2 py-2 animate-pulse">
        <div className="w-2 h-2 rounded-full bg-[#5B2BE0] animate-ping" />
        <span>Loading physician responses...</span>
      </div>
    );
  }

  if (responses.length === 0) {
    return (
      <div className="flex items-center space-x-2 text-xs text-slate-500 py-1 font-medium">
        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span>Awaiting doctor response. Board inquiries are typically reviewed within hours.</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 pt-1">
      <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
        <span>Physician Advice ({responses.length})</span>
      </div>

      {responses.map((r) => {
        const parsed = parseStructuredAdvice(r.currentContent || '');

        return (
          <div
            key={r._id}
            className="p-4 sm:p-5 rounded-xl bg-[#F8F9FE] border border-purple-100 space-y-3 text-xs sm:text-sm"
          >
            {/* Doctor Attribution */}
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center space-x-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-100 border border-purple-200 flex items-center justify-center font-bold text-[#5B2BE0] text-xs shadow-xs">
                  MD
                </div>
                <div>
                  <div className="flex items-center space-x-1.5">
                    <span className="font-bold text-slate-900">
                      Dr. {r.doctorId?.name || 'Physician'}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-xs text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      <ShieldCheck className="w-3 h-3 text-emerald-600" />
                      <span>Verified</span>
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {r.doctorId?.specialty || 'General Medicine'}
                  </div>
                </div>
              </div>

              {r.versions && r.versions.length > 1 && (
                <button
                  type="button"
                  onClick={() => setVersionModalData(r)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-purple-300 text-slate-600 hover:text-[#5B2BE0] text-xs font-semibold transition flex items-center space-x-1 cursor-pointer"
                >
                  <History className="w-3 h-3" />
                  <span>Version {r.versions.length}.0</span>
                </button>
              )}
            </div>

            {/* Structured Advice Body */}
            {(r.moderationStatus === 'FLAGGED' || r.aiEvaluation?.outcome === 'SAFETY_FLAG') && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="block">Automated Clinical Safety Review Notice</strong>
                  <span>
                    {r.aiEvaluation?.evaluationSummary ||
                      'This guidance was flagged by ByteMed AI safety evaluation and escalated to platform moderators.'}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-3 pt-1">
              {parsed.summary && (
                <div className="space-y-1">
                  <span className="font-bold text-slate-900 text-xs uppercase tracking-wider block">
                    Clinical Assessment:
                  </span>
                  <p className="text-slate-700 leading-relaxed bg-white p-3 rounded-lg border border-slate-200">
                    {parsed.summary}
                  </p>
                </div>
              )}

              {parsed.steps && parsed.steps.length > 0 && (
                <div className="space-y-1.5">
                  <span className="font-bold text-slate-900 text-xs uppercase tracking-wider block">
                    Recommended Steps:
                  </span>
                  <ul className="space-y-1.5">
                    {parsed.steps.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start space-x-2.5 p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-800 leading-relaxed"
                      >
                        <span className="flex h-5 w-5 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="flex-1 font-medium">{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {parsed.warning && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-1">
                  <div className="flex items-center space-x-1.5 font-bold text-xs text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>When to Seek Immediate In-Person Care:</span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed pl-5 font-medium">
                    {parsed.warning}
                  </p>
                </div>
              )}
            </div>

            {/* Medical Disclaimer */}
            <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200 text-xs text-slate-600 flex items-start space-x-1.5">
              <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Disclaimer:</strong> Physician responses are for triage and informational
                purposes and do not replace an in-person diagnostic examination.
              </p>
            </div>

            {/* Peer Physician Consensus / Endorsements */}
            {r.endorsements && r.endorsements.length > 0 && (
              <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-1.5 text-xs">
                <div className="font-bold text-emerald-900 flex items-center space-x-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Double-checked by {r.endorsements.length}{' '}
                    {r.endorsements.length === 1 ? 'peer physician' : 'peer physicians'}
                  </span>
                </div>
                <div className="space-y-1 pl-5">
                  {r.endorsements.map((end, endIdx) => (
                    <div key={end._id || endIdx} className="text-emerald-900">
                      <span className="font-semibold">
                        Dr. {end.doctorId?.name || 'Physician'}
                        {end.doctorId?.plusRank ? ` (${end.doctorId.plusRank})` : ''}
                      </span>
                      {end.note && <span className="text-emerald-800"> — &ldquo;{end.note}&rdquo;</span>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Rating Feedback + Report Action */}
            <div className="pt-1 flex items-center justify-between text-xs flex-wrap gap-2">
              {r.rating ? (
                <div className="flex items-center space-x-1.5 text-emerald-800 font-semibold">
                  <span className="text-amber-500">{'★'.repeat(r.rating)}</span>
                  <span>Rated ({r.rating}/5)</span>
                </div>
              ) : (
                <div className="flex items-center space-x-2">
                  <span className="text-slate-600 font-medium">Was this helpful?</span>
                  <div className="flex items-center space-x-1" role="group" aria-label="Rate doctor advice">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => handleRate(r._id, star)}
                        className="text-slate-300 hover:text-amber-500 text-base leading-none transition cursor-pointer"
                        title={`Rate ${star} star`}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() =>
                  setReportTarget({
                    targetType: 'RESPONSE',
                    targetId: r._id,
                    targetLabel: `Dr. ${r.doctorId?.name || 'Physician'}'s advice`
                  })
                }
                className="inline-flex items-center gap-1 text-slate-400 hover:text-rose-600 transition cursor-pointer text-xs font-medium"
                title="Report unsafe or inaccurate medical guidance"
              >
                <Flag className="w-3 h-3" />
                <span>Report</span>
              </button>
            </div>
          </div>
        );
      })}

      <ReportModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType}
        targetId={reportTarget?.targetId}
        targetLabel={reportTarget?.targetLabel}
      />

      {/* Revision Modal (Light Variant) */}
      {versionModalData && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setVersionModalData(null)}
          title="Advice Revision History"
          subtitle={`Dr. ${versionModalData.doctorId?.name || 'Physician'} — ${versionModalData.versions.length} revisions tracked`}
        >
          <div className="space-y-3 text-slate-800 text-xs sm:text-sm">
            <p className="text-slate-600 leading-relaxed">
              Any edits to a doctor&apos;s answer are recorded in an audit trail for clinical
              accountability.
            </p>

            <div className="space-y-2.5">
              {versionModalData.versions.map((ver, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                >
                  <div className="flex items-center justify-between font-semibold text-xs">
                    <span className="text-slate-900">
                      Version {idx + 1}.0 {idx === versionModalData.versions.length - 1 && '(Current)'}
                    </span>
                    <span className="text-slate-500 tabular-nums">
                      {new Date(ver.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-700 whitespace-pre-line bg-white p-2.5 rounded-lg border border-slate-200 text-xs leading-relaxed">
                    {ver.content}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default ResponsesSection;
