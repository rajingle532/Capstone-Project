import React, { useState, useEffect, useContext, useCallback } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import api from '../api';
import { getSocket } from '../socket';
import Navbar from '../components/Navbar';
import { useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  AlertTriangle,
  Video,
  Clock,
  CheckCircle2,
  MessageSquare,
  Sparkles,
  RefreshCw,
  Award,
  TrendingUp,
  FileCheck,
  Star,
  Search,
  PhoneIncoming,
  PhoneOff,
  X,
  ArrowUpDown
} from 'lucide-react';
import { RankBadge, parseRankLevel, Button } from '../components/ui';
import DoctorQueryCard from '../components/doctor/DoctorQueryCard';
import ReputationModal from '../components/doctor/ReputationModal';
import SessionsHistoryView from '../components/doctor/SessionsHistoryView';
import { DEMO_MODE_ENABLED } from '../utils/demoAccounts';

const CATEGORIES = ['All', 'General', 'Cardiology', 'Dermatology', 'Neurology', 'Pediatrics', 'Orthopedics'];

function getCasePriorityScore(q, responses = []) {
  const isEmergency =
    q.aiTriage?.isEmergency ||
    q.aiCategorization?.isEmergency ||
    q.aiCategorization?.urgencyLevel === 'CRITICAL_EMERGENCY';
  const hasPendingFollowUp = (q.followUps || []).some((fu) => !fu.reply || !fu.reply.trim());
  const isUnanswered = responses.length === 0;
  const isElevated = q.aiCategorization?.urgencyLevel === 'ELEVATED';

  let score = 0;
  if (isEmergency) score += 1000;
  if (hasPendingFollowUp) score += 400;
  if (isUnanswered) score += 250;
  if (isElevated) score += 100;
  if (q.status === 'RESOLVED' || q.status === 'CLOSED') score -= 500;
  return score;
}

const DoctorDashboard = () => {
  const { user, updateUser } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();

  const doctorId = user?.id || user?._id;
  const doctorStatus = user?.status;

  const [workspaceMode, setWorkspaceMode] = useState('triage'); // 'triage' | 'sessions'
  const [queries, setQueries] = useState([]);
  const [allResponsesMap, setAllResponsesMap] = useState({});
  const [loadingFeed, setLoadingFeed] = useState(true);

  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'urgent' | 'unanswered' | 'followups' | 'my-contributions'
  const [sortBy, setSortBy] = useState('priority'); // 'priority' | 'newest' | 'active'
  const [showResolved, setShowResolved] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const availability = user?.availability || 'OFFLINE';
  const [approving, setApproving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [onboardingSpecialty, setOnboardingSpecialty] = useState(user?.specialty || 'General');
  const [onboardingLicense, setOnboardingLicense] = useState('');
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const [reputationData, setReputationData] = useState(null);
  const [reputationModalOpen, setReputationModalOpen] = useState(false);

  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const [incomingCall, setIncomingCall] = useState(null);
  const [activeSession, setActiveSession] = useState(null);
  const [callActionBusy, setCallActionBusy] = useState(false);

  const hasIncomingCall = Boolean(incomingCall);

  const fetchReputation = async () => {
    if (!doctorId || doctorStatus !== 'VERIFIED') return;
    try {
      const { data } = await api.get(`/reputation/doctor/${doctorId}`);
      setReputationData(data);
      if (data?.doctor) {
        updateUser({
          plusRank: data.doctor.plusRank,
          rankNumber: data.doctor.rankNumber,
          totalReputationScore: data.doctor.totalReputationScore,
          averageAiScore: data.doctor.averageAiScore,
          averagePatientRating: data.doctor.averagePatientRating,
          availability: data.doctor.availability || user?.availability || 'OFFLINE'
        });
      }
    } catch (err) {
      console.error('Error fetching doctor reputation:', err);
    }
  };

  const fetchSessions = async () => {
    if (!doctorId || doctorStatus !== 'VERIFIED') return;
    setLoadingSessions(true);
    try {
      const { data } = await api.get(`/doctors/${doctorId}/sessions`);
      setSessions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching doctor sessions:', err);
    } finally {
      setLoadingSessions(false);
    }
  };

  const fetchQueries = useCallback(async () => {
    if (doctorStatus !== 'VERIFIED') return;
    setLoadingFeed(true);
    try {
      const url =
        selectedCategory === 'All'
          ? '/queries'
          : `/queries?category=${encodeURIComponent(selectedCategory)}`;
      const { data } = await api.get(url);
      const list = Array.isArray(data) ? data : [];
      setQueries(list);

      // Single-pass response map hydration (DoctorQueryCard consumes this prop directly, eliminating duplicate N+1)
      const responsePromises = list.map((q) =>
        api.get(`/responses/query/${q._id}`).catch(() => ({ data: [] }))
      );
      const results = await Promise.all(responsePromises);
      const respMap = {};
      list.forEach((q, idx) => {
        respMap[q._id] = results[idx]?.data || [];
      });
      setAllResponsesMap(respMap);
    } catch (err) {
      console.error('Error fetching queries:', err);
      toast.error('Failed to load clinical triage feed');
    } finally {
      setLoadingFeed(false);
    }
  }, [doctorStatus, selectedCategory, toast]);

  // Targeted refresh for a single query after reply, revise, endorse, or follow-up reply
  const handleCaseMutated = async (queryId) => {
    try {
      const [qRes, rRes] = await Promise.all([
        api.get(`/queries/${queryId}`),
        api.get(`/responses/query/${queryId}`)
      ]);
      setQueries((prev) => prev.map((q) => (q._id === queryId ? qRes.data : q)));
      setAllResponsesMap((prev) => ({ ...prev, [queryId]: rRes.data || [] }));
      fetchReputation();
    } catch {
      fetchQueries();
    }
  };

  useEffect(() => {
    if (doctorStatus !== 'VERIFIED' || !doctorId) return;
    let active = true;

    const loadInitial = async () => {
      try {
        const [qRes, repRes, sessRes] = await Promise.all([
          api.get(selectedCategory === 'All' ? '/queries' : `/queries?category=${encodeURIComponent(selectedCategory)}`),
          api.get(`/reputation/doctor/${doctorId}`).catch(() => ({ data: null })),
          api.get(`/doctors/${doctorId}/sessions`).catch(() => ({ data: [] }))
        ]);
        if (!active) return;

        const list = Array.isArray(qRes.data) ? qRes.data : [];
        setQueries(list);
        if (repRes.data) {
          setReputationData(repRes.data);
          if (repRes.data.doctor) {
            updateUser({
              plusRank: repRes.data.doctor.plusRank,
              rankNumber: repRes.data.doctor.rankNumber,
              totalReputationScore: repRes.data.doctor.totalReputationScore,
              averageAiScore: repRes.data.doctor.averageAiScore,
              averagePatientRating: repRes.data.doctor.averagePatientRating,
              availability: repRes.data.doctor.availability || 'OFFLINE'
            });
          }
        }
        setSessions(Array.isArray(sessRes.data) ? sessRes.data : []);

        const responsePromises = list.map((q) =>
          api.get(`/responses/query/${q._id}`).catch(() => ({ data: [] }))
        );
        const results = await Promise.all(responsePromises);
        if (!active) return;

        const respMap = {};
        list.forEach((q, idx) => {
          respMap[q._id] = results[idx]?.data || [];
        });
        setAllResponsesMap(respMap);
      } catch (err) {
        console.error('Error loading physician workspace:', err);
      } finally {
        if (active) setLoadingFeed(false);
      }
    };

    loadInitial();
    return () => {
      active = false;
    };
  }, [doctorStatus, doctorId, selectedCategory, updateUser]);

  // Presence Heartbeat + Incoming Consultation Polling
  useEffect(() => {
    if (doctorStatus !== 'VERIFIED' || !doctorId || availability === 'OFFLINE') return;

    const sendHeartbeat = () => {
      api.put(`/doctors/${doctorId}/heartbeat`).catch(() => {});
    };

    const pollIncomingCall = async () => {
      try {
        const [{ data }, activeRes] = await Promise.all([
          api.get(`/doctors/${doctorId}/incoming-call`),
          api.get(`/doctors/${doctorId}/active-session`).catch(() => ({ data: null }))
        ]);
        if (data?.incoming && data?.session) {
          setIncomingCall(data.session);
          setActiveSession(null);
        } else {
          setIncomingCall(null);
          if (activeRes?.data?.active && activeRes.data.session?.status === 'IN_SESSION') {
            setActiveSession(activeRes.data.session);
          } else {
            setActiveSession(null);
          }
        }
      } catch {
        // Silent background poll
      }
    };

    sendHeartbeat();
    pollIncomingCall();

    const heartbeatTimer = setInterval(sendHeartbeat, 20000);
    const callTimer = setInterval(pollIncomingCall, 3000);

    const socket = getSocket();
    socket.emit('register-user', { userId: doctorId, role: 'DOCTOR' });
    const onCallIncoming = () => pollIncomingCall();
    const onQueueSync = () => {
      fetchQueries();
    };
    socket.on('call:incoming', onCallIncoming);
    socket.on('query:created', onQueueSync);
    socket.on('query:updated', onQueueSync);

    return () => {
      clearInterval(heartbeatTimer);
      clearInterval(callTimer);
      socket.off('call:incoming', onCallIncoming);
      socket.off('query:created', onQueueSync);
      socket.off('query:updated', onQueueSync);
    };
  }, [doctorStatus, doctorId, availability, fetchQueries]);

  // Smooth local countdown tick while an incoming call alert is ringing
  useEffect(() => {
    if (!hasIncomingCall) return;
    const tick = setInterval(() => {
      setIncomingCall((prev) => {
        if (!prev) return null;
        if (prev.timeRemainingSeconds <= 1) return null;
        return { ...prev, timeRemainingSeconds: prev.timeRemainingSeconds - 1 };
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [hasIncomingCall]);

  const handleReleaseActiveSession = async () => {
    setCallActionBusy(true);
    try {
      await api.post(`/doctors/${doctorId}/end-session`, {
        durationSeconds: 0,
        clinicalNotes: '',
        prescribedRecommendations: ''
      });
      setActiveSession(null);
      setIncomingCall(null);
      updateUser({ availability: 'AVAILABLE' });
      toast.success('Consultation lock released. You are now AVAILABLE for patients.');
      fetchSessions();
    } catch {
      try {
        const { data } = await api.put(`/doctors/${doctorId}/availability`, { availability: 'AVAILABLE' });
        setActiveSession(null);
        updateUser({ availability: data.availability || 'AVAILABLE' });
        toast.success('Telehealth status reset to AVAILABLE.');
      } catch {
        toast.error('Could not reset availability lock.');
      }
    } finally {
      setCallActionBusy(false);
    }
  };

  const toggleAvailability = async () => {
    if (availability === 'RESERVED' && incomingCall) {
      toast.info('Accept or decline the ringing consultation request first.');
      return;
    }
    setToggling(true);
    const newState = availability === 'AVAILABLE' ? 'OFFLINE' : 'AVAILABLE';
    try {
      const { data } = await api.put(`/doctors/${doctorId}/availability`, { availability: newState });
      setActiveSession(null);
      if (data.availability === 'OFFLINE') setIncomingCall(null);
      updateUser({ availability: data.availability });
      toast.info(`Telehealth status set to ${data.availability}`);
    } catch {
      toast.error('Failed to update availability');
    } finally {
      setToggling(false);
    }
  };

  const handleAcceptIncomingCall = async () => {
    setCallActionBusy(true);
    try {
      const { data } = await api.post(`/doctors/${doctorId}/accept-call`);
      setIncomingCall(null);
      toast.success('Consultation accepted! Entering encrypted video room...');
      navigate(data.roomUrl);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Incoming call expired or was cancelled.');
      setIncomingCall(null);
    } finally {
      setCallActionBusy(false);
    }
  };

  const handleDeclineIncomingCall = async () => {
    setCallActionBusy(true);
    try {
      await api.post(`/doctors/${doctorId}/decline-call`);
      setIncomingCall(null);
      updateUser({ availability: 'AVAILABLE' });
      toast.info('Consultation declined. You remain available.');
      fetchSessions();
    } catch {
      toast.error('Failed to decline consultation');
    } finally {
      setCallActionBusy(false);
    }
  };

  const handleTestConsultation = async () => {
    try {
      const { data } = await api.post(`/doctors/${doctorId}/book`);
      toast.success('AV self-check session initialized! Launching video room...');
      navigate(data.roomUrl);
    } catch {
      toast.warning('Doctor already in consultation or unavailable.');
    }
  };

  const handleApproveAccount = async () => {
    try {
      setApproving(true);
      const { data } = await api.put(`/doctors/${doctorId}/approve`);
      updateUser({ status: data.status || 'VERIFIED' });
      toast.success('Physician license verified successfully!');
      navigate('/doctor');
    } catch {
      toast.error('Failed to approve account');
    } finally {
      setApproving(false);
    }
  };

  const docStats = reputationData?.doctor;
  const rankLevel = parseRankLevel(docStats?.plusRank || user?.plusRank);
  const rankProgress = reputationData?.ranking?.progressPercent ?? Math.round((rankLevel / 8) * 100);
  const pointsNeeded = reputationData?.ranking?.pointsNeeded;
  const nextRankName = reputationData?.ranking?.nextRank?.name;

  // PENDING VERIFICATION SCREEN — Harmonized ByteMed Clinical Light + Purple
  if (user?.status === 'PENDING') {
    return (
      <div className="min-h-[100dvh] bg-[#F6F4FE] flex flex-col font-sans text-slate-800">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-xl w-full bg-white rounded-3xl p-8 sm:p-10 border border-purple-200/80 text-center relative overflow-hidden shadow-[0_20px_50px_rgba(30,16,80,0.10)] space-y-6">
            <div className="absolute -top-16 -right-16 w-48 h-48 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto shadow-xs">
              <Clock className="w-8 h-8 animate-spin" />
            </div>

            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold mb-2">
                Verification Queue
              </span>
              <h2 className="text-2xl font-extrabold text-slate-900">Credentials Under Admin Review</h2>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Dr. {user.name}, your medical license and credentials have been submitted for verification. Patient clinical communication unlocks immediately upon verification.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-purple-200/70 text-left space-y-3">
              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Verification Pipeline Progress
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-slate-700">
                  <div className="flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span className="font-semibold">Identity & Account Setup</span>
                  </div>
                  <span className="text-emerald-700 font-bold">Completed</span>
                </div>
                <div className="flex items-center justify-between text-amber-800">
                  <div className="flex items-center space-x-2">
                    <Clock className="w-4 h-4 text-amber-600" />
                    <span className="font-semibold">Credential & Medical License Review</span>
                  </div>
                  <span className="text-amber-700 font-bold">In Queue</span>
                </div>
                <div className="flex items-center justify-between text-slate-400">
                  <div className="flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Verified Physician Privileges</span>
                  </div>
                  <span>Pending</span>
                </div>
              </div>

              <div className="mt-3 pt-3 border-t border-slate-200 flex justify-between items-center text-xs text-slate-600">
                <span>Submitted License:</span>
                <span className="font-mono font-semibold text-[#5B2BE0] truncate max-w-[220px]">
                  {user.credentials || 'MD Verification File'}
                </span>
              </div>
            </div>

            {DEMO_MODE_ENABLED ? (
              <div className="p-5 rounded-2xl bg-purple-50/70 border border-purple-200 text-left space-y-3">
                <div className="flex items-center space-x-2 text-[#5B2BE0] font-extrabold text-xs">
                  <Sparkles className="w-4 h-4" />
                  <span>Prototype Admin Fast-Track</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Simulate instant administrative verification to unlock the Physician Command Center, triage queue, follow-ups, and live consultations.
                </p>
                <Button
                  variant="brand"
                  size="md"
                  isLoading={approving}
                  onClick={handleApproveAccount}
                  className="w-full"
                  icon={CheckCircle2}
                >
                  Simulate Admin Verification Approval
                </Button>
              </div>
            ) : (
              <div className="p-5 rounded-2xl bg-[#F8F9FE] border border-purple-200/80 text-left space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                    Medical License Details
                  </span>
                  <button
                    type="button"
                    disabled={refreshingStatus}
                    onClick={async () => {
                      setRefreshingStatus(true);
                      try {
                        const { data } = await api.get('/auth/me');
                        if (data?.user) {
                          updateUser(data.user);
                          if (data.user.status === 'VERIFIED') {
                            toast.success('Your medical credentials have been approved!');
                          } else {
                            toast.info('Your application is still in the Admin review queue.');
                          }
                        }
                      } catch {
                        toast.error('Could not check verification status right now.');
                      } finally {
                        setRefreshingStatus(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5B2BE0] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
                    <span>Refresh Status</span>
                  </button>
                </div>
                {String(user?.credentials || '').includes('Google OAuth Onboarding') && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                    Action Needed: Add your official Medical License # below so our Administrator can verify your account.
                  </div>
                )}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!onboardingLicense.trim()) {
                      toast.error('Please enter your official Medical License Number.');
                      return;
                    }
                    setSavingOnboarding(true);
                    try {
                      const { data } = await api.put('/doctors/me/onboarding', {
                        specialty: onboardingSpecialty,
                        licenseNumber: onboardingLicense.trim(),
                      });
                      if (data?.doctor) {
                        updateUser({
                          specialty: data.doctor.specialty,
                          credentials: data.doctor.credentials,
                        });
                      }
                      toast.success('Credentials updated cleanly for Administrator review.');
                      setOnboardingLicense('');
                    } catch (err) {
                      toast.error(err?.response?.data?.message || 'Unable to update credentials.');
                    } finally {
                      setSavingOnboarding(false);
                    }
                  }}
                  className="grid sm:grid-cols-3 gap-2.5 pt-1"
                >
                  <select
                    value={onboardingSpecialty}
                    onChange={(e) => setOnboardingSpecialty(e.target.value)}
                    aria-label="Primary Specialty"
                    className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                  >
                    {CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={onboardingLicense}
                    onChange={(e) => setOnboardingLicense(e.target.value)}
                    placeholder="Update License # (e.g. MD-2026-4410)"
                    className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                  />
                  <Button
                    type="submit"
                    variant="brand"
                    size="sm"
                    isLoading={savingOnboarding}
                    className="w-full"
                    icon={FileCheck}
                  >
                    Save License
                  </Button>
                </form>
                <p className="text-[11px] text-slate-500">
                  Your license is verified manually by a ByteMed Platform Administrator before unlocking clinical replies and live video calls.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Computed counts & filtered/sorted feed
  const urgentCount = queries.filter(
    (q) =>
      q.aiTriage?.isEmergency ||
      q.aiCategorization?.isEmergency ||
      q.aiCategorization?.urgencyLevel === 'CRITICAL_EMERGENCY'
  ).length;
  const unansweredCount = queries.filter((q) => (allResponsesMap[q._id] || []).length === 0).length;
  const pendingFollowUpCount = queries.filter((q) =>
    (q.followUps || []).some((fu) => !fu.reply || !fu.reply.trim())
  ).length;
  const myAnsweredCount = queries.filter((q) =>
    (allResponsesMap[q._id] || []).some((r) => (r.doctorId?._id || r.doctorId) === doctorId)
  ).length;
  const resolvedCount = queries.filter((q) => q.status === 'RESOLVED' || q.status === 'CLOSED').length;

  const filteredQueries = queries
    .filter((q) => {
      if (!showResolved && (q.status === 'RESOLVED' || q.status === 'CLOSED')) {
        return false;
      }

      if (searchQuery.trim()) {
        const term = searchQuery.toLowerCase();
        const matches =
          q.title?.toLowerCase().includes(term) ||
          q.description?.toLowerCase().includes(term) ||
          q.category?.toLowerCase().includes(term);
        if (!matches) return false;
      }

      const responses = allResponsesMap[q._id] || [];
      const myResp = responses.find((r) => (r.doctorId?._id || r.doctorId) === doctorId);
      const isEmergency =
        q.aiTriage?.isEmergency ||
        q.aiCategorization?.isEmergency ||
        q.aiCategorization?.urgencyLevel === 'CRITICAL_EMERGENCY';
      const hasPendingFollowUp = (q.followUps || []).some((fu) => !fu.reply || !fu.reply.trim());

      if (activeTab === 'urgent') return isEmergency;
      if (activeTab === 'unanswered') return responses.length === 0;
      if (activeTab === 'followups') return hasPendingFollowUp;
      if (activeTab === 'my-contributions') return Boolean(myResp);

      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'newest') {
        return new Date(b.createdAt) - new Date(a.createdAt);
      }
      if (sortBy === 'active') {
        const activityA = (allResponsesMap[a._id] || []).length + (a.followUps || []).length;
        const activityB = (allResponsesMap[b._id] || []).length + (b.followUps || []).length;
        if (activityB !== activityA) return activityB - activityA;
        return new Date(b.createdAt) - new Date(a.createdAt);
      }
      // Default: Priority Triage
      const priA = getCasePriorityScore(a, allResponsesMap[a._id] || []);
      const priB = getCasePriorityScore(b, allResponsesMap[b._id] || []);
      if (priB !== priA) return priB - priA;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

  const handleResetFilters = () => {
    setActiveTab('all');
    setSelectedCategory('All');
    setSearchQuery('');
    setShowResolved(true);
    setSortBy('priority');
  };

  return (
    <div className="min-h-[100dvh] bg-[#F6F4FE] flex flex-col font-sans text-slate-800 selection:bg-purple-100 selection:text-[#5B2BE0]">
      <Navbar />

      <main className="flex-1 max-w-[1780px] w-full mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-6 sm:py-8 space-y-6">
        {/* =====================================================================
            LIVE INCOMING PATIENT CONSULTATION BANNER
           ===================================================================== */}
        {incomingCall && (
          <div
            role="alert"
            className="rounded-2xl p-5 bg-gradient-to-r from-emerald-600 via-teal-600 to-[#5B2BE0] text-white shadow-xl border border-emerald-400/50 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="flex items-start sm:items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <PhoneIncoming className="w-6 h-6 text-emerald-200 animate-bounce" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/20">
                    Incoming Live Telehealth Request
                  </span>
                  <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
                    {incomingCall.timeRemainingSeconds}s remaining
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold mt-1">
                  {incomingCall.patient?.name || 'Patient'} is requesting an immediate video consultation
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                disabled={callActionBusy}
                onClick={handleDeclineIncomingCall}
                className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-rose-600 text-white border border-white/25 text-xs sm:text-sm font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <PhoneOff className="w-4 h-4" />
                <span>Decline</span>
              </button>
              <button
                type="button"
                disabled={callActionBusy}
                onClick={handleAcceptIncomingCall}
                className="px-5 py-2.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 text-xs sm:text-sm font-extrabold flex items-center gap-2 shadow-lg transition cursor-pointer disabled:opacity-50"
              >
                <Video className="w-4 h-4 text-emerald-600" />
                <span>Accept &amp; Join Call</span>
              </button>
            </div>
          </div>
        )}

        {/* ACTIVE / STUCK CONSULTATION RECOVERY BANNER */}
        {!incomingCall && (activeSession || availability === 'RESERVED') && (
          <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-amber-50 to-purple-50 border border-amber-300 text-slate-900 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <Video className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  {activeSession
                    ? `Active Consultation with ${activeSession.patientId?.name || 'Patient'}`
                    : 'Your Telehealth Room is Currently Reserved'}
                </p>
                <p className="text-xs text-slate-600">
                  Rejoin the active video room or release this session lock to become Available for new patients.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate(activeSession?.roomUrl || `/room/${doctorId}`)}
                className="px-3.5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4920BF] text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Rejoin Room</span>
              </button>
              <button
                type="button"
                disabled={callActionBusy}
                onClick={handleReleaseActiveSession}
                className="px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Release &amp; Go Available
              </button>
            </div>
          </div>
        )}

        {/* =====================================================================
            1. EXECUTIVE PHYSICIAN HERO COCKPIT — Unified ByteMed Royal Purple
           ===================================================================== */}
        <section className="rounded-3xl p-6 sm:p-8 bg-gradient-to-br from-[#160B3B] via-[#281563] to-[#5B2BE0] text-white border border-purple-400/20 relative overflow-hidden shadow-[0_20px_50px_rgba(30,16,80,0.18)]">
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-purple-400/20 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 left-1/4 w-80 h-80 bg-indigo-400/15 rounded-full blur-3xl pointer-events-none" />

          {/* Top Row: Doctor Bio + Status Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 relative z-10">
            <div className="flex items-start sm:items-center space-x-4">
              <div className="relative">
                <div className="w-16 h-16 rounded-2xl bg-white/15 border border-white/25 backdrop-blur-md flex items-center justify-center text-white font-extrabold text-xl shadow-lg">
                  {user.name?.split(' ').map((n) => n[0]).join('').slice(0, 2)}
                </div>
                <span
                  className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-[#281563] ${
                    availability === 'AVAILABLE'
                      ? 'bg-emerald-400'
                      : availability === 'RESERVED'
                      ? 'bg-amber-400'
                      : 'bg-slate-400'
                  }`}
                />
              </div>

              <div>
                <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    Dr. {user.name}
                  </h1>
                  <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-400/30 text-xs font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Board Verified</span>
                  </span>
                  {user.specialty && (
                    <span className="px-2.5 py-0.5 rounded-full bg-white/15 text-purple-100 border border-white/20 text-xs font-semibold">
                      {user.specialty}
                    </span>
                  )}
                </div>

                <div className="flex items-center space-x-3 mt-2 text-xs text-purple-100/90 flex-wrap gap-y-1.5">
                  <span className="font-medium">
                    {docStats?.credentials || user.credentials || 'Licensed Medical Practitioner'}
                  </span>
                  <span className="opacity-50">•</span>
                  <RankBadge
                    rank={docStats?.plusRank || user.plusRank || 'Plus 1 (+)'}
                    size="xs"
                    showTitle={true}
                    patientFriendly={false}
                  />
                </div>
              </div>
            </div>

            {/* Quick Actions & Live Telehealth Toggle */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setReputationModalOpen(true)}
                className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white flex items-center space-x-2 transition cursor-pointer backdrop-blur-md"
              >
                <Award className="w-4 h-4 text-amber-300" />
                <span>Rank &amp; Ledger</span>
              </button>

              {/* Telehealth Availability Switch */}
              <div className="flex items-center space-x-2 p-1.5 rounded-xl bg-white/10 border border-white/20 backdrop-blur-md">
                <span className="text-[11px] font-semibold text-purple-200 uppercase tracking-wider pl-2">
                  Telehealth:
                </span>
                <button
                  type="button"
                  disabled={toggling}
                  onClick={toggleAvailability}
                  className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    availability === 'AVAILABLE'
                      ? 'bg-emerald-400 text-slate-950 shadow-sm'
                      : availability === 'RESERVED'
                      ? 'bg-amber-300 text-slate-950'
                      : 'bg-white/15 text-purple-100 hover:bg-white/25'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      availability === 'AVAILABLE'
                        ? 'bg-emerald-800'
                        : availability === 'RESERVED'
                        ? 'bg-amber-800'
                        : 'bg-purple-200'
                    }`}
                  />
                  <span>{availability === 'AVAILABLE' ? 'Live (Available)' : availability}</span>
                </button>
              </div>

              {availability === 'AVAILABLE' && (
                <button
                  type="button"
                  onClick={handleTestConsultation}
                  className="px-3.5 py-2.5 rounded-xl bg-white text-[#5B2BE0] hover:bg-purple-50 text-xs font-bold flex items-center space-x-1.5 shadow-md transition cursor-pointer"
                  title="Launch isolated WebRTC Audio/Video self-check room"
                >
                  <Video className="w-4 h-4" />
                  <span>AV Room Check</span>
                </button>
              )}
            </div>
          </div>

          {/* 4 Live KPI Cards Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mt-6 pt-6 border-t border-white/15 relative z-10">
            {/* Stat 1: Live Reputation Tier & Progress */}
            <button
              type="button"
              onClick={() => setReputationModalOpen(true)}
              className="p-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-left transition cursor-pointer backdrop-blur-md"
            >
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Reputation Tier</span>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-300" />
              </div>
              <div className="mt-1 flex items-baseline space-x-2">
                <span className="text-xl font-extrabold text-white tabular-nums">
                  {docStats?.totalReputationScore ?? user?.totalReputationScore ?? 100} pts
                </span>
                <span className="text-xs text-purple-200 font-semibold">Tier {rankLevel}/8</span>
              </div>
              <div className="mt-2 h-1.5 w-full rounded-full overflow-hidden bg-white/15">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300"
                  style={{ width: `${rankProgress}%` }}
                />
              </div>
              <div className="text-[11px] text-purple-200 mt-1.5 truncate">
                {nextRankName && pointsNeeded != null
                  ? `${pointsNeeded} pts to ${nextRankName}`
                  : 'Inspect ledger breakdown'}
              </div>
            </button>

            {/* Stat 2: Triage Queue */}
            <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md">
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Active Triage Queue</span>
                <Clock className="w-3.5 h-3.5 text-amber-300" />
              </div>
              <div className="mt-1 flex items-baseline space-x-2">
                <span className="text-xl font-extrabold text-white tabular-nums">{queries.length}</span>
                <span className="text-xs text-rose-200 font-semibold">({urgentCount} Critical)</span>
              </div>
              <div className="text-[11px] text-purple-200 mt-2 truncate">
                {unansweredCount} needs advice • {pendingFollowUpCount} follow-ups
              </div>
            </div>

            {/* Stat 3: Authored Advice & AI Score */}
            <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md">
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Advice &amp; AI Quality</span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              </div>
              <div className="mt-1 flex items-baseline space-x-2">
                <span className="text-xl font-extrabold text-emerald-300 tabular-nums">
                  {myAnsweredCount}
                </span>
                <span className="text-xs text-purple-100">cases answered</span>
              </div>
              <div className="text-[11px] text-purple-200 mt-2 truncate">
                Avg AI Score: {docStats?.averageAiScore ?? user?.averageAiScore ?? 90}%
              </div>
            </div>

            {/* Stat 4: Patient Rating & Live Sessions */}
            <div className="p-3.5 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md">
              <div className="text-xs font-semibold text-purple-100 flex items-center justify-between">
                <span>Helpfulness &amp; Consults</span>
                <Star className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
              </div>
              <div className="mt-1 flex items-baseline space-x-1.5">
                <span className="text-xl font-extrabold text-amber-300 tabular-nums">
                  {(docStats?.averagePatientRating ?? user?.averagePatientRating ?? 5.0).toFixed(1)}
                </span>
                <span className="text-xs text-purple-200">/ 5.0</span>
              </div>
              <div className="text-[11px] text-purple-200 mt-2 truncate">
                {docStats?.liveSessionsCount ?? sessions.filter((s) => s.status === 'COMPLETED').length} completed live sessions
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================================
            2. WORKSPACE MODE SWITCHER (TRIAGE QUEUE VS LIVE SESSIONS LOG)
           ===================================================================== */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex p-1.5 rounded-2xl bg-white border border-purple-200/80 shadow-xs">
            <button
              type="button"
              onClick={() => setWorkspaceMode('triage')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
                workspaceMode === 'triage'
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#5B2BE0]'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              <span>Clinical Triage Feed ({queries.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('sessions')}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition cursor-pointer ${
                workspaceMode === 'sessions'
                  ? 'bg-[#5B2BE0] text-white shadow-xs'
                  : 'text-slate-600 hover:text-[#5B2BE0]'
              }`}
            >
              <Video className="w-4 h-4" />
              <span>Live Sessions &amp; Notes ({sessions.length})</span>
            </button>
          </div>
        </div>

        {workspaceMode === 'sessions' ? (
          <SessionsHistoryView
            sessions={sessions}
            loading={loadingSessions}
            onRefresh={fetchSessions}
          />
        ) : (
          <div className="space-y-5">
            {/* =====================================================================
                3. TRIAGE FEED CONTROLS & TOOLBAR
               ===================================================================== */}
            <div className="rounded-2xl p-5 border border-purple-200/75 bg-white shadow-xs space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
                    <span>Community Clinical Triage Feed</span>
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-purple-50 text-[#5B2BE0] border border-purple-200">
                      Live Board
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Prioritized by clinical urgency, open patient follow-ups, and unanswered questions.
                  </p>
                </div>

                {/* Search + Sort Row */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search symptoms, titles, specialty..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs rounded-xl bg-slate-50 border border-slate-200 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <select
                      aria-label="Sort clinical inquiries"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="min-h-[40px] px-3 py-2 text-xs font-semibold rounded-xl bg-slate-50 border border-slate-200 text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] cursor-pointer"
                    >
                      <option value="priority">Sort: Priority Triage</option>
                      <option value="newest">Sort: Newest First</option>
                      <option value="active">Sort: Most Active</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Filter Tabs + Resolved Toggle + Refresh */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveTab('all')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                      activeTab === 'all'
                        ? 'bg-[#5B2BE0] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-purple-50 hover:text-[#5B2BE0]'
                    }`}
                  >
                    All Inquiries ({queries.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('urgent')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
                      activeTab === 'urgent'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-rose-700 bg-rose-50/70 hover:bg-rose-100 border border-rose-200'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Urgent Triage ({urgentCount})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('unanswered')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
                      activeTab === 'unanswered'
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-amber-800 bg-amber-50/80 hover:bg-amber-100 border border-amber-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Needs Advice ({unansweredCount})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('followups')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
                      activeTab === 'followups'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-indigo-700 bg-indigo-50/80 hover:bg-indigo-100 border border-indigo-200'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Follow-Ups Waiting ({pendingFollowUpCount})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('my-contributions')}
                    className={`px-3 py-1.5 rounded-xl font-semibold transition flex items-center space-x-1.5 cursor-pointer ${
                      activeTab === 'my-contributions'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>My Advice ({myAnsweredCount})</span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  {resolvedCount > 0 && (
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={showResolved}
                        onChange={(e) => setShowResolved(e.target.checked)}
                        className="rounded border-slate-300 text-[#5B2BE0] focus:ring-[#5B2BE0]"
                      />
                      <span>Show Resolved ({resolvedCount})</span>
                    </label>
                  )}

                  <button
                    type="button"
                    onClick={fetchQueries}
                    className="text-xs font-semibold text-slate-600 hover:text-[#5B2BE0] flex items-center space-x-1 px-2.5 py-1.5 rounded-xl hover:bg-purple-50 transition cursor-pointer"
                    title="Refresh Triage Feed"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingFeed ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Refresh</span>
                  </button>
                </div>
              </div>

              {/* Category Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs pt-1">
                {CATEGORIES.map((cat) => {
                  const isSelected = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3.5 py-1.5 rounded-xl font-semibold whitespace-nowrap transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#5B2BE0] text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* =====================================================================
                4. CLINICAL CASE CARDS GRID
               ===================================================================== */}
            {loadingFeed ? (
              <div className="grid md:grid-cols-2 gap-6">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-64 rounded-2xl border border-purple-200/70 bg-white animate-pulse p-6"
                  />
                ))}
              </div>
            ) : filteredQueries.length === 0 ? (
              <div className="rounded-2xl p-12 text-center border border-purple-200/70 bg-white text-slate-600 text-sm space-y-3">
                <div className="w-12 h-12 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center mx-auto text-[#5B2BE0]">
                  <FileCheck className="w-6 h-6" />
                </div>
                <p className="font-bold text-slate-900">No patient inquiries match your current filter.</p>
                <p className="text-xs text-slate-500">
                  Try clearing your search query or switching back to all specialties and tabs.
                </p>
                <Button size="sm" variant="brand" onClick={handleResetFilters}>
                  Reset All Filters
                </Button>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-6 items-start">
                {filteredQueries.map((q) => (
                  <DoctorQueryCard
                    key={q._id}
                    query={q}
                    responses={allResponsesMap[q._id] || []}
                    doctorId={doctorId}
                    onCaseMutated={handleCaseMutated}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <ReputationModal
        isOpen={reputationModalOpen}
        onClose={() => setReputationModalOpen(false)}
        doctorId={doctorId}
        currentRankLevel={rankLevel}
        reputationData={reputationData}
        onRecalculated={fetchReputation}
      />
    </div>
  );
};

export default DoctorDashboard;
