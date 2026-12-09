import React, { useState, useEffect, useContext } from 'react';
import api from '../api';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import Navbar from '../components/Navbar';
import {
  ShieldCheck,
  AlertTriangle,
  Activity,
  Users,
  FileCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Ban,
  EyeOff,
  RefreshCw,
  Brain,
  ScrollText,
  BarChart3,
  Scale,
  Sparkles,
  Search,
  Copy
} from 'lucide-react';
import { RankBadge, Button } from '../components/ui';

function formatOpsStatus(raw) {
  if (!raw) return 'Optimal Health';
  const map = {
    OPTIMAL_HEALTH: 'Optimal Health',
    DEGRADED_LLM: 'RAG Standby',
    ONLINE: 'Cloud Live',
    DEGRADED: 'Fallback Mode',
    OFFLINE_RAG_ONLY: 'Local RAG',
  };
  return map[raw] || String(raw).replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function getAuditStyle(action = '') {
  if (/SAFETY|FLAG|SUSPENDED|REJECTED/i.test(action)) {
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }
  if (/LIVE_SESSION/i.test(action)) {
    return 'bg-cyan-50 text-cyan-700 border-cyan-200';
  }
  if (/VERIFIED|RESPONSE|ENDORSED|RECALCULATED/i.test(action)) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
  return 'bg-purple-50 text-[#5B2BE0] border-purple-200';
}

const AdminDashboard = () => {
  const { user } = useContext(AuthContext);
  const toast = useToast();

  const [activeTab, setActiveTab] = useState('verifications'); // 'verifications' | 'cases' | 'audit' | 'fairness'
  const [opsMetrics, setOpsMetrics] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [cases, setCases] = useState([]);
  const [auditTrail, setAuditTrail] = useState([]);
  const [fairnessData, setFairnessData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [actionNotes, setActionNotes] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const selectTab = (tab) => {
    setActiveTab(tab);
    setStatusFilter('ALL');
    setSearchTerm('');
  };

  const handleCopyId = (value) => {
    navigator.clipboard?.writeText(String(value || '')).then(() => {
      toast.info('Copied ID to clipboard');
    }).catch(() => {});
  };

  const fetchAdminWorkspace = async () => {
    setLoading(true);
    try {
      const [metricsRes, verRes, casesRes, auditRes, fairnessRes] = await Promise.all([
        api.get('/moderation/ops-metrics'),
        api.get('/moderation/verifications'),
        api.get('/moderation/cases'),
        api.get('/moderation/audit-trail'),
        api.get('/ai/fairness-benchmark').catch(() => ({ data: null }))
      ]);
      setOpsMetrics(metricsRes.data || null);
      setDoctors(Array.isArray(verRes.data) ? verRes.data : []);
      setCases(Array.isArray(casesRes.data) ? casesRes.data : []);
      setAuditTrail(Array.isArray(auditRes.data) ? auditRes.data : []);
      setFairnessData(fairnessRes?.data || null);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load Admin Trust & Safety data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      try {
        const [metricsRes, verRes, casesRes, auditRes, fairnessRes] = await Promise.all([
          api.get('/moderation/ops-metrics'),
          api.get('/moderation/verifications'),
          api.get('/moderation/cases'),
          api.get('/moderation/audit-trail'),
          api.get('/ai/fairness-benchmark').catch(() => ({ data: null }))
        ]);
        if (!active) return;
        setOpsMetrics(metricsRes.data || null);
        setDoctors(Array.isArray(verRes.data) ? verRes.data : []);
        setCases(Array.isArray(casesRes.data) ? casesRes.data : []);
        setAuditTrail(Array.isArray(auditRes.data) ? auditRes.data : []);
        setFairnessData(fairnessRes?.data || null);
      } catch (err) {
        if (active) {
          toast.error(err.response?.data?.message || 'Failed to load Admin Trust & Safety data');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadInitial();
    return () => {
      active = false;
    };
  }, [toast]);

  const handleVerificationDecision = async (docId, decision) => {
    setBusyId(docId);
    try {
      await api.put(`/moderation/verifications/${docId}/decision`, {
        decision,
        notes: actionNotes[docId] || ''
      });
      toast.success(`Physician verification updated to ${decision}`);
      await fetchAdminWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update verification decision');
    } finally {
      setBusyId(null);
    }
  };

  const handleModerationAction = async (caseId, actionTaken) => {
    setBusyId(caseId);
    try {
      await api.put(`/moderation/cases/${caseId}/action`, {
        actionTaken,
        reviewerNotes: actionNotes[caseId] || ''
      });
      toast.success(`Moderation action "${actionTaken}" applied cleanly`);
      await fetchAdminWorkspace();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not resolve moderation case');
    } finally {
      setBusyId(null);
    }
  };

  const pendingDoctorsCount = doctors.filter((d) => d.status === 'PENDING').length;
  const pendingCasesCount = cases.filter((c) => c.status === 'PENDING_TRIAGE').length;

  const queryLower = searchTerm.trim().toLowerCase();
  const filteredDoctors = doctors.filter((doc) => {
    if (statusFilter !== 'ALL' && doc.status !== statusFilter) return false;
    if (!queryLower) return true;
    return (
      (doc.name || '').toLowerCase().includes(queryLower) ||
      (doc.email || '').toLowerCase().includes(queryLower) ||
      (doc.specialty || '').toLowerCase().includes(queryLower) ||
      (doc.credentials || '').toLowerCase().includes(queryLower)
    );
  });

  const filteredCases = cases.filter((mod) => {
    if (statusFilter === 'PENDING_TRIAGE' && mod.status !== 'PENDING_TRIAGE') return false;
    if (statusFilter === 'RESOLVED' && mod.status === 'PENDING_TRIAGE') return false;
    if (!queryLower) return true;
    return (
      (mod.reasonCategory || '').toLowerCase().includes(queryLower) ||
      (mod.targetType || '').toLowerCase().includes(queryLower) ||
      (mod.description || '').toLowerCase().includes(queryLower) ||
      (mod.severity || '').toLowerCase().includes(queryLower)
    );
  });

  const filteredAudit = auditTrail.filter((evt) => {
    if (statusFilter === 'AI_SAFETY' && !/SAFETY|FLAG|MODERATION/i.test(evt.action || '')) return false;
    if (statusFilter === 'LIVE_SESSIONS' && !/LIVE_SESSION/i.test(evt.action || '')) return false;
    if (statusFilter === 'CLINICAL' && !/QUERY|RESPONSE|DOCTOR|HEALTH/i.test(evt.action || '')) return false;
    if (!queryLower) return true;
    return (
      (evt.action || '').toLowerCase().includes(queryLower) ||
      (evt.targetType || '').toLowerCase().includes(queryLower) ||
      (evt.actorId?.name || '').toLowerCase().includes(queryLower) ||
      (evt.actorRole || '').toLowerCase().includes(queryLower)
    );
  });

  const sysRaw = opsMetrics?.systemStatus || 'OPTIMAL_HEALTH';
  const llmRaw = opsMetrics?.aiRouter?.cloudLlm?.status || 'UNKNOWN';
  const isHealthy = sysRaw === 'OPTIMAL_HEALTH';
  const isLlmLive = llmRaw === 'ONLINE';

  return (
    <div className="min-h-[100dvh] bg-[#F6F4FE] flex flex-col font-sans text-slate-800 selection:bg-purple-100 selection:text-[#5B2BE0]">
      <Navbar />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-7 space-y-6">
        {/* Hero Telemetry Header */}
        <section className="rounded-3xl p-6 sm:p-7 bg-gradient-to-br from-[#160B3B] via-[#281563] to-[#5B2BE0] text-white border border-purple-400/20 relative overflow-hidden shadow-[0_20px_50px_rgba(30,16,80,0.16)]">
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-purple-400/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 left-1/3 w-72 h-72 bg-indigo-400/15 rounded-full blur-3xl pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center space-x-2 text-xs font-semibold px-3 py-1 rounded-full border mb-2.5 bg-white/10 text-purple-100 border-white/20 backdrop-blur-md">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                <span>Trust &amp; Safety Operations • {user?.role}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                ByteMed Clinical Governance Console
              </h1>
              <p className="text-sm text-purple-100/90 mt-1 max-w-2xl leading-relaxed">
                Review physician licenses, resolve clinical safety reports, monitor skin-tone AI fairness, and audit platform events.
              </p>
            </div>

            <button
              type="button"
              onClick={fetchAdminWorkspace}
              className="px-4 py-2.5 rounded-xl bg-white/12 hover:bg-white/22 border border-white/25 text-xs font-bold text-white flex items-center gap-2 transition cursor-pointer self-start md:self-auto backdrop-blur-md shadow-xs"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Telemetry</span>
            </button>
          </div>

          {/* 4 Interactive Ops Metrics Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mt-6 pt-6 border-t border-white/15 relative z-10">
            <button
              type="button"
              onClick={() => selectTab('fairness')}
              className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/15 hover:border-white/30 backdrop-blur-md transition cursor-pointer group"
            >
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Platform AI &amp; Health</span>
                <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Activity className="w-3.5 h-3.5 text-emerald-300" />
                </span>
              </div>
              {loading && !opsMetrics ? (
                <div className="h-6 w-32 bg-white/15 rounded-md animate-pulse mt-2" />
              ) : (
                <div className="flex items-center gap-2 mt-1.5">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      isHealthy ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                    }`}
                  />
                  <span className={`text-lg font-extrabold tracking-tight ${isHealthy ? 'text-emerald-300' : 'text-amber-200'}`}>
                    {formatOpsStatus(sysRaw)}
                  </span>
                </div>
              )}
              <div className="text-[11px] text-purple-200/90 mt-1.5 flex items-center gap-1.5 flex-wrap">
                <span>Triage Conf: {Math.round((opsMetrics?.aiRouter?.avgConfidence || 0.85) * 100)}%</span>
                <span>•</span>
                <span className={isLlmLive ? 'text-emerald-300 font-semibold' : 'text-amber-200 font-semibold'}>
                  {formatOpsStatus(llmRaw)}
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectTab('verifications')}
              className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/15 hover:border-white/30 backdrop-blur-md transition cursor-pointer group"
            >
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Physician Pool</span>
                <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Users className="w-3.5 h-3.5 text-amber-300" />
                </span>
              </div>
              {loading && !opsMetrics ? (
                <div className="h-6 w-24 bg-white/15 rounded-md animate-pulse mt-2" />
              ) : (
                <div className="text-xl font-extrabold mt-1.5 tabular-nums">
                  {opsMetrics?.doctors?.verified ?? 0} Verified
                </div>
              )}
              <div className="text-[11px] text-purple-200/90 mt-1.5">
                {pendingDoctorsCount} pending review • {opsMetrics?.doctors?.onlineAvailable ?? 0} live online
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectTab('cases')}
              className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/15 hover:border-white/30 backdrop-blur-md transition cursor-pointer group"
            >
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Moderation Queue</span>
                <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-300" />
                </span>
              </div>
              {loading && !opsMetrics ? (
                <div className="h-6 w-24 bg-white/15 rounded-md animate-pulse mt-2" />
              ) : (
                <div className="text-xl font-extrabold mt-1.5 tabular-nums">
                  {pendingCasesCount} Pending
                </div>
              )}
              <div className="text-[11px] text-purple-200/90 mt-1.5">
                {cases.length} total safety reports logged
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectTab('audit')}
              className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/16 border border-white/15 hover:border-white/30 backdrop-blur-md transition cursor-pointer group"
            >
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Clinical Velocity</span>
                <span className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center group-hover:scale-105 transition-transform">
                  <Brain className="w-3.5 h-3.5 text-purple-200" />
                </span>
              </div>
              {loading && !opsMetrics ? (
                <div className="h-6 w-28 bg-white/15 rounded-md animate-pulse mt-2" />
              ) : (
                <div className="text-xl font-extrabold mt-1.5 tabular-nums">
                  {opsMetrics?.queries?.answerRate ?? 0}% Answered
                </div>
              )}
              <div className="text-[11px] text-purple-200/90 mt-1.5">
                {opsMetrics?.audit?.eventsLast24h ?? 0} audit events (last 24h)
              </div>
            </button>
          </div>
        </section>

        {/* Navigation Tabs + Quick Search / Filter Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap p-1.5 rounded-2xl bg-white/95 backdrop-blur-sm border border-purple-200/80 shadow-xs gap-1">
            <button
              type="button"
              onClick={() => selectTab('verifications')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${activeTab === 'verifications'
                  ? 'bg-[#5B2BE0] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50/60'
                }`}
            >
              <FileCheck className="w-4 h-4" />
              <span>Doctor Verifications</span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
                activeTab === 'verifications' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
              }`}>
                {pendingDoctorsCount} Pending
              </span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('cases')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${activeTab === 'cases'
                  ? 'bg-[#5B2BE0] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50/60'
                }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Moderation Cases</span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
                activeTab === 'cases' ? 'bg-white/20 text-white' : 'bg-rose-100 text-rose-700'
              }`}>
                {pendingCasesCount} Open
              </span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('audit')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${activeTab === 'audit'
                  ? 'bg-[#5B2BE0] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50/60'
                }`}
            >
              <ScrollText className="w-4 h-4" />
              <span>Audit Trail ({auditTrail.length})</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('fairness')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${activeTab === 'fairness'
                  ? 'bg-[#5B2BE0] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50/60'
                }`}
            >
              <Scale className="w-4 h-4" />
              <span>AI &amp; Fairness Audit</span>
            </button>
          </div>

          {activeTab !== 'fairness' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={
                    activeTab === 'verifications'
                      ? 'Search doctors or specialty...'
                      : activeTab === 'cases'
                      ? 'Search severity or reason...'
                      : 'Filter actions or actors...'
                  }
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-purple-200/80 bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] shadow-xs"
                />
              </div>

              <div className="inline-flex p-1 rounded-xl bg-white border border-purple-200/75 shadow-xs gap-1 text-[11px] font-bold">
                {(activeTab === 'verifications'
                  ? [
                      { id: 'ALL', label: 'All' },
                      { id: 'PENDING', label: 'Pending' },
                      { id: 'VERIFIED', label: 'Verified' },
                      { id: 'SUSPENDED', label: 'Suspended' },
                    ]
                  : activeTab === 'cases'
                  ? [
                      { id: 'ALL', label: 'All' },
                      { id: 'PENDING_TRIAGE', label: 'Open' },
                      { id: 'RESOLVED', label: 'Resolved' },
                    ]
                  : [
                      { id: 'ALL', label: 'All Events' },
                      { id: 'AI_SAFETY', label: 'AI Flags' },
                      { id: 'LIVE_SESSIONS', label: 'Sessions' },
                      { id: 'CLINICAL', label: 'Clinical' },
                    ]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStatusFilter(opt.id)}
                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                      statusFilter === opt.id
                        ? 'bg-[#5B2BE0] text-white'
                        : 'text-slate-600 hover:bg-purple-50 hover:text-[#5B2BE0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Tab 1: Verifications */}
        {activeTab === 'verifications' && (
          filteredDoctors.length === 0 ? (
            <div className="rounded-3xl p-12 text-center border border-purple-200/75 bg-white text-slate-500 text-sm shadow-xs">
              {loading
                ? 'Loading physician credential queue...'
                : 'No physician profiles match your current search or filter.'}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {filteredDoctors.map((doc) => {
                const initials = (doc.name || 'DR')
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <div
                    key={doc._id}
                    className={`bm-card-hover rounded-2xl p-5 border bg-white shadow-xs space-y-3.5 ${
                      doc.status === 'PENDING'
                        ? 'border-amber-300 ring-1 ring-amber-100'
                        : 'border-purple-200/75'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#5B2BE0] to-[#7C3AED] text-white font-extrabold text-sm flex items-center justify-center shadow-xs shrink-0">
                          {initials}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-extrabold text-base text-slate-900">Dr. {doc.name}</h3>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                                doc.status === 'VERIFIED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : doc.status === 'PENDING'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {doc.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {doc.email} • <span className="font-semibold text-slate-700">{doc.specialty || 'General'}</span>
                          </p>
                        </div>
                      </div>
                      <RankBadge rank={doc.plusRank || 'Plus 1 (+)'} size="xs" patientFriendly={false} />
                    </div>

                    <div className="p-3 rounded-xl bg-[#F8F9FE] border border-purple-100 text-xs text-slate-700 flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <strong className="text-slate-900">Credentials:</strong>{' '}
                        <span className="font-mono text-slate-700">{doc.credentials || 'No license info provided'}</span>
                      </div>
                      {doc.credentials && (
                        <button
                          type="button"
                          onClick={() => handleCopyId(doc.credentials)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#5B2BE0] hover:bg-purple-50 transition cursor-pointer shrink-0"
                          title="Copy credentials"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={actionNotes[doc._id] || ''}
                      onChange={(e) => setActionNotes((prev) => ({ ...prev, [doc._id]: e.target.value }))}
                      placeholder="Optional admin verification notes..."
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                    />

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {doc.status !== 'VERIFIED' && (
                        <Button
                          size="sm"
                          variant="brand"
                          disabled={busyId === doc._id}
                          isLoading={busyId === doc._id}
                          onClick={() => handleVerificationDecision(doc._id, 'VERIFIED')}
                          icon={CheckCircle2}
                        >
                          Verify Physician
                        </Button>
                      )}
                      {doc.status === 'PENDING' && (
                        <Button
                          size="sm"
                          variant="lightSecondary"
                          disabled={busyId === doc._id}
                          onClick={() => handleVerificationDecision(doc._id, 'REJECTED')}
                          icon={XCircle}
                        >
                          Reject
                        </Button>
                      )}
                      {doc.status !== 'SUSPENDED' && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === doc._id}
                          onClick={() => handleVerificationDecision(doc._id, 'SUSPENDED')}
                          icon={Ban}
                        >
                          Suspend
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}

        {/* Tab 2: Moderation Cases */}
        {activeTab === 'cases' && (
          <div className="space-y-4">
            {filteredCases.length === 0 ? (
              <div className="rounded-3xl p-12 text-center border border-purple-200/70 bg-white text-slate-600 text-sm shadow-xs">
                {cases.length === 0
                  ? 'No moderation reports submitted yet. Platform clinical content is currently clear.'
                  : 'No moderation cases match your current search or filter.'}
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {filteredCases.map((mod) => (
                  <div
                    key={mod._id}
                    className={`bm-card-hover rounded-2xl p-5 border border-l-4 bg-white shadow-xs space-y-3 ${
                      mod.status === 'PENDING_TRIAGE'
                        ? 'border-rose-300 border-l-rose-500 ring-1 ring-rose-100'
                        : 'border-slate-200 border-l-emerald-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-[#5B2BE0] border border-purple-200 text-xs font-bold">
                            {mod.targetType}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                            {mod.severity} • {mod.reasonCategory}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1.5">
                          {mod.reporterType === 'AI_SYSTEM'
                            ? `Auto-Flagged by ${mod.aiModelIdentifier || 'ByteMed AI Safety Guard'}`
                            : `Reported by ${mod.reporterId?.name || 'User'} (${mod.reporterId?.role || 'MEMBER'})`}{' '}
                          • {new Date(mod.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <span className={`text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg border ${
                        mod.status === 'PENDING_TRIAGE'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {mod.status}
                      </span>
                    </div>

                    <p className="p-3 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs text-slate-700 leading-relaxed">
                      {mod.description || 'No extra description provided.'}
                    </p>

                    {mod.status === 'PENDING_TRIAGE' && ['ADMIN', 'MODERATOR'].includes(user?.role) && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={actionNotes[mod._id] || ''}
                          onChange={(e) => setActionNotes((prev) => ({ ...prev, [mod._id]: e.target.value }))}
                          placeholder="Reviewer action notes..."
                          className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={busyId === mod._id}
                            onClick={() => handleModerationAction(mod._id, 'CONTENT_HIDDEN')}
                            icon={EyeOff}
                          >
                            Hide Content
                          </Button>
                          <Button
                            size="sm"
                            variant="lightSecondary"
                            disabled={busyId === mod._id}
                            onClick={() => handleModerationAction(mod._id, 'WARNING_ISSUED')}
                          >
                            Issue Warning
                          </Button>
                          {(mod.targetType === 'DOCTOR_PROFILE' || mod.targetType === 'USER') && (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busyId === mod._id}
                              onClick={() => handleModerationAction(mod._id, 'SUSPENSION')}
                              icon={Ban}
                            >
                              Suspend Account
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="lightSecondary"
                            disabled={busyId === mod._id}
                            onClick={() => handleModerationAction(mod._id, 'NONE')}
                          >
                            Dismiss Report
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Immutable Audit Trail Ledger */}
        {activeTab === 'audit' && (
          <div className="rounded-3xl border border-purple-200/80 bg-white shadow-xs overflow-hidden">
            {filteredAudit.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No audit events match your filter criteria.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredAudit.map((evt) => (
                  <div
                    key={evt._id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-[#FAF8FF] transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-mono font-bold px-2.5 py-0.5 rounded-lg border text-[11px] ${getAuditStyle(evt.action)}`}>
                          {evt.action}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px]">
                          {evt.actorRole || 'SYSTEM'}
                        </span>
                        {evt.actorId?.name && (
                          <span className="text-slate-800 font-semibold">
                            by {evt.actorId.name}
                          </span>
                        )}
                      </div>
                      <div className="text-slate-500 flex items-center gap-1.5 flex-wrap">
                        <span>Target:</span>
                        <span className="font-semibold text-slate-700">{evt.targetType || 'SYSTEM'}</span>
                        {evt.targetId && (
                          <button
                            type="button"
                            onClick={() => handleCopyId(evt.targetId)}
                            className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-purple-50 text-slate-600 hover:text-[#5B2BE0] transition cursor-pointer"
                            title="Copy target ObjectId"
                          >
                            #{String(evt.targetId).slice(-8)}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 flex items-center gap-1.5 shrink-0 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200/80">
                      <Clock className="w-3.5 h-3.5 text-[#5B2BE0]" />
                      <span>{new Date(evt.timestamp).toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Skin-Tone Fairness & Clinical AI Benchmark Audit */}
        {activeTab === 'fairness' && (() => {
          const rep = fairnessData?.report;
          const derived = fairnessData?.derived;
          const liveMl = fairnessData?.liveMl;
          const fitzEntries = Object.entries(rep?.fitzpatrickFairness || {});
          const monkEntries = Object.entries(rep?.monkSkinToneFairness || {});
          const recallEntries = Object.entries(rep?.perClassRecall || {}).sort((a, b) => Number(b[1]) - Number(a[1]));

          const FST_SWATCH = {
            'FST 3': '#E0AC69',
            'FST 4': '#C68642',
            'FST 5': '#8D5524',
            'FST 6': '#4B2C16',
          };
          const MST_SWATCH = {
            'MST 4': '#E5B887',
            'MST 5': '#CFA074',
            'MST 6': '#A36B40',
            'MST 7': '#7A4824',
            'MST 8': '#4D2B14',
          };

          if (!fairnessData?.available || !rep) {
            return (
              <div className="rounded-2xl p-10 text-center border border-purple-200/75 bg-white text-slate-600 text-sm">
                Skin-tone fairness benchmark report is not available yet. Run{' '}
                <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">evaluate_checkpoints.py</code>{' '}
                to populate <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">benchmark_report.json</code>.
              </div>
            );
          }

          return (
            <div className="space-y-6">
              {/* Top Provenance & Aggregate Accuracy Card */}
              <div className="rounded-3xl bg-white border border-purple-200/80 p-5 sm:p-6 shadow-xs space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#5B2BE0]">
                      <Sparkles className="w-4 h-4" />
                      <span>Indian Dermatology Holdout Evaluation ({rep.samplesEvaluated} Test Cases)</span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 mt-1">
                      Checkpoint: <span className="font-mono text-[#5B2BE0]">{rep.checkpoint}</span>
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Platt Temperature T={rep.temperature} • Concept-Bottleneck Abstention Gate ≥ {Math.round((derived?.confidenceAbstentionGate ?? 0.3) * 100)}%
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border ${liveMl?.online
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                    >
                      <Brain className="w-3.5 h-3.5" />
                      <span>
                        {liveMl?.online
                          ? `Live Inference ONLINE (${String(liveMl.device || 'cpu').toUpperCase()})`
                          : 'Offline Benchmark Audit'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-purple-100">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Top-1 Main Accuracy</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">
                      {(Number(rep.overallAccuracy || 0) * 100).toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Weighted F1: {(Number(rep.weightedF1 || 0) * 100).toFixed(1)}%</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-purple-100">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Macro AUROC</div>
                    <div className="text-2xl font-extrabold text-[#5B2BE0] mt-1">
                      {Number(rep.macroAUROC || 0).toFixed(3)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">8-class discriminative rank</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-purple-100">
                    <div className="text-[11px] font-bold uppercase text-slate-500">Sub-Class Accuracy</div>
                    <div className="text-2xl font-extrabold text-slate-900 mt-1">
                      {(Number(rep.subClassAccuracy || 0) * 100).toFixed(1)}%
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Sub-Class Weighted F1: {(Number(rep.subClassWeightedF1 || 0) * 100).toFixed(1)}%</div>
                  </div>
                  <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200">
                    <div className="text-[11px] font-bold uppercase text-emerald-800">Darker-Skin Parity (FST 5–6)</div>
                    <div className="text-2xl font-extrabold text-emerald-800 mt-1">
                      {derived?.darkerFitzpatrickParity != null
                        ? `${(derived.darkerFitzpatrickParity * 100).toFixed(1)}%`
                        : 'N/A'}
                    </div>
                    <div className="text-[11px] text-emerald-700 mt-0.5">
                      MST 6–8 avg: {derived?.darkerMonkParity != null ? `${(derived.darkerMonkParity * 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Dual Parity Grid: Fitzpatrick vs Monk Skin Tone */}
              <div className="grid lg:grid-cols-2 gap-6">
                <div className="rounded-3xl bg-white border border-purple-200/80 p-5 sm:p-6 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Fitzpatrick Phototype Parity</h3>
                      <p className="text-xs text-slate-500">DermaCon-IN FST 3–6 accuracy across darker Indian phototypes</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-[#5B2BE0] text-[11px] font-bold">
                      Spread: {((derived?.fitzpatrickSpread || 0) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="space-y-3">
                    {fitzEntries.map(([label, metric]) => {
                      const pct = Math.round(Number(metric?.accuracy || 0) * 1000) / 10;
                      const count = Number(metric?.count || 0);
                      return (
                        <div key={label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: FST_SWATCH[label] || '#94A3B8' }}
                              />
                              <span className="text-slate-800 font-bold">{label}</span>
                              <span className="text-slate-500 font-normal">n={count}</span>
                              {count < 50 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                                  Small Cohort
                                </span>
                              )}
                            </div>
                            <span className="font-mono font-bold text-slate-900">{pct.toFixed(1)}%</span>
                          </div>
                          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${pct >= 68 ? 'bg-emerald-500' : pct >= 55 ? 'bg-[#5B2BE0]' : 'bg-amber-500'
                                }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-3xl bg-white border border-purple-200/80 p-5 sm:p-6 shadow-xs space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Monk Skin Tone (MST) Equity</h3>
                      <p className="text-xs text-slate-500">10-point granular MST 4–8 validation on dark skin tones</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-[#5B2BE0] text-[11px] font-bold">
                      Spread: {((derived?.monkSpread || 0) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="space-y-3">
                    {monkEntries.map(([label, metric]) => {
                      const pct = Math.round(Number(metric?.accuracy || 0) * 1000) / 10;
                      const count = Number(metric?.count || 0);
                      return (
                        <div key={label} className="space-y-1">
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-slate-300 shrink-0"
                                style={{ backgroundColor: MST_SWATCH[label] || '#94A3B8' }}
                              />
                              <span className="text-slate-800 font-bold">{label}</span>
                              <span className="text-slate-500 font-normal">n={count}</span>
                              {count < 50 && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                                  Small Cohort
                                </span>
                              )}
                            </div>
                            <span className="font-mono font-bold text-slate-900">{pct.toFixed(1)}%</span>
                          </div>
                          <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${pct >= 68 ? 'bg-emerald-500' : pct >= 55 ? 'bg-[#5B2BE0]' : 'bg-amber-500'
                                }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Per-Class Recall Audit */}
              <div className="rounded-3xl bg-white border border-purple-200/80 p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-[#5B2BE0]" />
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900">Per-Class Sensitivity (Recall) Breakdown</h3>
                      <p className="text-xs text-slate-500">
                        Monitors minority & high-risk classes; Neoplasms trigger automatic priority clinician escalation (≥15% probability).
                      </p>
                    </div>
                  </div>
                </div>
                <div className="grid md:grid-cols-2 gap-x-8 gap-y-3">
                  {recallEntries.map(([clsName, recallVal]) => {
                    const pct = Math.round(Number(recallVal || 0) * 1000) / 10;
                    const isCriticalClass = /Neoplasm/i.test(clsName);
                    return (
                      <div key={clsName} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="text-slate-800 flex items-center gap-1.5">
                            <span>{clsName}</span>
                            {isCriticalClass && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold">
                                Priority Triage
                              </span>
                            )}
                          </span>
                          <span className="font-mono font-bold text-slate-900">{pct.toFixed(1)}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pct >= 65
                                ? 'bg-emerald-500'
                                : pct >= 40
                                  ? 'bg-[#5B2BE0]'
                                  : 'bg-rose-400'
                              }`}
                            style={{ width: `${Math.min(100, Math.max(3, pct))}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}
      </main>
    </div>
  );
};

export default AdminDashboard;
