import React, { useState } from 'react';
import { Video, Clock, FileText, RefreshCw, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '../ui';

function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '0m';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

const SessionsHistoryView = ({ sessions = [], loading, onRefresh }) => {
  const [filterStatus, setFilterStatus] = useState('ALL');

  const filtered = sessions.filter((s) => {
    if (filterStatus === 'COMPLETED') return s.status === 'COMPLETED';
    if (filterStatus === 'ENDED_OTHER') return s.status === 'CANCELLED' || s.status === 'TIMEOUT_EXPIRED';
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="rounded-2xl p-4 sm:p-5 border border-purple-200/75 bg-white shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Video className="w-5 h-5 text-[#5B2BE0]" />
            <span>Live Telehealth Consultation Log</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Recorded video consultations, durations, clinical notes, and recommendations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'ALL', label: `All (${sessions.length})` },
            { id: 'COMPLETED', label: `Completed (${sessions.filter((s) => s.status === 'COMPLETED').length})` },
            { id: 'ENDED_OTHER', label: 'Cancelled / Expired' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterStatus(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                filterStatus === tab.id
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-purple-50 hover:text-[#5B2BE0]'
              }`}
            >
              {tab.label}
            </button>
          ))}

          <Button size="sm" variant="lightSecondary" isLoading={loading} onClick={onRefresh} icon={RefreshCw}>
            Refresh
          </Button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl p-12 text-center border border-purple-200/70 bg-white text-slate-600 text-sm">
          No telehealth sessions match this filter yet.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {filtered.map((session) => {
            const isCompleted = session.status === 'COMPLETED';
            return (
              <div
                key={session._id}
                className="rounded-2xl p-5 border border-purple-200/75 bg-white shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-base text-slate-900">
                      {session.patientId?.name || 'AV Self-Check / Demo Session'}
                    </div>
                    <div className="text-xs text-slate-500 font-mono mt-0.5">
                      {new Date(session.startedAt).toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${
                      isCompleted
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {isCompleted ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                    <span>{session.status}</span>
                  </span>
                </div>

                <div className="flex items-center gap-4 text-xs text-slate-600 font-medium">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-[#5B2BE0]" />
                    <span>Duration: {formatDuration(session.durationSeconds)}</span>
                  </span>
                  {session.reconnectState && (
                    <span className="font-mono text-slate-500">Link: {session.reconnectState}</span>
                  )}
                </div>

                {(session.clinicalNotes || session.prescribedRecommendations) && (
                  <div className="p-3 rounded-xl bg-[#F8F9FE] border border-slate-200 space-y-1.5 text-xs">
                    {session.clinicalNotes && (
                      <div className="text-slate-700">
                        <strong className="text-slate-900 inline-flex items-center gap-1 mr-1">
                          <FileText className="w-3.5 h-3.5 text-[#5B2BE0]" />
                          Clinical Notes:
                        </strong>
                        {session.clinicalNotes}
                      </div>
                    )}
                    {session.prescribedRecommendations && (
                      <div className="text-slate-700">
                        <strong className="text-slate-900">Recommendations:</strong>{' '}
                        {session.prescribedRecommendations}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default SessionsHistoryView;
