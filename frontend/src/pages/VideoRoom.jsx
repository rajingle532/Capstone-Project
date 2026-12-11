import React, { useState, useEffect, useRef, useContext } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import api from '../api';
import { resolveSocketUrl } from '../socket';
import {
  PhoneOff,
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Volume2,
  VolumeX,
  ShieldCheck,
  Clock,
  Activity,
  FileText,
  Star,
  CheckCircle2,
  Wifi,
  MessageSquare,
  Send,
  ClipboardCheck,
  Copy,
  Check,
  X,
  RefreshCw,
  Columns2,
  Maximize2
} from 'lucide-react';
import { RankBadge, Modal, Button } from '../components/ui';

const QUICK_RX_SNIPPETS = [
  'Adequate hydration & 48h rest',
  'Paracetamol 500mg SOS if fever (>100.4°F)',
  'Apply prescribed topical layer 2x daily',
  'Seek urgent ER care if chest pain or breathing difficulty worsens'
];

const SOCKET_URL = resolveSocketUrl();
const DEFAULT_ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ],
  iceCandidatePoolSize: 4
};

const SPEECH_AUDIO_CONSTRAINTS = {
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 }
};

const HD_VIDEO_CONSTRAINTS = {
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 24 }
};

/**
 * Optimizes Opus codec parameters in WebRTC SDP for continuous, clear voice audio:
 * disables DTX syllable clipping and enables in-band FEC at 64 kbps speech bitrate.
 */
function enhanceVoiceSdp(sdp) {
  if (!sdp || typeof sdp !== 'string') return sdp;
  const rtpmapMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!rtpmapMatch) return sdp;
  const pt = rtpmapMatch[1];
  const desired = new Map([
    ['minptime', '10'],
    ['useinbandfec', '1'],
    ['usedtx', '0'],
    ['maxaveragebitrate', '64000'],
    ['cbr', '0'],
    ['stereo', '0'],
    ['sprop-stereo', '0']
  ]);
  const fmtpRegex = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (_, existing) => {
      const merged = new Map();
      for (const pair of existing.split(';')) {
        const trimmed = pair.trim();
        if (!trimmed) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) {
          merged.set(trimmed, null);
        } else {
          merged.set(trimmed.slice(0, eqIdx).trim(), trimmed.slice(eqIdx + 1).trim());
        }
      }
      for (const [k, v] of desired.entries()) {
        merged.set(k, v);
      }
      const paramStr = Array.from(merged.entries())
        .map(([k, v]) => (v === null ? k : `${k}=${v}`))
        .join(';');
      return `a=fmtp:${pt} ${paramStr}`;
    });
  }
  const paramStr = Array.from(desired.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join(';');
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus/48000[^\\r\\n]*\\r?\\n)`, 'i'),
    `$1a=fmtp:${pt} ${paramStr}\r\n`
  );
}

/**
 * Prioritizes clear audio throughput over background video spikes.
 */
async function tunePeerMediaSenders(pc) {
  if (!pc?.getSenders) return;
  for (const sender of pc.getSenders()) {
    const kind = sender.track?.kind;
    if (!kind || typeof sender.getParameters !== 'function') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      if (kind === 'audio') {
        params.encodings[0].maxBitrate = 64000;
        params.encodings[0].priority = 'high';
        params.encodings[0].networkPriority = 'high';
      } else if (kind === 'video') {
        params.encodings[0].maxBitrate = 1200000;
      }
      await sender.setParameters(params);
    } catch {
      // Ignore browser-specific unsupported sender parameters
    }
  }
}

const VideoRoom = () => {
  const { id } = useParams(); // Doctor ID (room key)
  const navigate = useNavigate();
  const { user } = useContext(AuthContext);
  const toast = useToast();

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [layoutMode, setLayoutMode] = useState('spotlight'); // 'spotlight' | 'split'
  const [seconds, setSeconds] = useState(0);
  const [ending, setEnding] = useState(false);

  const [drawerTab, setDrawerTab] = useState(null); // null | 'chat' | 'notes'
  const [notes, setNotes] = useState('');
  const [recommendations, setRecommendations] = useState('');

  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [peerTyping, setPeerTyping] = useState(null);
  const [copiedMsgId, setCopiedMsgId] = useState(null);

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
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [mediaStatus, setMediaStatus] = useState('Initializing hardware...');
  const [relayMode, setRelayMode] = useState('initializing'); // 'initializing' | 'static-turn' | 'metered-dynamic-turn' | 'stun-only'

  const userId = user?.id || user?._id;
  const userName = user?.name;
  const userRole = user?.role;

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const peerRef = useRef(null);
  const iceConfigRef = useRef(DEFAULT_ICE_CONFIG);
  const socketRef = useRef(null);
  const drawerTabRef = useRef(drawerTab);
  const userNameRef = useRef(userName);
  const readMsgIdsRef = useRef(new Set());
  const chatEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const peerTypingTimeoutRef = useRef(null);

  useEffect(() => {
    userNameRef.current = userName;
  }, [userName]);

  useEffect(() => {
    drawerTabRef.current = drawerTab;
    if (drawerTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, drawerTab]);

  const unlockRemoteAudio = async () => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    try {
      audioEl.muted = speakerMuted;
      await audioEl.play();
      setAudioBlocked(false);
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setAudioBlocked(true);
      }
    }
  };

  // Sync dedicated remote <audio> mute state
  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    audioEl.muted = speakerMuted;
    if (!speakerMuted) {
      audioEl
        .play()
        .then(() => setAudioBlocked(false))
        .catch((err) => {
          if (err?.name === 'NotAllowedError') {
            setAudioBlocked(true);
          }
        });
    }
  }, [speakerMuted]);

  // Re-bind video streams cleanly whenever user switches between Spotlight PiP & Split View
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.play().catch(() => {});
    }
  }, [layoutMode, drawerTab, camOn, remoteHasVideo]);

  // Keep active room heartbeat alive while Doctor is inside VideoRoom
  useEffect(() => {
    if (!id || userRole !== 'DOCTOR') return;
    const ping = () => api.put(`/doctors/${id}/heartbeat`).catch(() => {});
    ping();
    const timer = setInterval(ping, 15000);
    return () => clearInterval(timer);
  }, [id, userRole]);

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

  // Capture local Audio + Video with AEC/NS and bind WebRTC + Socket.io signaling
  useEffect(() => {
    if (!id || !userId) return;
    let active = true;

    let pendingCandidates = [];
    let audioCtx = null;
    let meterTimer = null;

    const startMicMeter = (stream) => {
      try {
        const audioTracks = stream?.getAudioTracks?.() || [];
        if (audioTracks.length === 0) return;
        const AudioContextCls = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextCls) return;

        audioCtx = new AudioContextCls();
        const audioOnlyStream = new MediaStream(audioTracks);
        const source = audioCtx.createMediaStreamSource(audioOnlyStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        // Connect ONLY to analyser (never destination) so browser hardware AEC stays intact
        source.connect(analyser);

        const dataArr = new Uint8Array(analyser.frequencyBinCount);
        meterTimer = setInterval(() => {
          if (!active) return;
          const track = localStreamRef.current?.getAudioTracks?.()[0];
          if (!track || !track.enabled) {
            setMicLevel(0);
            return;
          }
          analyser.getByteFrequencyData(dataArr);
          let sum = 0;
          for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
          const avg = sum / dataArr.length;
          setMicLevel(Math.min(100, Math.round((avg / 65) * 100)));
        }, 120);
      } catch {
        // Non-critical visual meter
      }
    };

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

    const createPeer = (socket, stream, isInitiator = false) => {
      if (peerRef.current) {
        peerRef.current.close();
      }
      pendingCandidates = [];
      const pc = new RTCPeerConnection(iceConfigRef.current);

      if (stream && stream.getTracks().length > 0) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      } else if (isInitiator) {
        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('ice-candidate', { roomId: id, candidate: event.candidate });
        }
      };

      pc.ontrack = (event) => {
        let remoteStream = event.streams?.[0] || remoteStreamRef.current;
        if (!remoteStream) {
          remoteStream = new MediaStream();
        }
        if (!event.streams?.[0] && event.track) {
          if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
            remoteStream.addTrack(event.track);
          }
        }
        remoteStreamRef.current = remoteStream;

        if (remoteVideoRef.current) {
          if (remoteVideoRef.current.srcObject !== remoteStream) {
            remoteVideoRef.current.srcObject = remoteStream;
          }
          remoteVideoRef.current.play().catch(() => {});
        }
        if (remoteAudioRef.current) {
          const audioTracks = remoteStream.getAudioTracks();
          if (audioTracks.length > 0) {
            remoteAudioRef.current.srcObject = new MediaStream(audioTracks);
            remoteAudioRef.current.play().then(() => setAudioBlocked(false)).catch((err) => {
              if (err?.name === 'NotAllowedError') setAudioBlocked(true);
            });
          }
        }

        const syncVideoFlag = () => {
          const hasLiveVid = remoteStream
            .getVideoTracks()
            .some((t) => t.readyState === 'live');
          setRemoteHasVideo(hasLiveVid);
        };
        syncVideoFlag();
        event.track.onunmute = syncVideoFlag;
        event.track.onended = syncVideoFlag;
        setRemoteStreamActive(true);
        setPeerConnected(true);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setPeerConnected(true);
        } else if (pc.connectionState === 'failed') {
          setPeerConnected(false);
          setRemoteStreamActive(false);
          setRemoteHasVideo(false);
          triggerIceRestart(socket, pc);
        } else if (['disconnected', 'closed'].includes(pc.connectionState)) {
          setPeerConnected(false);
          setRemoteStreamActive(false);
          setRemoteHasVideo(false);
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          triggerIceRestart(socket, pc);
        }
      };

      peerRef.current = pc;
      return pc;
    };

    let lastIceRestartAt = 0;
    const triggerIceRestart = async (socket, pc) => {
      const now = Date.now();
      if (!pc || pc.signalingState === 'closed' || now - lastIceRestartAt < 4000) return;
      lastIceRestartAt = now;
      try {
        if (typeof pc.restartIce === 'function') pc.restartIce();
        const rawOffer = await pc.createOffer({ iceRestart: true });
        const tunedOffer = { type: rawOffer.type, sdp: enhanceVoiceSdp(rawOffer.sdp) };
        await pc.setLocalDescription(tunedOffer);
        await tunePeerMediaSenders(pc);
        socket.emit('offer', { roomId: id, offer: tunedOffer });
      } catch {
        // Ignore transient ICE restart contention while peer disconnects
      }
    };

    const getUserMediaWithTimeout = (constraints, ms = 5000) =>
      Promise.race([
        navigator.mediaDevices.getUserMedia(constraints),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Media prompt timeout')), ms))
      ]);

    const initMediaAndSocket = async () => {
      // Await STUN/TURN relay settings cleanly before opening RTCPeerConnection
      try {
        const { data } = await api.get('/doctors/ice-config', { timeout: 2500 });
        if (active && Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
          iceConfigRef.current = { iceServers: data.iceServers, iceCandidatePoolSize: 4 };
          setRelayMode(data?.relayMode || (data?.turnConfigured ? 'static-turn' : 'stun-only'));
        }
      } catch {
        if (active) setRelayMode('stun-only');
      }

      let stream = null;
      if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
        if (active) {
          setCamOn(false);
          setMicOn(false);
          setMediaStatus('HTTPS required for Camera/Mic on remote devices');
          toast.warning('Camera/Mic require HTTPS on remote URLs. Deploy via HTTPS or use localhost.');
        }
      } else if (navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await getUserMediaWithTimeout({
            video: HD_VIDEO_CONSTRAINTS,
            audio: SPEECH_AUDIO_CONSTRAINTS
          });
          if (active) setMediaStatus('Camera & HD Voice (AEC) Ready');
        } catch {
          try {
            stream = await getUserMediaWithTimeout({
              video: false,
              audio: SPEECH_AUDIO_CONSTRAINTS
            });
            if (active) {
              setCamOn(false);
              setMediaStatus('HD Audio-Only Connected');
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
      if (stream) {
        startMicMeter(stream);
      }
      if (localVideoRef.current && stream) {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      const socket = io(SOCKET_URL === '/' ? undefined : SOCKET_URL, {
        transports: ['websocket', 'polling'],
        auth: {
          token: sessionStorage.getItem('token') || localStorage.getItem('token') || '',
        },
      });
      socketRef.current = socket;

      const sendOffer = async () => {
        const pc = createPeer(socket, localStreamRef.current, true);
        try {
          const rawOffer = await pc.createOffer();
          const tunedOffer = {
            type: rawOffer.type,
            sdp: enhanceVoiceSdp(rawOffer.sdp)
          };
          await pc.setLocalDescription(tunedOffer);
          await tunePeerMediaSenders(pc);
          socket.emit('offer', { roomId: id, offer: tunedOffer });
        } catch (err) {
          console.warn('WebRTC offer error:', err);
        }
      };

      socket.on('connect', () => {
        socket.emit('join-room', {
          roomId: id,
          userId,
          userName: userNameRef.current,
          role: userRole
        });
      });

      socket.on('user-joined', async () => {
        setPeerConnected(true);
        await sendOffer();
      });

      socket.on('ready', async () => {
        setPeerConnected(true);
        await sendOffer();
      });

      socket.on('offer', async ({ offer }) => {
        setPeerConnected(true);
        const pc = createPeer(socket, localStreamRef.current, false);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await flushPendingCandidates(pc);
          const rawAnswer = await pc.createAnswer();
          const tunedAnswer = {
            type: rawAnswer.type,
            sdp: enhanceVoiceSdp(rawAnswer.sdp)
          };
          await pc.setLocalDescription(tunedAnswer);
          await tunePeerMediaSenders(pc);
          socket.emit('answer', { roomId: id, answer: tunedAnswer });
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

      socket.on('room-error', (errPayload) => {
        if (errPayload?.message) {
          toast.error(errPayload.message);
        }
      });

      socket.on('user-left', () => {
        setPeerConnected(false);
        setRemoteStreamActive(false);
        setRemoteHasVideo(false);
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

      socket.on('room-chat-history', ({ messages }) => {
        if (!Array.isArray(messages)) return;
        let unseenAdded = 0;
        for (const m of messages) {
          if (m?.id) {
            if (drawerTabRef.current === 'chat') {
              readMsgIdsRef.current.add(m.id);
            } else if (String(m.senderId) !== String(userId) && !readMsgIdsRef.current.has(m.id)) {
              unseenAdded += 1;
            }
          }
        }
        setChatMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const merged = [...prev];
          for (const m of messages) {
            if (m?.id && !seen.has(m.id)) {
              seen.add(m.id);
              merged.push(m);
            }
          }
          return merged;
        });
        if (drawerTabRef.current !== 'chat' && unseenAdded > 0) {
          setUnreadCount(unseenAdded);
        }
      });

      socket.on('room-chat-message', (msg) => {
        if (!msg?.text) return;
        const isOwn = String(msg.senderId) === String(userId);
        if (msg.id) {
          if (drawerTabRef.current === 'chat') {
            readMsgIdsRef.current.add(msg.id);
          } else if (!isOwn && !readMsgIdsRef.current.has(msg.id)) {
            setUnreadCount((prev) => prev + 1);
          }
        }
        setChatMessages((prev) => {
          if (msg.id && prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
        setPeerTyping(null);
        if (!isOwn && drawerTabRef.current !== 'chat' && msg.messageType === 'RX_NOTE') {
          toast.info(`Rx instruction received from ${msg.senderName || 'Doctor'} — open Live Chat`);
        }
      });

      socket.on('room-chat-typing', ({ senderName: typingName, isTyping }) => {
        if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
        if (isTyping) {
          setPeerTyping(typingName || 'Participant');
          peerTypingTimeoutRef.current = setTimeout(() => setPeerTyping(null), 2600);
        } else {
          setPeerTyping(null);
        }
      });
    };

    initMediaAndSocket();

    return () => {
      active = false;
      if (meterTimer) clearInterval(meterTimer);
      if (audioCtx) audioCtx.close().catch(() => {});
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      remoteStreamRef.current = null;
      if (peerRef.current) {
        peerRef.current.close();
        peerRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [id, userId, userRole, toast, navigate]);

  const handleReconnectMedia = () => {
    if (!socketRef.current) return;
    socketRef.current.emit('ready', { roomId: id });
    toast.info('Re-syncing peer WebRTC audio & video...');
  };

  const handleToggleMic = () => {
    const next = !micOn;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    if (!next) setMicLevel(0);
    setMicOn(next);
    toast.info(next ? 'Microphone unmuted (HD Voice)' : 'Microphone muted');
  };

  const handleToggleCam = () => {
    const next = !camOn;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamOn(next);
    toast.info(next ? 'Camera enabled' : 'Camera paused');
  };

  const handleToggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    if (!next) {
      setTimeout(() => unlockRemoteAudio(), 0);
    }
    toast.info(next ? 'Peer speaker audio muted (echo protection)' : 'Peer speaker audio unmuted');
  };

  const formatTime = (totalSec) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const markChatRead = () => {
    chatMessages.forEach((m) => {
      if (m?.id) readMsgIdsRef.current.add(m.id);
    });
    setUnreadCount(0);
  };

  const toggleDrawerTab = (tab) => {
    setDrawerTab((prev) => {
      const next = prev === tab ? null : tab;
      if (next === 'chat') {
        markChatRead();
      }
      return next;
    });
  };

  const emitTypingSignal = (isTyping) => {
    socketRef.current?.emit('room-chat-typing', {
      roomId: id,
      senderName: userRole === 'DOCTOR' ? `Dr. ${userName || 'Physician'}` : (userName || 'Patient'),
      isTyping
    });
  };

  const handleChatInputChange = (val) => {
    setChatInput(val);
    emitTypingSignal(Boolean(val.trim()));
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (val.trim()) {
      typingTimeoutRef.current = setTimeout(() => emitTypingSignal(false), 1800);
    }
  };

  const sendRoomMessage = (rawText, messageType = 'TEXT') => {
    const clean = String(rawText || '').trim();
    if (!clean || !socketRef.current) return false;
    socketRef.current.emit('room-chat-message', {
      roomId: id,
      clientId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      senderId: userId,
      senderName: userRole === 'DOCTOR' ? `Dr. ${userName}` : userName,
      senderRole: userRole,
      text: clean,
      messageType
    });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    emitTypingSignal(false);
    return true;
  };

  const handleChatSubmit = (e) => {
    e.preventDefault();
    if (sendRoomMessage(chatInput, 'TEXT')) {
      setChatInput('');
    }
  };

  const handleSendRxToChat = () => {
    const rxBody = recommendations.trim() || notes.trim();
    if (!rxBody) {
      toast.warning('Enter recommendations or clinical notes before sending an Rx note.');
      return;
    }
    if (sendRoomMessage(rxBody, 'RX_NOTE')) {
      markChatRead();
      setDrawerTab('chat');
      toast.success('Rx note delivered to patient in live room chat!');
    }
  };

  const handleCopyMessage = async (msgId, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId((cur) => (cur === msgId ? null : cur)), 1800);
    } catch {
      toast.info('Select the message text to copy.');
    }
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

  const remoteDisplayName =
    userRole === 'DOCTOR' ? 'Connected Patient' : `Dr. ${doctorInfo?.name || 'Physician'}`;

  const renderLocalPreviewCard = (isPip) => (
    <div
      className={
        isPip
          ? 'absolute bottom-3.5 right-3.5 z-20 w-36 sm:w-48 md:w-56 aspect-video rounded-2xl bg-[#160B3B] border-2 border-white/30 shadow-2xl overflow-hidden flex flex-col justify-between p-2.5 transition-all'
          : 'relative rounded-3xl bg-[#110829]/95 border border-white/15 shadow-2xl overflow-hidden flex flex-col justify-between p-4 sm:p-5 h-full min-h-[260px]'
      }
    >
      <video
        ref={localVideoRef}
        autoPlay
        playsInline
        muted
        className={`absolute inset-0 w-full h-full object-cover -scale-x-100 ${camOn ? 'block' : 'hidden'}`}
      />
      <div className="relative z-10 flex items-center justify-between gap-1.5">
        <span
          className={`rounded-full bg-black/55 border border-white/15 font-semibold text-white flex items-center gap-1.5 backdrop-blur-md truncate ${
            isPip ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1 text-xs'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              micOn && micLevel > 12 ? 'bg-emerald-400 animate-pulse' : micOn ? 'bg-emerald-400' : 'bg-rose-400'
            }`}
          />
          <span className="truncate">
            You ({userRole === 'DOCTOR' ? `Dr. ${userName}` : userName})
          </span>
        </span>
        {!isPip && (
          <span className="text-xs text-purple-100 bg-black/45 backdrop-blur px-2.5 py-0.5 rounded-full border border-white/15 shrink-0">
            {camOn ? 'Camera Active' : 'Camera Paused'}
          </span>
        )}
      </div>

      {!camOn && (
        <div className="relative z-10 flex flex-col items-center justify-center my-auto text-center">
          <div
            className={`rounded-full bg-gradient-to-tr from-emerald-500 to-[#5B2BE0] p-0.5 shadow-xl ${
              isPip ? 'w-11 h-11' : 'w-20 h-20 p-1'
            }`}
          >
            <div
              className={`w-full h-full rounded-full bg-[#160B3B] flex items-center justify-center font-extrabold text-white ${
                isPip ? 'text-sm' : 'text-2xl'
              }`}
            >
              {userName?.charAt(0)?.toUpperCase() || 'U'}
            </div>
          </div>
          {!isPip && (
            <span className="text-xs text-purple-200 font-medium mt-3">
              {micOn ? 'Audio Active • Video Off' : 'Camera & Mic Muted'}
            </span>
          )}
        </div>
      )}

      <div
        className={`relative z-10 flex justify-between items-center font-mono text-purple-200/80 ${
          isPip ? 'text-[9px]' : 'text-[11px]'
        }`}
      >
        <span>{isPip ? 'Self Preview' : 'Local Preview'}</span>
        <span>{micOn ? (micLevel > 15 ? 'Speaking' : 'Mic Live') : 'Muted'}</span>
      </div>
    </div>
  );

  return (
    <div className="h-[100dvh] bg-gradient-to-br from-[#0F0724] via-[#190D40] to-[#26125E] flex flex-col justify-between p-3 sm:p-4 lg:p-5 gap-3 select-none relative overflow-hidden font-sans">
      <div className="absolute -top-28 left-1/4 w-96 h-96 bg-[#5B2BE0]/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-28 right-1/4 w-96 h-96 bg-purple-400/10 rounded-full blur-3xl pointer-events-none" />

      {/* Dedicated Audio Element keeps speech playback uninterrupted during layout changes */}
      <audio ref={remoteAudioRef} autoPlay playsInline muted={speakerMuted} className="hidden" />

      {/* Top Pinned Header Bar */}
      <header className="shrink-0 max-w-[1600px] w-full mx-auto rounded-2xl px-4 sm:px-5 py-2.5 sm:py-3 bg-white/10 border border-white/15 backdrop-blur-xl flex flex-wrap items-center justify-between gap-3 relative z-10 shadow-xl">
        <div className="flex items-center space-x-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] flex items-center justify-center text-white shadow-md shrink-0">
            <Activity className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div>
            <div className="flex items-center space-x-2 flex-wrap">
              <span className="font-extrabold text-sm sm:text-base text-white">
                ByteMed Live Telehealth
              </span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border flex items-center gap-1.5 ${
                  peerConnected
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : 'bg-purple-500/20 text-purple-100 border-purple-300/30'
                }`}
              >
                <Wifi className="w-3 h-3" />
                <span>{peerConnected ? 'WebRTC Peer Connected' : 'Waiting for Peer'}</span>
              </span>
            </div>
            <div className="text-[11px] text-purple-200/80 flex items-center space-x-1.5 mt-0.5 flex-wrap gap-y-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>Encrypted Signaling • {mediaStatus}</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                  relayMode.includes('turn')
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                    : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                }`}
                title={
                  relayMode.includes('turn')
                    ? 'TURN relay servers active for cross-network / mobile 4G/5G NAT traversal'
                    : 'STUN-only direct peer mode (configure TURN keys in backend/.env for strict mobile/office firewalls)'
                }
              >
                {relayMode === 'metered-dynamic-turn'
                  ? 'TURN Relay Active'
                  : relayMode === 'static-turn'
                    ? 'TURN Relay Active'
                    : relayMode === 'stun-only'
                      ? 'STUN Direct'
                      : 'ICE Setup...'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center space-x-2 flex-wrap">
          {audioBlocked && !speakerMuted && (
            <button
              type="button"
              onClick={unlockRemoteAudio}
              className="px-3 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer bg-amber-500 text-slate-950 border-amber-300 shadow-lg animate-pulse"
              title="Click once to allow browser audio playback for this consultation"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Enable Audio</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleReconnectMedia}
            className="px-3 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer bg-white/10 text-white border-white/20 hover:bg-white/20"
            title="Re-sync WebRTC video and audio stream with peer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Sync AV</span>
          </button>

          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'spotlight' ? 'split' : 'spotlight'))}
            className="px-3 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer bg-white/10 text-white border-white/20 hover:bg-white/20"
            title={layoutMode === 'spotlight' ? 'Switch to Side-by-Side Split View' : 'Switch to Spotlight PiP View'}
          >
            {layoutMode === 'spotlight' ? <Columns2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{layoutMode === 'spotlight' ? 'Split View' : 'Spotlight'}</span>
          </button>

          <button
            type="button"
            onClick={() => toggleDrawerTab('chat')}
            className={`relative px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer ${
              drawerTab === 'chat'
                ? 'bg-white text-[#5B2BE0] border-white shadow-sm'
                : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Live Chat</span>
            {unreadCount > 0 && drawerTab !== 'chat' && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-extrabold leading-none">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleDrawerTab('notes')}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer ${
              drawerTab === 'notes'
                ? 'bg-white text-[#5B2BE0] border-white shadow-sm'
                : 'bg-white/10 text-white border-white/20 hover:bg-white/20'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Clinical Notes</span>
          </button>

          <div className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-black/30 border border-white/15 text-xs font-mono text-emerald-300 font-bold">
            <Clock className="w-3.5 h-3.5 text-purple-200" />
            <span>{formatTime(seconds)}</span>
          </div>
        </div>
      </header>

      {/* Main Full-Height Stage + Optional Side Drawer */}
      <div className="flex-1 min-h-0 max-w-[1600px] w-full mx-auto flex flex-col lg:flex-row gap-4 relative z-10">
        {/* Video Viewport Stage */}
        <div className="flex-1 min-h-0 h-full">
          {layoutMode === 'spotlight' ? (
            /* SPOTLIGHT STAGE + CORNER PIP */
            <div className="relative w-full h-full rounded-3xl bg-[#110829]/95 border border-white/15 shadow-2xl overflow-hidden flex flex-col justify-between p-4 sm:p-5">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                muted
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  remoteHasVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />

              {/* Top Overlay Badges */}
              <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
                <div className="px-3.5 py-1.5 rounded-full bg-black/55 border border-white/15 text-xs sm:text-sm font-semibold text-white flex items-center gap-2 backdrop-blur-md">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      remoteStreamActive || peerConnected ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  <span>{remoteDisplayName}</span>
                  {userRole === 'PATIENT' && doctorInfo?.specialty && (
                    <span className="text-purple-200 font-normal text-xs">
                      • {doctorInfo.specialty}
                    </span>
                  )}
                </div>

                <RankBadge
                  rank={doctorInfo?.plusRank || user?.plusRank || 'Plus 1 (+)'}
                  size="xs"
                  patientFriendly={userRole === 'PATIENT'}
                  className="!bg-black/55 !text-emerald-200 !border-emerald-400/35 backdrop-blur-md whitespace-nowrap shrink-0"
                />
              </div>

              {!remoteHasVideo && (
                <div className="relative z-10 flex flex-col items-center justify-center my-auto text-center">
                  <div className="w-24 h-24 rounded-full bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] p-1 shadow-xl">
                    <div className="w-full h-full rounded-full bg-[#160B3B] flex items-center justify-center text-3xl font-extrabold text-white">
                      {userRole === 'DOCTOR' ? 'PT' : 'MD'}
                    </div>
                  </div>
                  <span className="text-sm text-purple-100 font-semibold mt-4">
                    {remoteStreamActive
                      ? 'Audio connected (peer camera paused)'
                      : peerConnected
                      ? 'Peer joined — establishing crisp audio & video...'
                      : 'Room ready — waiting for other participant to join'}
                  </span>
                </div>
              )}

              {/* Corner Picture-in-Picture Local Video */}
              {renderLocalPreviewCard(true)}

              <div className="relative z-10 flex items-center justify-between text-[11px] text-purple-200/80 font-mono">
                <span>
                  {remoteHasVideo
                    ? 'WebRTC HD Stream'
                    : remoteStreamActive
                    ? 'WebRTC HD Voice'
                    : 'Standby / Signaling Live'}
                  {speakerMuted ? ' • Speaker Muted' : ''}
                </span>
                <span className="mr-40 sm:mr-52 md:mr-60">Room: {id?.substring(0, 8)}</span>
              </div>
            </div>
          ) : (
            /* SPLIT 50/50 SIDE-BY-SIDE VIEW */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 h-full">
              <div className="relative rounded-3xl bg-[#110829]/95 border border-white/15 shadow-2xl overflow-hidden flex flex-col justify-between p-4 sm:p-5 h-full min-h-[260px]">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                    remoteHasVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
                  }`}
                />
                <div className="relative z-10 flex items-center justify-between gap-2 flex-wrap">
                  <span className="px-3 py-1 rounded-full bg-black/55 border border-white/15 text-xs font-semibold text-white flex items-center gap-1.5 backdrop-blur-md">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        remoteStreamActive || peerConnected ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span>{remoteDisplayName}</span>
                  </span>
                  <RankBadge
                    rank={doctorInfo?.plusRank || user?.plusRank || 'Plus 1 (+)'}
                    size="xs"
                    patientFriendly={userRole === 'PATIENT'}
                    className="!bg-black/55 !text-emerald-200 !border-emerald-400/35 backdrop-blur-md whitespace-nowrap shrink-0"
                  />
                </div>

                {!remoteHasVideo && (
                  <div className="relative z-10 flex flex-col items-center justify-center my-auto text-center">
                    <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] p-1 shadow-xl">
                      <div className="w-full h-full rounded-full bg-[#160B3B] flex items-center justify-center text-2xl font-extrabold text-white">
                        {userRole === 'DOCTOR' ? 'PT' : 'MD'}
                      </div>
                    </div>
                    <span className="text-xs sm:text-sm text-purple-100 font-semibold mt-3">
                      {remoteStreamActive
                        ? 'Audio connected (peer camera off)'
                        : peerConnected
                        ? 'Peer joined — negotiating media...'
                        : 'Room ready — waiting for peer'}
                    </span>
                  </div>
                )}

                <div className="relative z-10 flex justify-between text-[11px] text-purple-200/80 font-mono">
                  <span>{remoteHasVideo ? 'WebRTC HD Stream' : remoteStreamActive ? 'WebRTC HD Voice' : 'Signaling Live'}</span>
                  <span>Room: {id?.substring(0, 8)}</span>
                </div>
              </div>

              {renderLocalPreviewCard(false)}
            </div>
          )}
        </div>

        {/* Full-Height Side Drawer: Live In-Call Chat or Clinical Notes & Rx */}
        {drawerTab && (
          <div className="w-full lg:w-[390px] xl:w-[420px] shrink-0 h-80 lg:h-full min-h-0 rounded-3xl p-4 sm:p-5 bg-white text-slate-800 border border-purple-200/80 flex flex-col space-y-3 shadow-2xl">
            {/* Drawer Mode Switcher */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 shrink-0">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setDrawerTab('chat')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    drawerTab === 'chat'
                      ? 'bg-white text-[#5B2BE0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Live Chat</span>
                  {unreadCount > 0 && drawerTab !== 'chat' && (
                    <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] leading-none">
                      {unreadCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setDrawerTab('notes')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    drawerTab === 'notes'
                      ? 'bg-white text-[#5B2BE0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Chart &amp; Rx</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#5B2BE0] font-mono font-bold">
                  {drawerTab === 'notes' ? 'Saved on End' : `${chatMessages.length} msgs`}
                </span>
                <button
                  type="button"
                  onClick={() => setDrawerTab(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                  title="Close panel"
                  aria-label="Close panel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {drawerTab === 'chat' ? (
              <>
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1 select-text">
                  {chatMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-slate-400">
                      <MessageSquare className="w-8 h-8 mb-2 text-purple-300" />
                      <p className="text-xs font-semibold text-slate-600">
                        In-call text &amp; prescription chat ready
                      </p>
                      <p className="text-[11px] mt-1">
                        Share medicine spellings, dosages, or clarifying links clearly alongside live audio.
                      </p>
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      const isOwn = String(msg.senderId) === String(userId);
                      const isRx = msg.messageType === 'RX_NOTE';
                      const timeStr = msg.sentAt
                        ? new Date(msg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : '';

                      if (isRx) {
                        return (
                          <div
                            key={msg.id}
                            className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-1.5 shadow-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                                <ClipboardCheck className="w-3.5 h-3.5" />
                                <span>Clinical Rx Note • {msg.senderName}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyMessage(msg.id, msg.text)}
                                className="text-[10px] font-bold text-emerald-700 hover:text-emerald-900 flex items-center gap-1 cursor-pointer"
                                title="Copy Rx instructions"
                              >
                                {copiedMsgId === msg.id ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed font-medium">
                              {msg.text}
                            </p>
                            <span className="block text-[10px] text-emerald-600 font-mono text-right">
                              {timeStr}
                            </span>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs leading-relaxed ${
                              isOwn
                                ? 'bg-[#5B2BE0] text-white rounded-br-sm'
                                : 'bg-[#F8F9FE] border border-slate-200 text-slate-800 rounded-bl-sm'
                            }`}
                          >
                            <span
                              className={`block text-[10px] font-bold mb-0.5 ${
                                isOwn ? 'text-purple-200' : 'text-[#5B2BE0]'
                              }`}
                            >
                              {isOwn ? 'You' : msg.senderName}
                            </span>
                            <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono mt-0.5 px-1">
                            {timeStr}
                          </span>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>

                <div className="space-y-1.5 pt-1 border-t border-slate-100 shrink-0">
                  {peerTyping && (
                    <p className="text-[11px] text-[#5B2BE0] font-medium px-1 animate-pulse">
                      {peerTyping} is typing...
                    </p>
                  )}
                  <form onSubmit={handleChatSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => handleChatInputChange(e.target.value)}
                      placeholder="Type a message or medicine name..."
                      maxLength={1200}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      className="p-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4920BF] text-white transition cursor-pointer disabled:opacity-40 shrink-0"
                      title="Send message"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-3 overflow-y-auto pr-1 flex-1 min-h-0">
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
                      Recommendations &amp; Rx Instructions
                    </label>
                    <textarea
                      rows={4}
                      value={recommendations}
                      onChange={(e) => setRecommendations(e.target.value)}
                      placeholder="Follow-up care, medications, dosage, or red-flag instructions..."
                      className="w-full p-3 rounded-xl bg-[#F8F9FE] border border-slate-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] resize-none"
                    />
                  </div>

                  {userRole === 'DOCTOR' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_RX_SNIPPETS.map((snippet, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              setRecommendations((prev) =>
                                prev.trim() ? `${prev.trim()}\n• ${snippet}` : `• ${snippet}`
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200 text-[10px] font-semibold transition cursor-pointer text-left"
                          >
                            + {snippet}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={handleSendRxToChat}
                        className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>Send Rx Note to Chat</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-[11px] text-slate-600 shrink-0">
                  <strong className="text-[#5B2BE0]">Audit Continuity:</strong> Notes &amp; Rx chat messages saved for this session appear in records after session end.
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Bottom Pinned Control Dock */}
      <div className="shrink-0 mx-auto rounded-full px-4 sm:px-6 py-2.5 bg-white/10 border border-white/20 backdrop-blur-xl flex items-center justify-center gap-2.5 sm:gap-3.5 relative z-10 shadow-2xl">
        <button
          type="button"
          onClick={handleToggleMic}
          className={`relative p-3 rounded-full transition cursor-pointer ${
            micOn
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-rose-500 text-white shadow-lg shadow-rose-500/30'
          }`}
          title={micOn ? 'Mute Microphone (AEC Active)' : 'Unmute Microphone'}
        >
          {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          {micOn && micLevel > 12 && (
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#190D40]" />
          )}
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
          onClick={handleToggleSpeaker}
          className={`p-3 rounded-full transition cursor-pointer ${
            !speakerMuted
              ? 'bg-white/15 text-white hover:bg-white/25'
              : 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/30'
          }`}
          title={
            speakerMuted
              ? 'Unmute Peer Audio'
              : 'Mute Peer Speaker (prevents echo when testing 2 tabs on same PC)'
          }
        >
          {speakerMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={() => toggleDrawerTab('chat')}
          className={`relative p-3 rounded-full transition cursor-pointer ${
            drawerTab === 'chat'
              ? 'bg-white text-[#5B2BE0] shadow-lg'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title="Toggle Live Chat"
        >
          <MessageSquare className="w-5 h-5" />
          {unreadCount > 0 && drawerTab !== 'chat' && (
            <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        <button
          type="button"
          disabled={ending}
          onClick={() => setConfirmEndOpen(true)}
          className="flex items-center space-x-2 px-5 sm:px-6 py-3 rounded-full bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/30 transition cursor-pointer disabled:opacity-50"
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
