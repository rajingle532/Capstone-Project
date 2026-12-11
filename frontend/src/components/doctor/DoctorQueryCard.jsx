import React, { useState } from 'react';
import api, { resolveMediaUrl } from '../../api';
import { useToast } from '../../context/useToast';
import {
  AlertTriangle,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Send,
  Sparkles,
  Quote,
  Image as ImageIcon,
  MessageSquare,
  ThumbsUp,
  Shield,
  Mic,
  ChevronDown,
  ChevronUp,
  Brain,
  Users,
  ZoomIn,
  Flag
} from 'lucide-react';
import { RankBadge, CategoryBadge, Button, Modal } from '../ui';
import ReportModal from '../ReportModal';

const CLINICAL_TEMPLATES = [
  {
    label: '+ Clinical Impression',
    text: 'Clinical Impression: Based on the reported symptoms, the presentation is consistent with '
  },
  {
    label: '+ Recommended Steps',
    text: 'Recommended Steps:\n1. Prioritize rest, hydration, and avoid known triggers or strenuous exertion.\n2. Track symptom progression and vital signs over the next 24 to 48 hours.'
  },
  {
    label: '+ Emergency Escalation',
    text: 'When to Seek In-Person Care:\nSeek immediate emergency care (call 911/112 or go to the nearest ER) if you develop severe chest pressure, shortness of breath, high fever, dizziness, or sudden neurological changes.'
  },
  {
    label: '+ Follow-up & Testing',
    text: 'Follow-up: If symptoms do not improve within 48 to 72 hours, schedule an in-person physical examination and diagnostic evaluation with your local clinic.'
  }
];

function evaluateDraftCompleteness(text) {
  const lower = (text || '').toLowerCase();
  return [
    {
      label: 'Impression / Assessment',
      met: /impression|consistent with|presentation|likely|differential|assessment/.test(lower) || lower.trim().length >= 60
    },
    {
      label: 'Actionable Steps',
      met: /recommended steps|next steps|1\.|2\.|avoid|rest|hydrate|clean|apply/.test(lower)
    },
    {
      label: 'Red Flags / Escalation',
      met: /when to seek|emergency|urgent|911|112|er\b|red flag|worsen/.test(lower)
    },
    {
      label: 'In-Person Uncertainty',
      met: /in-person|physical exam|diagnostic|physician|follow-up|follow up|consult a doctor/.test(lower)
    }
  ];
}

function getOutcomeBadge(outcome) {
  switch (outcome) {
    case 'HIGH_CONFIDENCE_POSITIVE':
      return {
        label: 'High Clinical Quality',
        classes: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    case 'SAFETY_FLAG':
      return {
        label: 'Safety Flagged',
        classes: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    case 'REVIEW_REQUIRED':
      return {
        label: 'Needs More Detail',
        classes: 'bg-amber-50 text-amber-800 border-amber-200'
      };
    default:
      return {
        label: 'Validated Guidance',
        classes: 'bg-purple-50 text-[#5B2BE0] border-purple-200'
      };
  }
}

const DoctorQueryCard = ({
  query,
  responses = [],
  doctorId,
  onCaseMutated
}) => {
  const toast = useToast();

  const [replyText, setReplyText] = useState('');
  const [editReason, setEditReason] = useState('');
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [editingResponseId, setEditingResponseId] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [showAiEval, setShowAiEval] = useState(false);
  const [showAiRouting, setShowAiRouting] = useState(false);
  const [showPeerResponses, setShowPeerResponses] = useState(false);

  const [lightboxImage, setLightboxImage] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);

  // Follow-up inline reply state keyed by followUp._id
  const [activeFollowUpId, setActiveFollowUpId] = useState(null);
  const [followUpReplyText, setFollowUpReplyText] = useState('');
  const [submittingFollowUp, setSubmittingFollowUp] = useState(false);

  // Peer endorsement state keyed by response._id
  const [endorsingId, setEndorsingId] = useState(null);
  const [endorseNoteTargetId, setEndorseNoteTargetId] = useState(null);
  const [endorseNote, setEndorseNote] = useState('');
  const [draftingScribe, setDraftingScribe] = useState(false);
  const [scribeMeta, setScribeMeta] = useState(null);

  const isEmergency = Boolean(
    query.aiTriage?.isEmergency ||
    query.aiCategorization?.isEmergency ||
    query.aiCategorization?.urgencyLevel === 'CRITICAL_EMERGENCY'
  );
  const isElevated = !isEmergency && query.aiCategorization?.urgencyLevel === 'ELEVATED';
  const isResolved = query.status === 'RESOLVED' || query.status === 'CLOSED';

  const myResponse = responses.find((r) => (r.doctorId?._id || r.doctorId) === doctorId);
  const otherResponses = responses.filter((r) => (r.doctorId?._id || r.doctorId) !== doctorId);

  const images = Array.isArray(query.media?.images) ? query.media.images : [];
  const followUps = Array.isArray(query.followUps) ? query.followUps : [];
  const pendingFollowUpsCount = followUps.filter((fu) => !fu.reply || !fu.reply.trim()).length;

  const patientName = query.isAnonymous
    ? 'Anonymous Patient'
    : query.patientId?.name || 'Patient';

  const handleStartEdit = () => {
    if (myResponse) {
      setEditingResponseId(myResponse._id);
      setReplyText(myResponse.currentContent || '');
      setEditReason('');
      setIsComposerOpen(true);
    }
  };

  const handleOpenNewComposer = () => {
    setEditingResponseId(null);
    setReplyText('');
    setEditReason('');
    setIsComposerOpen(true);
  };

  const handleCancelComposer = () => {
    setIsComposerOpen(false);
    setEditingResponseId(null);
    setReplyText('');
    setEditReason('');
  };

  const insertTemplate = (templateText) => {
    setReplyText((prev) => {
      const trimmed = prev.trim();
      return trimmed ? `${trimmed}\n\n${templateText}` : templateText;
    });
  };

  const handleGenerateAiScribeDraft = async () => {
    setDraftingScribe(true);
    try {
      const { data } = await api.post('/ai/doctor-draft', {
        queryId: query._id,
        title: query.title,
        description: query.description,
        category: query.category,
        imageObservations: images.map((img) => img.aiObservation).filter(Boolean),
        patientSafetyContext: query.patientSafetyContext || null,
      });
      if (data?.draftResponse) {
        setReplyText(data.draftResponse);
        setScribeMeta({
          provider: data.provider,
          allergyAlert: data.allergyAlert,
          redFlagsChecklist: data.redFlagsChecklist || [],
        });
        toast.success('AI Scribe drafted structured clinical reply — review & edit before publishing.');
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'Could not generate AI clinical draft.');
    } finally {
      setDraftingScribe(false);
    }
  };

  const handleSubmitResponse = async (e) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    setSubmitting(true);
    try {
      if (editingResponseId) {
        await api.put(`/responses/${editingResponseId}`, {
          content: replyText.trim(),
          editReason: editReason.trim() || 'Clinical guidance revision'
        });
        toast.success('Medical advice revised and recorded in immutable ledger.');
      } else {
        await api.post('/responses', {
          queryId: query._id,
          doctorId,
          content: replyText.trim()
        });
        toast.success('Medical advice published & evaluated for patient!');
      }
      setIsComposerOpen(false);
      setEditingResponseId(null);
      setReplyText('');
      setEditReason('');
      await onCaseMutated(query._id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit advice');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplyFollowUp = async (e, followUpId) => {
    e.preventDefault();
    if (!followUpReplyText.trim()) return;
    setSubmittingFollowUp(true);
    try {
      await api.post(`/queries/${query._id}/follow-up/${followUpId}/reply`, {
        doctorId,
        reply: followUpReplyText.trim()
      });
      toast.success('Follow-up clarification sent (+25 pts added to ledger).');
      setActiveFollowUpId(null);
      setFollowUpReplyText('');
      await onCaseMutated(query._id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not send follow-up reply');
    } finally {
      setSubmittingFollowUp(false);
    }
  };

  const handleEndorseResponse = async (responseId) => {
    setEndorsingId(responseId);
    try {
      await api.post(`/responses/${responseId}/endorse`, {
        doctorId,
        note: endorseNote.trim()
      });
      toast.success('Peer clinical endorsement recorded (+20 pts).');
      setEndorseNoteTargetId(null);
      setEndorseNote('');
      await onCaseMutated(query._id);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not endorse response');
    } finally {
      setEndorsingId(null);
    }
  };

  const completenessChecklist = evaluateDraftCompleteness(replyText);
  const metChecks = completenessChecklist.filter((c) => c.met).length;

  return (
    <article
      className={`break-inside-avoid mb-6 lg:mb-7 rounded-2xl p-5 sm:p-6 border transition-all duration-200 flex flex-col space-y-4 bg-white shadow-sm hover:shadow-md ${
        isEmergency
          ? 'border-rose-300 ring-1 ring-rose-100 shadow-rose-900/5'
          : pendingFollowUpsCount > 0
          ? 'border-amber-300/90 hover:border-amber-400'
          : 'border-slate-200/90 hover:border-purple-300'
      }`}
    >
      {/* 1. Header: Category, Urgency, Status, Patient Attribution */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <CategoryBadge category={query.category} size="xs" />

            {isEmergency ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold uppercase tracking-wider">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                <span>Critical Triage</span>
              </span>
            ) : isElevated ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold">
                <Clock className="w-3 h-3 text-amber-600" />
                <span>Elevated Priority</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
                <Check className="w-3 h-3" />
                <span>Routine Intake</span>
              </span>
            )}

            {isResolved && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                <span>Resolved</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-400" />
              <span>{new Date(query.createdAt).toLocaleDateString()}</span>
            </span>
            <button
              type="button"
              onClick={() =>
                setReportTarget({
                  targetType: 'QUERY',
                  targetId: query._id,
                  targetLabel: query.title
                })
              }
              title="Flag inquiry for Trust & Safety review"
              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Title & Patient Provenance */}
        <div>
          <h3 className="font-extrabold text-base sm:text-lg text-slate-900 tracking-tight leading-snug">
            {query.title}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
              {query.isAnonymous ? (
                <Shield className="w-3 h-3 text-[#5B2BE0]" />
              ) : null}
              <span>{patientName}</span>
            </span>
            {query.media?.voice?.hasVoice && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-50 text-[#5B2BE0] border border-purple-200 font-medium">
                <Mic className="w-3 h-3" />
                <span>Voice Intake</span>
              </span>
            )}
            {pendingFollowUpsCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                <MessageSquare className="w-3 h-3 text-amber-600" />
                <span>{pendingFollowUpsCount} Follow-Up Waiting</span>
              </span>
            )}
          </div>
        </div>

        {/* Symptom Description */}
        {(() => {
          const norm = (s) => String(s || '').trim().replace(/[.!?]+$/, '').toLowerCase();
          const isDup = norm(query.title) === norm(query.description);
          const hasTranslation = Boolean(query.wasTranslated && query.originalDescription);
          const headerRegex = /^\[(Duration:[^\]]+|Severity:[^\]]+|Patient:[^\]]+)\]/i;
          const headerMatch =
            (query.description || '').match(headerRegex) ||
            (query.originalDescription || '').match(headerRegex);
          const contextHeader = headerMatch ? headerMatch[1] : null;
          if (isDup && !hasTranslation && !contextHeader) return null;
          return (
            <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-slate-200/80 text-xs sm:text-sm text-slate-700 leading-relaxed space-y-2">
              {hasTranslation && (
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70">
                  <span className="text-[11px] font-semibold text-[#5B2BE0]">
                    Translated from {query.originalLanguage || 'patient language'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowOriginal((prev) => !prev)}
                    className="text-[11px] font-semibold text-slate-600 hover:text-[#5B2BE0] underline cursor-pointer"
                  >
                    {showOriginal ? 'Hide Original' : 'Show Original'}
                  </button>
                </div>
              )}
              {(showOriginal || !isDup) ? (
                <div className="flex items-start space-x-2">
                  <Quote className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5 opacity-60" />
                  <p className="whitespace-pre-line">
                    {showOriginal && query.originalDescription ? query.originalDescription : query.description}
                  </p>
                </div>
              ) : contextHeader ? (
                <p className="text-xs text-slate-600 font-medium">{contextHeader}</p>
              ) : null}
            </div>
          );
        })()}

        {/* AI Triage Routing Signal Strip */}
        {query.aiCategorization && (
          <div className="rounded-xl border border-purple-200/70 bg-purple-50/40 px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap text-slate-700">
                <Brain className="w-3.5 h-3.5 text-[#5B2BE0] shrink-0" />
                <span className="font-semibold text-slate-800">
                  AI Router: {query.aiCategorization.subCategory || query.category}
                </span>
                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-white border border-purple-200 text-[#5B2BE0] font-semibold">
                  {Math.round((query.aiCategorization.confidenceScore || 0.85) * 100)}% conf
                </span>
                {query.aiCategorization.broadRouting && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-medium">
                    Broadened Routing
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowAiRouting((v) => !v)}
                className="text-xs font-semibold text-[#5B2BE0] hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>{showAiRouting ? 'Hide' : 'Signal'}</span>
                {showAiRouting ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>
            {showAiRouting && (
              <div className="mt-2 pt-2 border-t border-purple-200/60 space-y-1 text-slate-600">
                <div>
                  <strong className="text-slate-800">Safety Signal:</strong>{' '}
                  {query.aiCategorization.safetySignal || 'No critical red flags detected.'}
                </div>
                {query.aiCategorization.routingExplanation && (
                  <div>
                    <strong className="text-slate-800">Routing Note:</strong>{' '}
                    {query.aiCategorization.routingExplanation}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Emergency Clinical Banner */}
        {isEmergency && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              <strong>Emergency Triage Alert:</strong> Immediate clinical priority. Ensure red-flag escalation instructions (911/ER) are prominently included.
            </span>
          </div>
        )}

        {/* Privacy-Safe Patient Allergy & Health Safety Strip */}
        {(query.patientSafetyContext?.allergies?.length > 0 ||
          query.patientSafetyContext?.chronicConditions?.length > 0 ||
          query.patientSafetyContext?.currentMedications?.length > 0) && (
          <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-300 text-xs text-amber-950 space-y-1">
            <div className="font-bold flex items-center gap-1.5 text-amber-900">
              <Shield className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>Patient Clinical Safety Profile</span>
              {query.patientSafetyContext?.bloodGroup && (
                <span className="px-1.5 py-0.5 rounded bg-white border border-amber-300 text-[10px] font-extrabold">
                  {query.patientSafetyContext.bloodGroup}
                </span>
              )}
            </div>
            {query.patientSafetyContext?.allergies?.length > 0 && (
              <div className="font-bold text-rose-800">
                Allergies: {query.patientSafetyContext.allergies.join(', ')}
              </div>
            )}
            {query.patientSafetyContext?.chronicConditions?.length > 0 && (
              <div className="text-amber-900">
                Conditions: {query.patientSafetyContext.chronicConditions.join(', ')}
              </div>
            )}
            {query.patientSafetyContext?.currentMedications?.length > 0 && (
              <div className="text-amber-900">
                Active Meds: {query.patientSafetyContext.currentMedications.join(', ')}
              </div>
            )}
          </div>
        )}

        {/* Attached Diagnostic Photos */}
        {images.length > 0 && (
          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#5B2BE0]" />
              <span>Patient Diagnostic Photos ({images.length})</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setLightboxImage(img)}
                  className="group relative rounded-xl overflow-hidden border border-purple-200/80 bg-slate-50 text-left cursor-pointer hover:border-[#5B2BE0] transition"
                >
                  <img
                    src={resolveMediaUrl(img.url)}
                    alt={img.label || `Patient clinical photo ${idx + 1}`}
                    className="w-full h-24 object-cover group-hover:scale-105 transition-transform duration-200"
                  />
                  <div className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-slate-900/70 text-white opacity-90">
                    <ZoomIn className="w-3 h-3" />
                  </div>
                  <div className="p-1.5 text-[11px] font-medium text-slate-700 truncate bg-white">
                    {img.label || `Photo ${idx + 1}`}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2. Physician Guidance & Collaboration Section */}
      <div className="pt-3 border-t border-slate-100 space-y-3">
        {myResponse ? (
          <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200/90 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Your Published Guidance</span>
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {myResponse.aiEvaluation?.compositeScore != null && (
                  <button
                    type="button"
                    onClick={() => setShowAiEval((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-bold cursor-pointer ${
                      getOutcomeBadge(myResponse.aiEvaluation.outcome).classes
                    }`}
                    title="Inspect 5-dimension AI clinical quality breakdown"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>AI Eval: {myResponse.aiEvaluation.compositeScore}%</span>
                  </button>
                )}
                <span className="text-xs font-mono text-[#5B2BE0] bg-white px-2.5 py-0.5 rounded-full border border-purple-200 font-semibold">
                  v{myResponse.versions?.length || 1}.0 Active
                </span>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-800 whitespace-pre-line leading-relaxed">
              {myResponse.currentContent}
            </p>

            {/* Peer endorsements received */}
            {myResponse.endorsements?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                <ThumbsUp className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-semibold">
                  Endorsed by {myResponse.endorsements.map((e) => `Dr. ${e.doctorId?.name || 'Colleague'}`).join(', ')}
                </span>
              </div>
            )}

            {/* Expandable 5-Dimension AI Evaluation */}
            {showAiEval && myResponse.aiEvaluation && (
              <div className="p-3 rounded-xl bg-white border border-purple-200/80 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">
                    {myResponse.aiEvaluation.modelIdentifier || 'ByteMed-ClinicalEval-v1.4'}
                  </span>
                  <span className="font-semibold text-[#5B2BE0]">
                    {getOutcomeBadge(myResponse.aiEvaluation.outcome).label}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5 text-center">
                  {[
                    { k: 'Rel', v: myResponse.aiEvaluation.relevance },
                    { k: 'Comp', v: myResponse.aiEvaluation.completeness },
                    { k: 'Clar', v: myResponse.aiEvaluation.clarity },
                    { k: 'Safe', v: myResponse.aiEvaluation.safety },
                    { k: 'Uncert', v: myResponse.aiEvaluation.uncertaintyHandling }
                  ].map((dim) => (
                    <div key={dim.k} className="p-1.5 rounded-lg bg-[#F8F9FE] border border-slate-200">
                      <div className="text-[10px] font-semibold text-slate-500">{dim.k}</div>
                      <div className="font-mono font-bold text-slate-900">{dim.v ?? '--'}</div>
                    </div>
                  ))}
                </div>
                {myResponse.aiEvaluation.evaluationSummary && (
                  <p className="text-slate-600 leading-relaxed">
                    {myResponse.aiEvaluation.evaluationSummary}
                  </p>
                )}
              </div>
            )}

            {/* Footer: Revision & Ledger Audit */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-purple-200/60 text-xs">
              <button
                type="button"
                onClick={handleStartEdit}
                className="text-[#5B2BE0] hover:text-[#4C1D95] font-bold flex items-center space-x-1.5 transition cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Revise Advice (Create v{(myResponse.versions?.length || 1) + 1}.0)</span>
              </button>

              {myResponse.versions?.length > 1 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="text-slate-600 hover:text-slate-900 flex items-center space-x-1 font-medium transition cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{showHistory ? 'Hide Ledger' : `Audit History (${myResponse.versions.length} vers)`}</span>
                </button>
              )}
            </div>

            {showHistory && myResponse.versions && (
              <div className="pt-3 border-t border-purple-200/60 space-y-2">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1">
                  <History className="w-3.5 h-3.5 text-[#5B2BE0]" />
                  <span>Immutable Version Audit Ledger</span>
                </div>
                {myResponse.versions.map((v, i) => (
                  <div key={i} className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700 space-y-1">
                    <div className="text-slate-500 flex flex-wrap justify-between gap-1 font-mono">
                      <span className="font-bold text-[#5B2BE0]">
                        Revision {i + 1}.0 {v.editReason ? `— ${v.editReason}` : ''}
                      </span>
                      <span>{new Date(v.timestamp).toLocaleString()}</span>
                    </div>
                    <div className="whitespace-pre-line text-slate-800">{v.content}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          !isComposerOpen && (
            <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-purple-200/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center space-x-2 text-xs text-slate-600 font-medium">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                <span>
                  {otherResponses.length > 0
                    ? `${otherResponses.length} peer response published — add second opinion`
                    : 'Pending first physician evaluation'}
                </span>
              </div>
              <Button size="sm" variant="brand" onClick={handleOpenNewComposer} icon={Edit3}>
                Provide Clinical Advice
              </Button>
            </div>
          )
        )}

        {/* Inline Clinical Composer */}
        {isComposerOpen && (
          <form onSubmit={handleSubmitResponse} className="space-y-3 p-4 rounded-xl bg-[#F8F9FE] border border-purple-300 shadow-xs">
            <div className="flex items-center justify-between text-xs">
              <label className="font-extrabold text-slate-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#5B2BE0]" />
                <span>{editingResponseId ? 'Revise Guidance (New Version)' : 'Author Evidence-Based Guidance'}</span>
              </label>
              <button
                type="button"
                onClick={handleCancelComposer}
                className="text-slate-500 hover:text-rose-600 font-semibold cursor-pointer"
              >
                Cancel
              </button>
            </div>

            {/* Quick Structured Clinical Frameworks + AI Clinical Scribe */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                  Structured Clinical Sections (Auto-Formatted for Patient):
                </span>
                <button
                  type="button"
                  disabled={draftingScribe}
                  onClick={handleGenerateAiScribeDraft}
                  className="px-3 py-1 rounded-lg bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{draftingScribe ? 'Drafting Scribe...' : 'Draft with AI Scribe'}</span>
                </button>
              </div>
              {scribeMeta && (
                <div className="p-2 rounded-lg bg-purple-50 border border-purple-200 text-[11px] text-purple-900 flex flex-wrap items-center justify-between gap-1">
                  <span>
                    <strong>AI Scribe Draft ({scribeMeta.provider})</strong> — verify before publishing.
                  </span>
                  {scribeMeta.allergyAlert && (
                    <span className="font-bold text-rose-700">{scribeMeta.allergyAlert}</span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {CLINICAL_TEMPLATES.map((tmpl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => insertTemplate(tmpl.text)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-purple-50 text-slate-700 hover:text-[#5B2BE0] border border-purple-200/80 text-xs font-semibold transition cursor-pointer"
                  >
                    {tmpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <textarea
                rows={5}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                required
                placeholder="Write clear medical guidance: Clinical Impression, Recommended Steps:, When to Seek In-Person Care:, Follow-up:..."
                className="w-full p-3 text-xs sm:text-sm rounded-xl bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 mt-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {completenessChecklist.map((item) => (
                    <span
                      key={item.label}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                        item.met
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-white text-slate-500 border-slate-200'
                      }`}
                    >
                      {item.met ? <Check className="w-3 h-3" /> : <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />}
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
                <span className="text-xs text-slate-500 font-mono">
                  {metChecks}/4 checks • {replyText.trim().length} chars
                </span>
              </div>
            </div>

            {editingResponseId && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Revision Reason (Audit Log)
                </label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="e.g., Added emergency red flags and lab follow-up guidance"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                />
              </div>
            )}

            <div className="flex items-center justify-end space-x-2">
              <button
                type="button"
                onClick={handleCancelComposer}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <Button type="submit" size="sm" variant="brand" isLoading={submitting} icon={Send}>
                {editingResponseId
                  ? `Save Revision v${(myResponse?.versions?.length || 1) + 1}.0`
                  : 'Publish Medical Guidance'}
              </Button>
            </div>
          </form>
        )}

        {/* Peer Physician Opinions & Consensus Endorsement */}
        {otherResponses.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowPeerResponses((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-800 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4 text-[#5B2BE0]" />
                <span>Peer Physician Opinions ({otherResponses.length})</span>
              </span>
              {showPeerResponses ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
            </button>

            {showPeerResponses && (
              <div className="space-y-2.5 pt-1">
                {otherResponses.map((resp) => {
                  const alreadyEndorsed = resp.endorsements?.some(
                    (e) => (e.doctorId?._id || e.doctorId) === doctorId
                  );
                  return (
                    <div key={resp._id} className="p-3 rounded-xl bg-white border border-slate-200 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">
                            Dr. {resp.doctorId?.name || 'Physician'}
                          </span>
                          <RankBadge rank={resp.doctorId?.plusRank || 'Plus 1 (+)'} size="xs" patientFriendly={false} />
                        </div>
                        <div className="flex items-center gap-2">
                          {resp.aiEvaluation?.compositeScore != null && (
                            <span className="font-mono text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                              AI {resp.aiEvaluation.compositeScore}%
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setReportTarget({
                                targetType: 'RESPONSE',
                                targetId: resp._id,
                                targetLabel: `Dr. ${resp.doctorId?.name || 'Physician'}'s advice`
                              })
                            }
                            title="Flag peer guidance for Trust & Safety review"
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Flag className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <p className="text-slate-700 whitespace-pre-line leading-relaxed">
                        {resp.currentContent}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
                        <span className="text-slate-500">
                          {resp.endorsements?.length || 0} peer endorsement{(resp.endorsements?.length || 0) === 1 ? '' : 's'}
                        </span>

                        {alreadyEndorsed ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                            <Check className="w-3.5 h-3.5" />
                            <span>Endorsed by You</span>
                          </span>
                        ) : endorseNoteTargetId === resp._id ? (
                          <div className="w-full flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="text"
                              value={endorseNote}
                              onChange={(e) => setEndorseNote(e.target.value)}
                              placeholder="Optional consensus note (e.g., Agree with dosage & red flags)"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                            />
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="brand"
                                isLoading={endorsingId === resp._id}
                                onClick={() => handleEndorseResponse(resp._id)}
                                icon={ThumbsUp}
                              >
                                Confirm
                              </Button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEndorseNoteTargetId(null);
                                  setEndorseNote('');
                                }}
                                className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEndorseNoteTargetId(resp._id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200 font-semibold transition cursor-pointer"
                          >
                            <ThumbsUp className="w-3.5 h-3.5" />
                            <span>Endorse (+20 pts)</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Patient Follow-Up Questions & Physician Reply */}
        {followUps.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2.5">
            <div className="text-xs font-extrabold text-slate-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-amber-600" />
                <span>Patient Follow-Up Thread ({followUps.length})</span>
              </span>
              {pendingFollowUpsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 font-bold">
                  {pendingFollowUpsCount} Needs Reply
                </span>
              )}
            </div>

            <div className="space-y-2">
              {followUps.map((fu) => {
                const hasReply = Boolean(fu.reply && fu.reply.trim());
                return (
                  <div key={fu._id} className="p-3 rounded-xl bg-white border border-amber-200/80 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900">
                          {query.isAnonymous ? 'Anonymous Patient' : fu.patientId?.name || patientName} asked:
                        </span>
                        <p className="text-slate-700 mt-0.5 leading-relaxed">{fu.question}</p>
                      </div>
                      <span className="text-[11px] text-slate-400 font-mono shrink-0">
                        {new Date(fu.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    {hasReply ? (
                      <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200 text-slate-800">
                        <div className="font-bold text-emerald-800 mb-0.5">
                          Dr. {fu.doctorId?.name || 'Physician'} replied:
                        </div>
                        <p className="whitespace-pre-line leading-relaxed">{fu.reply}</p>
                      </div>
                    ) : activeFollowUpId === fu._id ? (
                      <form onSubmit={(e) => handleReplyFollowUp(e, fu._id)} className="space-y-2 pt-1">
                        <textarea
                          rows={2}
                          required
                          value={followUpReplyText}
                          onChange={(e) => setFollowUpReplyText(e.target.value)}
                          placeholder="Provide concise clarification for this follow-up question..."
                          className="w-full p-2.5 text-xs rounded-lg border border-purple-300 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveFollowUpId(null);
                              setFollowUpReplyText('');
                            }}
                            className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <Button type="submit" size="sm" variant="brand" isLoading={submittingFollowUp} icon={Send}>
                            Send Clarification (+25 pts)
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveFollowUpId(fu._id);
                            setFollowUpReplyText('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#5B2BE0] hover:bg-[#4C1D95] text-white font-semibold transition cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>Reply to Follow-Up</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Diagnostic Image Lightbox */}
      <Modal
        isOpen={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title={lightboxImage?.label || 'Patient Diagnostic Photo'}
        subtitle={lightboxImage?.aiObservation || 'Submitted clinical visual attachment'}
        variant="light"
        size="lg"
      >
        {lightboxImage && (
          <div className="space-y-3">
            <div className="rounded-xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center max-h-[65vh]">
              <img
                src={resolveMediaUrl(lightboxImage.url)}
                alt={lightboxImage.label || 'Diagnostic image'}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            {lightboxImage.uploadedAt && (
              <div className="text-xs text-slate-500 font-mono text-right">
                Uploaded: {new Date(lightboxImage.uploadedAt).toLocaleString()}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ReportModal
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType}
        targetId={reportTarget?.targetId}
        targetLabel={reportTarget?.targetLabel}
      />
    </article>
  );
};

export default DoctorQueryCard;
