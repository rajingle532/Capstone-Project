import React, { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Printer,
  Copy,
  Check,
  Clock,
  Stethoscope,
  ClipboardCheck,
  MessageSquare,
  Star,
  CheckCircle2,
  ShieldCheck,
  Video,
  Calendar,
} from 'lucide-react';
import Navbar from '../components/Navbar';
import { RankBadge, Modal, Button } from '../components/ui';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import api from '../api';

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(totalSeconds = 0) {
  const secs = Math.max(0, Number(totalSeconds) || 0);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
}

function buildPrintableRxHtml(session, patient) {
  const doctor = session.doctorId || {};
  const rxChatNotes = (session.chatMessages || []).filter((m) => m.messageType === 'RX_NOTE');
  const consultDate = new Date(session.endedAt || session.startedAt || Date.now()).toLocaleString('en-IN');

  const rxNotesHtml = rxChatNotes.length
    ? rxChatNotes
        .map(
          (m) => `
        <div style="background:#ECFDF5;border:1px solid #A7F3D0;border-radius:10px;padding:10px 14px;margin-bottom:8px;">
          <div style="font-size:11px;font-weight:700;color:#047857;text-transform:uppercase;margin-bottom:4px;">
            Live Rx Note &bull; ${escapeHtml(new Date(m.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}
          </div>
          <div style="font-size:13px;color:#0F172A;white-space:pre-wrap;line-height:1.5;">${escapeHtml(m.text)}</div>
        </div>`
        )
        .join('')
    : '<p style="color:#64748B;font-size:13px;">No additional in-call Rx chat notes logged.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>ByteMed E-Prescription & Clinical Summary</title>
  <style>
    @media print { .no-print { display: none !important; } body { padding: 0; background: #fff; } }
  </style>
</head>
<body style="font-family:Arial,sans-serif;background:#F8F9FE;color:#0F172A;padding:28px;max-width:820px;margin:0 auto;">
  <div class="no-print" style="display:flex;justify-content:flex-end;margin-bottom:14px;">
    <button onclick="window.print()" style="background:#5B2BE0;color:#fff;border:none;border-radius:8px;padding:10px 18px;font-weight:700;cursor:pointer;">Print / Save as PDF</button>
  </div>
  <div style="background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:28px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #5B2BE0;padding-bottom:16px;margin-bottom:18px;gap:16px;flex-wrap:wrap;">
      <div>
        <h1 style="margin:0;color:#1E1050;font-size:22px;">ByteMed Telehealth — Clinical Rx Summary</h1>
        <p style="margin:4px 0 0;color:#5B2BE0;font-size:13px;font-weight:700;">Dr. ${escapeHtml(doctor.name || 'ByteMed Physician')} (${escapeHtml(doctor.specialty || 'General Medicine')})</p>
        <p style="margin:2px 0 0;color:#64748B;font-size:12px;">${escapeHtml(doctor.credentials || 'Verified ByteMed Medical Practitioner')}</p>
      </div>
      <div style="text-align:right;font-size:12px;color:#334155;">
        <div><strong>Consultation Ref:</strong> ${escapeHtml(String(session._id || '').slice(-8).toUpperCase())}</div>
        <div><strong>Date:</strong> ${escapeHtml(consultDate)}</div>
        <div><strong>Duration:</strong> ${escapeHtml(formatDuration(session.durationSeconds))}</div>
      </div>
    </div>

    <div style="background:#F8F9FE;border:1px solid #E2E8F0;border-radius:10px;padding:12px 16px;margin-bottom:18px;font-size:13px;">
      <strong>Patient:</strong> ${escapeHtml(patient?.name || 'Patient')} &nbsp;|&nbsp;
      <strong>Email:</strong> ${escapeHtml(patient?.email || 'Verified Patient Account')}
    </div>

    <h2 style="font-size:15px;color:#1E1050;margin:0 0 8px;">Clinical Observations &amp; Assessment</h2>
    <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.6;white-space:pre-wrap;margin-bottom:18px;color:#1E293B;">${escapeHtml(
      session.clinicalNotes || 'Video clinical review conducted cleanly; see prescribed recommendations below.'
    )}</div>

    <h2 style="font-size:15px;color:#1E1050;margin:0 0 8px;">Prescribed Recommendations &amp; Care Plan</h2>
    <div style="background:#FAF5FF;border:1px solid #DDD6FE;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.6;white-space:pre-wrap;margin-bottom:18px;color:#1E1050;font-weight:600;">${escapeHtml(
      session.prescribedRecommendations || 'Follow general supportive care instructions discussed on live call.'
    )}</div>

    <h2 style="font-size:15px;color:#1E1050;margin:0 0 8px;">In-Call Rx Messages</h2>
    ${rxNotesHtml}

    <div style="margin-top:22px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;line-height:1.5;">
      <strong>Telemedicine Guidance Notice:</strong> Issued after real-time ByteMed physician teleconsultation. Seek immediate in-person emergency evaluation (108 / 112) if symptoms worsen, fever persists, or breathing difficulty develops.
    </div>
  </div>
</body>
</html>`;
}

const PatientConsultations = () => {
  const { user } = useContext(AuthContext);
  const toast = useToast();
  const userId = user?.id || user?._id;

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);
  const [expandedChatIds, setExpandedChatIds] = useState({});

  const [ratingSession, setRatingSession] = useState(null);
  const [ratingHelpfulness, setRatingHelpfulness] = useState(5);
  const [ratingClarity, setRatingClarity] = useState(5);
  const [ratingComm, setRatingComm] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    api
      .get(`/doctors/patient-records/${userId}`)
      .then(({ data }) => {
        if (active) setSessions(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) toast.error('Unable to load your live consultation history right now.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, toast]);

  const handleCopyRx = async (session) => {
    const rxNotes = (session.chatMessages || [])
      .filter((m) => m.messageType === 'RX_NOTE')
      .map((m) => `- ${m.text}`)
      .join('\n');
    const summaryText = [
      `ByteMed Consultation Rx — Dr. ${session.doctorId?.name || 'Physician'} (${session.doctorId?.specialty || 'General'})`,
      `Date: ${new Date(session.endedAt || session.startedAt).toLocaleString()}`,
      session.prescribedRecommendations ? `\nRecommendations:\n${session.prescribedRecommendations}` : '',
      rxNotes ? `\nIn-Call Rx Notes:\n${rxNotes}` : '',
      session.clinicalNotes ? `\nClinical Notes:\n${session.clinicalNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      setCopiedId(session._id);
      toast.success('Prescription summary copied to clipboard.');
      setTimeout(() => setCopiedId((cur) => (cur === session._id ? null : cur)), 2000);
    } catch {
      toast.info('Copy failed — use Print / Save Rx instead.');
    }
  };

  const handlePrintRx = (session) => {
    const html = buildPrintableRxHtml(session, user);
    const win = window.open('', '_blank', 'noopener,noreferrer,width=900,height=780');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      return;
    }
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ByteMed_Rx_${String(session._id || '').slice(-8)}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Downloaded printable E-Prescription report.');
  };

  const handleSubmitRating = async () => {
    if (!ratingSession?._id) return;
    setSubmittingRating(true);
    try {
      await api.post(`/doctors/session/${ratingSession._id}/feedback`, {
        patientId: userId,
        helpfulness: ratingHelpfulness,
        clarity: ratingClarity,
        communication: ratingComm,
        comment: ratingComment.trim(),
      });
      toast.success('Thank you! Consultation rating recorded.');
      setSessions((prev) =>
        prev.map((s) => (s._id === ratingSession._id ? { ...s, feedbackSubmitted: true } : s))
      );
      setRatingSession(null);
      setRatingComment('');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not submit session rating.');
    } finally {
      setSubmittingRating(false);
    }
  };

  const totalRxNotes = sessions.reduce(
    (sum, s) => sum + (s.chatMessages || []).filter((m) => m.messageType === 'RX_NOTE').length,
    0
  );

  return (
    <div className="min-h-screen bg-[#F8F9FE] text-slate-800 flex flex-col font-sans">
      <Navbar />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2 text-xs font-bold text-[#5B2BE0] uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>ByteMed Clinical Continuity Record</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
              My Consultations &amp; Rx Summaries
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              Access physician notes, live-call Rx instructions, and printable consultation summaries anytime.
            </p>
          </div>

          <div className="flex items-center gap-2.5 self-start sm:self-auto">
            <Link
              to="/patient"
              className="px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-purple-300 text-xs sm:text-sm font-semibold text-slate-700 hover:text-[#5B2BE0] transition"
            >
              &larr; Care Portal
            </Link>
            <Link
              to="/leaderboard"
              className="px-4 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition"
            >
              <Video className="w-4 h-4" />
              <span>Book New Consult</span>
            </Link>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-purple-100 p-4 shadow-2xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-[#5B2BE0] flex items-center justify-center">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500 font-medium">Completed Video Consults</div>
              <div className="text-xl font-extrabold text-slate-900">{sessions.length}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-purple-100 p-4 shadow-2xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500 font-medium">Saved Live Rx Notes</div>
              <div className="text-xl font-extrabold text-slate-900">{totalRxNotes}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-purple-100 p-4 shadow-2xs flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Star className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs text-slate-500 font-medium">Feedback Pending</div>
              <div className="text-xl font-extrabold text-slate-900">
                {sessions.filter((s) => !s.feedbackSubmitted).length}
              </div>
            </div>
          </div>
        </div>

        {/* Consultations List */}
        {loading ? (
          <div className="bg-white rounded-3xl border border-purple-100 p-10 text-center space-y-3">
            <div className="w-8 h-8 border-2 border-[#5B2BE0]/30 border-t-[#5B2BE0] rounded-full animate-spin mx-auto" />
            <p className="text-sm text-slate-600 font-medium">Loading your consultation records...</p>
          </div>
        ) : sessions.length === 0 ? (
          <div className="bg-white rounded-3xl border border-purple-100 p-10 text-center space-y-3 shadow-xs">
            <FileText className="w-10 h-10 text-purple-300 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">No Completed Video Consultations Yet</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              After you finish a live consultation with a verified ByteMed physician, their clinical summary and Rx notes appear here automatically.
            </p>
            <div className="pt-2">
              <Link
                to="/patient"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-bold transition"
              >
                <Video className="w-4 h-4" />
                <span>Start a Consultation</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {sessions.map((session) => {
              const doc = session.doctorId || {};
              const rxMessages = (session.chatMessages || []).filter((m) => m.messageType === 'RX_NOTE');
              const allMessages = session.chatMessages || [];
              const isChatExpanded = Boolean(expandedChatIds[session._id]);

              return (
                <article
                  key={session._id}
                  className="bg-white rounded-3xl border border-purple-100/90 shadow-xs p-5 sm:p-6 space-y-4"
                >
                  {/* Card Header */}
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="flex items-start gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#5B2BE0] to-[#7C3AED] text-white font-extrabold flex items-center justify-center text-base shrink-0 shadow-sm">
                        {(doc.name || 'DR').slice(0, 2).toUpperCase()}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="text-lg font-extrabold text-slate-900">
                            Dr. {doc.name || 'ByteMed Physician'}
                          </h2>
                          <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-[#5B2BE0] border border-purple-200 text-xs font-bold">
                            {doc.specialty || 'General Medicine'}
                          </span>
                          <RankBadge rank={doc.plusRank || 'Plus 1 (+)'} size="xs" patientFriendly />
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {new Date(session.endedAt || session.startedAt).toLocaleString('en-IN')}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {formatDuration(session.durationSeconds)}
                          </span>
                          {doc.credentials && <span className="truncate max-w-md">{doc.credentials}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyRx(session)}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 hover:border-purple-300 bg-white text-slate-700 hover:text-[#5B2BE0] text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        {copiedId === session._id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copied Rx</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Rx</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handlePrintRx(session)}
                        className="px-3.5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print / Save Rx</span>
                      </button>

                      {!session.feedbackSubmitted ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRatingSession(session);
                            setRatingHelpfulness(5);
                            setRatingClarity(5);
                            setRatingComm(5);
                            setRatingComment('');
                          }}
                          className="px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                          <span>Rate Doctor</span>
                        </button>
                      ) : (
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Rated</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Clinical Notes & Recommendations Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-slate-200/80 space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#5B2BE0]" />
                        <span>Clinical Observations</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">
                        {session.clinicalNotes || 'No separate clinical observation text recorded.'}
                      </p>
                    </div>

                    <div className="p-4 rounded-2xl bg-purple-50/70 border border-purple-200/80 space-y-1.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-[#5B2BE0] flex items-center gap-1.5">
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>Recommendations &amp; Rx Plan</span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-900 font-medium whitespace-pre-wrap leading-relaxed">
                        {session.prescribedRecommendations || 'See live Rx notes below.'}
                      </p>
                    </div>
                  </div>

                  {/* Highlighted Live Rx Notes + Optional Full Chat History */}
                  {(rxMessages.length > 0 || allMessages.length > 0) && (
                    <div className="space-y-2.5 pt-1">
                      {rxMessages.map((msg, idx) => (
                        <div
                          key={msg._id || idx}
                          className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Live Rx Note &bull; {msg.senderName || `Dr. ${doc.name || 'Physician'}`}</span>
                            </span>
                            <p className="text-xs sm:text-sm text-slate-900 font-medium whitespace-pre-wrap">
                              {msg.text}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-emerald-700 shrink-0">
                            {msg.sentAt
                              ? new Date(msg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                              : ''}
                          </span>
                        </div>
                      ))}

                      {allMessages.length > rxMessages.length && (
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedChatIds((prev) => ({
                                ...prev,
                                [session._id]: !prev[session._id],
                              }))
                            }
                            className="text-xs font-bold text-[#5B2BE0] hover:underline inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>
                              {isChatExpanded
                                ? 'Hide full in-call chat transcript'
                                : `View full in-call chat transcript (${allMessages.length} messages)`}
                            </span>
                          </button>

                          {isChatExpanded && (
                            <div className="mt-2.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                              {allMessages.map((m, idx) => (
                                <div key={m._id || idx} className="text-xs flex items-baseline justify-between gap-2">
                                  <div>
                                    <span
                                      className={`font-bold mr-1.5 ${
                                        m.senderRole === 'DOCTOR' ? 'text-[#5B2BE0]' : 'text-slate-800'
                                      }`}
                                    >
                                      {m.senderName || m.senderRole}:
                                    </span>
                                    <span className="text-slate-700 whitespace-pre-wrap">{m.text}</span>
                                  </div>
                                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                    {m.sentAt
                                      ? new Date(m.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                                      : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Post-Consultation Feedback Modal */}
      <Modal
        isOpen={Boolean(ratingSession)}
        onClose={() => setRatingSession(null)}
        title="Rate Your Consultation Experience"
        subtitle={`Dr. ${ratingSession?.doctorId?.name || 'Physician'} — Updates ByteMed Reputation Ledger`}
        variant="light"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 py-1">
          <div className="p-3.5 rounded-2xl bg-[#F8F9FE] border border-purple-200/75 divide-y divide-slate-200/70">
            {[
              ['Helpfulness', ratingHelpfulness, setRatingHelpfulness],
              ['Clinical Clarity', ratingClarity, setRatingClarity],
              ['Communication', ratingComm, setRatingComm],
            ].map(([label, val, setter]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-1.5">
                <span className="text-xs font-bold text-slate-700">{label}</span>
                <div className="flex items-center space-x-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setter(star)}
                      className={`text-xl transition-transform hover:scale-125 cursor-pointer ${
                        star <= val ? 'text-amber-400' : 'text-slate-300'
                      }`}
                    >
                      &#9733;
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <textarea
            rows={2}
            value={ratingComment}
            onChange={(e) => setRatingComment(e.target.value)}
            placeholder="Share optional feedback about your live video consultation..."
            className="w-full p-3 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />

          <Button
            variant="brand"
            size="md"
            isLoading={submittingRating}
            onClick={handleSubmitRating}
            className="w-full"
            icon={CheckCircle2}
          >
            Submit Consultation Feedback
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default PatientConsultations;
