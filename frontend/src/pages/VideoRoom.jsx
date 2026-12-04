import React, { useState, useEffect, useRef, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { AuthContext } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import api from '../api';
import {
  PhoneOff,
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  ShieldCheck,
  Clock,
  Activity,
  FileText,
  Star,
  CheckCircle2,
  Wifi
} from 'lucide-react';
import { RankBadge, Modal, Button } from '../components/ui';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
const ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

const VideoRoom = () => {
  const { id } = useParams(); // Doctor ID (room key)
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const toast = useToast();

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [ending, setEnding] = useState(false);

  const [showNotes, setShowNotes] = useState(false);
  const [notes, setNotes] = useState('');
  const [recommendations, setRecommendations] = useState('');

  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [endedSessionId, setEndedSessionId] = useState(null);

  const [ratingHelpfulness, setRatingHelpfulness] = useState(5);
  const [ratingClarity, setRatingClarity] = useState(5);
  const [ratingComm, setRatingComm] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  const [doctorInfo, setDoctorInfo] = useState(null);
  const [peerConnected, setPeerConnected] = useState(false);
  const [remoteStreamActive, setRemoteStreamActive] = useState(false);
  const [mediaStatus, setMediaStatus] = useState('Initializing hardware...');

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerRef = useRef(null);
  const socketRef = useRef(null);

  const userId = user?.id || user?._id;
  const userName = user?.name;
  const userRole = user?.role;

  // Call timer
  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch doctor profile for header metadata
  useEffect(() => {
    let active = true;
    api
      .get(`/doctors/${id}`)
      .then(({ data }) => {
        if (active) setDoctorInfo(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);

  // Capture local Audio + Video and bind WebRTC + Socket.io signaling
  useEffect(() => {
    if (!id || !userId) return;
    let active = true;

    let pendingCandidates = [];

    const flushPendingCandidates = async (pc) => {
      while (pendingCandidates.length > 0) {
        const cand = pendingCandidates.shift();
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale candidates
        }
      }
    };

    const createPeer = (socket, stream) => {
      if (peerRef.current) {
        peerRef.current.close();
      }
      pendingCandidates = [];
      const pc = new RTCPeerConnection(ICE_SERVERS);

      if (stream && stream.getTracks().length > 0) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      } else {
        // Allow peers without hardware cam/mic to still receive remote media
        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('ice-candidate', { roomId: id, candidate: event.candidate });
        }
      };

      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream && remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStream;
          setRemoteStreamActive(true);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setPeerConnected(true);
        } else if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
          setPeerConnected(false);
          setRemoteStreamActive(false);
        }
      };

      peerRef.current = pc;
      return pc;
    };

    const initMediaAndSocket = async () => {
      let stream = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
          if (active) setMediaStatus('Camera & Mic Ready');
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
            if (active) {
              setCamOn(false);
              setMediaStatus('Audio-Only Connected');
            }
          } catch {
            if (active) {
              setCamOn(false);
              setMicOn(false);
              setMediaStatus('Avatar Fallback (No Camera/Mic)');
            }
          }
        }
      } else {
        setMediaStatus('Avatar Fallback (Media API Unavailable)');
      }

      if (!active) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      if (localVideoRef.current && stream) {
        localVideoRef.current.srcObject = stream;
      }

      const socket = io(SOCKET_URL, { transports: ['websocket', 'polling'] });
      socketRef.current = socket;

      socket.on('connect', () => {
        socket.emit('join-room', {
          roomId: id,
          userId,
          userName,
          role: userRole
        });
      });

      socket.on('user-joined', async () => {
        setPeerConnected(true);
        const pc = createPeer(socket, localStreamRef.current);
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('offer', { roomId: id, offer });
        } catch (err) {
          console.warn('WebRTC offer error:', err);
        }
      });

      socket.on('offer', async ({ offer }) => {
        setPeerConnected(true);
        const pc = createPeer(socket, localStreamRef.current);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await flushPendingCandidates(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('answer', { roomId: id, answer });
        } catch (err) {
          console.warn('WebRTC answer error:', err);
        }
      });

      socket.on('answer', async ({ answer }) => {
        if (!peerRef.current) return;
        try {
          await peerRef.current.setRemoteDescription(new RTCSessionDescription(answer));
          await flushPendingCandidates(peerRef.current);
        } catch (err) {
          console.warn('WebRTC remote answer error:', err);
        }
      });

      socket.on('ice-candidate', async ({ candidate }) => {
        if (!candidate) return;
        if (!peerRef.current || !peerRef.current.remoteDescription) {
          pendingCandidates.push(candidate);
          return;
        }
        try {
          await peerRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Ignore stale candidates
        }
      });

      socket.on('user-left', () => {
        setPeerConnected(false);
        setRemoteStreamActive(false);
      });

      socket.on('session-ended', ({ sessionId }) => {
        if (userRole === 'PATIENT') {
          if (sessionId) setEndedSessionId(sessionId);
          setFeedbackOpen(true);
        }
      });

      socket.on('call:declined', (payload) => {
        if (userRole === 'PATIENT') {
          if (localStreamRef.current) {
            localStreamRef.current.getTracks().forEach((t) => t.stop());
            localStreamRef.current = null;
          }
          if (peerRef.current) {
            peerRef.current.close();
            peerRef.current = null;
          }
          socket.disconnect();
          toast.error(payload?.message || 'The doctor declined the consultation.');
          navigate('/patient', { replace: true });
        }
      });
    };

    initMediaAndSocket();

    return () => {
      active = false;
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (peerRef.current) {
        peerRef.current.close();
        peerRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [id, userId, userName, userRole]);

  const handleToggleMic = () => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicOn(next);
    toast.info(next ? 'Microphone unmuted' : 'Microphone muted');
  };

  const handleToggleCam = () => {
    const next = !camOn;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamOn(next);
    toast.info(next ? 'Camera enabled' : 'Camera paused');
  };

  const formatTime = (totalSec) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const executeEndSession = async () => {
    setConfirmEndOpen(false);
    setEnding(true);
    try {
      const { data } = await api.post(`/doctors/${id}/end-session`, {
        durationSeconds: seconds,
        clinicalNotes: notes.trim(),
        prescribedRecommendations: recommendations.trim()
      });
      if (data?.sessionId) {
        setEndedSessionId(data.sessionId);
      }
      socketRef.current?.emit('session-ended', {
        roomId: id,
        sessionId: data?.sessionId || null
      });
      toast.info('Consultation completed and recorded cleanly.');

      if (userRole === 'PATIENT') {
        setFeedbackOpen(true);
      } else {
        navigate('/doctor');
      }
    } catch (err) {
      console.error('Error ending session:', err);
      toast.error('Session ended with a warning.');
      navigate(userRole === 'DOCTOR' ? '/doctor' : '/patient');
    } finally {
      setEnding(false);
    }
  };

  const submitPostConsultationFeedback = async () => {
    setSubmittingFeedback(true);
    try {
      if (endedSessionId) {
        await api.post(`/doctors/session/${endedSessionId}/feedback`, {
          patientId: userId,
          helpfulness: ratingHelpfulness,
          clarity: ratingClarity,
          communication: ratingComm,
          comment: feedbackComment.trim()
        });
        toast.success('Consultation feedback saved to ByteMed reputation ledger!');
      } else {
        toast.success('Thank you for completing your consultation.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save session feedback');
    } finally {
      setSubmittingFeedback(false);
      setFeedbackOpen(false);
      navigate('/patient');
    }
  };

  const renderStarGroup = (label, value, setter) => (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs font-bold text-slate-700">{label}</span>
      <div className="flex items-center space-x-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => setter(star)}
            className={`text-xl transition-transform hover:scale-125 cursor-pointer ${
              star <= value ? 'text-amber-400' : 'text-slate-300'
            }`}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-[#12082B] via-[#1C0F48] to-[#2B156A] flex flex-col justify-between p-4 sm:p-6 select-none relative overflow-hidden font-sans">
      <div className="absolute -top-24 left-1/4 w-96 h-96 bg-[#5B2BE0]/25 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 right-1/4 w-96 h-96 bg-purple-400/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top Header Bar */}
      <header className="rounded-2xl px-5 py-3.5 bg-white/10 border border-white/15 backdrop-blur-xl flex flex-wrap items-center justify-between gap-3 relative z-10 shadow-xl">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] flex items-center justify-center text-white shadow-md">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2 flex-wrap">
              <span className="font-extrabold text-sm sm:text-base text-white">
                ByteMed Live Telehealth
              </span>
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border flex items-center gap-1.5 ${
                  peerConnected
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : 'bg-purple-500/20 text-purple-100 border-purple-300/30'
                }`}
              >
                <Wifi className="w-3 h-3" />
                <span>{peerConnected ? 'WebRTC Peer Connected' : 'Waiting for Peer'}</span>
              </span>
            </div>
            <div className="text-xs text-purple-200/80 flex items-center space-x-1.5 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              <span>Encrypted Signaling • {mediaStatus}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-2.5">
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer ${
              showNotes
                ? 'bg-white text-[#5B2BE0] border-white shadow-sm'
                : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Clinical Notes</span>
          </button>

          <div className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-black/30 border border-white/15 text-xs font-mono text-emerald-300 font-bold">
            <Clock className="w-3.5 h-3.5 text-purple-200" />
            <span>{formatTime(seconds)}</span>
          </div>
        </div>
      </header>

      {/* Main Streams Grid + Notes Sidebar */}
      <div className="my-auto max-w-6xl w-full mx-auto grid lg:grid-cols-12 gap-5 relative z-10 py-5">
        <div className={`${showNotes ? 'lg:col-span-8' : 'lg:col-span-12'} grid md:grid-cols-2 gap-5 transition-all`}>
          {/* Remote Peer Stream */}
          <div className="relative aspect-video rounded-3xl bg-[#110829]/90 border border-white/15 shadow-2xl overflow-hidden flex flex-col justify-between p-5">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`absolute inset-0 w-full h-full object-cover ${remoteStreamActive ? 'block' : 'hidden'}`}
            />
            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="px-3 py-1 rounded-full bg-black/50 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-md">
                <span className={`w-2 h-2 rounded-full ${remoteStreamActive ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                <span>
                  {userRole === 'DOCTOR'
                    ? 'Connected Patient'
                    : `Dr. ${doctorInfo?.name || 'Physician'}`}
                </span>
              </span>
              <RankBadge
                rank={doctorInfo?.plusRank || user?.plusRank || 'Plus 1 (+)'}
                size="xs"
                patientFriendly={userRole === 'PATIENT'}
              />
            </div>

            {!remoteStreamActive && (
              <div className="relative z-10 flex flex-col items-center justify-center my-auto text-center">
                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] p-1 shadow-xl">
                  <div className="w-full h-full rounded-full bg-[#160B3B] flex items-center justify-center text-2xl font-extrabold text-white">
                    {userRole === 'DOCTOR' ? 'PT' : 'MD'}
                  </div>
                </div>
                <span className="text-xs sm:text-sm text-purple-100 font-semibold mt-3">
                  {peerConnected
                    ? 'Negotiating encrypted P2P media stream...'
                    : 'Room ready — waiting for other participant to join'}
                </span>
              </div>
            )}

            <div className="relative z-10 flex justify-between text-[11px] text-purple-200/70 font-mono">
              <span>{remoteStreamActive ? 'WebRTC Active Stream' : 'Standby / Signaling Live'}</span>
              <span>Room: {id?.substring(0, 8)}</span>
            </div>
          </div>

          {/* Local Camera Stream */}
          <div className="relative aspect-video rounded-3xl bg-[#110829]/90 border border-white/15 shadow-2xl overflow-hidden flex flex-col justify-between p-5">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${camOn ? 'block' : 'hidden'}`}
            />
            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="px-3 py-1 rounded-full bg-black/50 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>You ({userRole === 'DOCTOR' ? `Dr. ${userName}` : userName})</span>
              </span>
              <span className="text-xs text-purple-100 bg-black/40 backdrop-blur px-2.5 py-0.5 rounded-full border border-white/15">
                {camOn ? 'Camera Active' : 'Camera Paused'}
              </span>
            </div>

            {!camOn && (
              <div className="relative z-10 flex flex-col items-center justify-center my-auto text-center">
                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-emerald-500 to-[#5B2BE0] p-1 shadow-xl">
                  <div className="w-full h-full rounded-full bg-[#160B3B] flex items-center justify-center text-2xl font-extrabold text-white">
                    {userName?.charAt(0)?.toUpperCase() || 'U'}
                  </div>
                </div>
                <span className="text-xs text-purple-200 font-medium mt-3">
                  {micOn ? 'Audio Active • Video Off' : 'Camera & Mic Muted'}
                </span>
              </div>
            )}

            <div className="relative z-10 flex justify-between text-[11px] text-purple-200/70 font-mono">
              <span>Local Preview</span>
              <span>{micOn ? 'Mic Live' : 'Muted'}</span>
            </div>
          </div>
        </div>

        {/* Clinical Notes & Prescriptions Drawer */}
        {showNotes && (
          <div className="lg:col-span-4 rounded-3xl p-5 bg-white text-slate-800 border border-purple-200/80 flex flex-col justify-between space-y-4 shadow-2xl">
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h4 className="font-extrabold text-sm text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#5B2BE0]" />
                  <span>Consultation Chart</span>
                </h4>
                <span className="text-[11px] text-[#5B2BE0] font-mono font-bold">Saved on End</span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Clinical Observations &amp; Notes
                </label>
                <textarea
                  rows={5}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Document symptoms, observations, and clinical impression..."
                  className="w-full p-3 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Recommendations &amp; Next Steps
                </label>
                <textarea
                  rows={3}
                  value={recommendations}
                  onChange={(e) => setRecommendations(e.target.value)}
                  placeholder="Optional follow-up care, medications, or red-flag instructions..."
                  className="w-full p-3 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] resize-none"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-[11px] text-slate-600">
              <strong className="text-[#5B2BE0]">Audit Continuity:</strong> Notes saved at session end appear inside Physician Session History and Patient Records.
            </div>
          </div>
        )}
      </div>

      {/* Control Dock */}
      <div className="max-w-md mx-auto rounded-full px-6 py-3 bg-white/10 border border-white/20 backdrop-blur-xl flex items-center justify-center space-x-4 relative z-10 shadow-2xl">
        <button
          type="button"
          onClick={handleToggleMic}
          className={`p-3 rounded-full transition cursor-pointer ${
            micOn
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
          }`}
          title={micOn ? 'Mute Microphone' : 'Unmute Microphone'}
        >
          {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={handleToggleCam}
          className={`p-3 rounded-full transition cursor-pointer ${
            camOn
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
          }`}
          title={camOn ? 'Turn Off Video' : 'Turn On Video'}
        >
          {camOn ? <VideoIcon className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </button>

        <button
          type="button"
          disabled={ending}
          onClick={() => setConfirmEndOpen(true)}
          className="flex items-center space-x-2 px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/30 transition cursor-pointer disabled:opacity-50"
        >
          <PhoneOff className="w-4 h-4" />
          <span>{ending ? 'Ending...' : 'End Consultation'}</span>
        </button>
      </div>

      {/* Confirm End Session Modal */}
      <Modal
        isOpen={confirmEndOpen}
        onClose={() => setConfirmEndOpen(false)}
        title="End Live Telehealth Consultation?"
        subtitle="Releases the physician reservation lock and saves clinical consultation notes."
        variant="light"
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Duration recorded: <strong className="font-mono text-slate-900">{formatTime(seconds)}</strong>. Both participants will leave the room and physician availability will reset.
          </p>
          <div className="flex items-center justify-end space-x-2.5 pt-2">
            <Button variant="lightSecondary" size="sm" onClick={() => setConfirmEndOpen(false)}>
              Stay in Call
            </Button>
            <Button variant="danger" size="sm" onClick={executeEndSession}>
              Confirm End Session
            </Button>
          </div>
        </div>
      </Modal>

      {/* Post-Session Patient Feedback Modal (Persisted to Backend) */}
      <Modal
        isOpen={feedbackOpen}
        onClose={() => {
          setFeedbackOpen(false);
          navigate('/patient');
        }}
        title="Rate Your Consultation Experience"
        subtitle={`Updates Dr. ${doctorInfo?.name || 'Physician'}'s ByteMed Contribution Ledger`}
        variant="light"
        maxWidth="max-w-md"
      >
        <div className="space-y-4 py-1">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-500 flex items-center justify-center mx-auto">
            <Star className="w-6 h-6 fill-amber-400" />
          </div>

          <div className="p-3.5 rounded-2xl bg-[#F8F9FE] border border-purple-200/75 divide-y divide-slate-200/70">
            {renderStarGroup('Helpfulness', ratingHelpfulness, setRatingHelpfulness)}
            {renderStarGroup('Clinical Clarity', ratingClarity, setRatingClarity)}
            {renderStarGroup('Communication', ratingComm, setRatingComm)}
          </div>

          <textarea
            rows={2}
            value={feedbackComment}
            onChange={(e) => setFeedbackComment(e.target.value)}
            placeholder="Optional feedback comment..."
            className="w-full p-3 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />

          <Button
            variant="brand"
            size="md"
            isLoading={submittingFeedback}
            onClick={submitPostConsultationFeedback}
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

export default VideoRoom;
