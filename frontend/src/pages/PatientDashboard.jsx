import React, { useState, useEffect, useContext, useMemo, useRef } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import api from '../api';
import { getSocket } from '../socket';
import Navbar from '../components/Navbar';
import { useNavigate, Link } from 'react-router-dom';
import {
  AlertTriangle,
  Send,
  HeartPulse,
  Video,
  Clock,
  MessageSquare,
  ShieldCheck,
  Activity,
  Search,
  Sparkles,
  Paperclip,
  X,
  History,
  CheckCircle2,
  ChevronRight,
  Info,
  ExternalLink,
  Lock,
  UserCheck,
  Stethoscope,
  ChevronDown,
  ChevronUp,
  FileText,
  PhoneCall,
  Hospital,
  ArrowUpDown,
  Mic,
  MicOff,
  MessageCircle,
  FileCheck,
  Sliders,
  Camera,
  ScanLine,
  BookOpen,
  Flag,
  Loader2,
} from 'lucide-react';
import { CategoryBadge, Modal } from '../components/ui';
import ReportModal from '../components/ReportModal';
import ByteMedCopilotModal from '../components/ByteMedCopilotModal';

import doctorFemaleImg from '../assets/doctor_female_transparent.png';
import doctorMaleImg from '../assets/doctor.png';
import doctorHeroImg from '../assets/doctor_hero.png';

const CATEGORIES = [
  'All',
  'General',
  'Cardiology',
  'Dermatology',
  'Neurology',
  'Pediatrics',
  'Orthopedics',
];

const EMERGENCY_KEYWORDS = [
  'chest pain',
  'bleeding',
  'heart attack',
  'stroke',
  'unconscious',
  'breathing difficulty',
  'difficulty breathing',
  'severe burn',
  'head injury',
  'slurred speech',
  'seizure',
  'fainting',
];

const COMMON_CONCERNS = [
  {
    label: 'Migraine & Headaches',
    icon: Activity,
    text: 'I have had a persistent throbbing headache on my right temple for 3 days. It worsens under bright screens and causes mild nausea.',
  },
  {
    label: 'Skin Rash & Itching',
    icon: Sparkles,
    text: 'I noticed an itchy, circular red rash with a raised border on my forearm after outdoor gardening 2 days ago.',
  },
  {
    label: 'Chest Tightness',
    icon: HeartPulse,
    isUrgent: true,
    text: 'I felt sudden chest tightness and shortness of breath while climbing stairs 30 minutes ago.',
  },
  {
    label: 'Knee & Joint Pain',
    icon: Stethoscope,
    text: 'I twisted my right knee yesterday during sports. It is noticeably swollen, stiff, and painful when bearing weight.',
  },
];

const EMERGENCY_REGIONS = {
  US: { name: 'United States & Canada', number: '911', poison: '1-800-222-1222' },
  UK: { name: 'United Kingdom', number: '999', poison: '111' },
  EU_IN: { name: 'Europe & India', number: '112', poison: '112' },
  AU: { name: 'Australia', number: '000', poison: '13 11 26' },
};

const ENABLE_AI_PHOTO_CHECK = import.meta.env.VITE_ENABLE_AI_PHOTO_CHECK !== 'false';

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

function parseQueryDescription(rawText) {
  if (!rawText) return { meta: null, body: '' };
  const match = rawText.match(
    /^\[Duration:\s*([^|\]]+)\s*\|\s*Severity:\s*([^|\]]+)\s*\|\s*Patient:\s*([^\]]+)\]\s*\n+([\s\S]*)$/i
  );
  if (!match) return { meta: null, body: rawText };
  return {
    meta: {
      duration: match[1].trim(),
      severity: match[2].trim(),
      ageGroup: match[3].trim(),
    },
    body: match[4].trim(),
  };
}

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function compressImageToDataUrl(file, maxDim = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(String(reader.result));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const PatientDashboard = () => {
  const { user, updateUser } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();

  // Data states
  const [queries, setQueries] = useState([]);
  const [availableDoctors, setAvailableDoctors] = useState([]);
  const [loadingQueries, setLoadingQueries] = useState(true);

  // Primary Care Pathway
  const [activeCareMode, setActiveCareMode] = useState('ask');

  // Filter & Search states
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [feedFilter, setFeedFilter] = useState('all'); // 'all' | 'my' | 'emergency' | 'answered'
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'urgent' | 'answered'

  // Patient symptom input states
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState('');
  const [severity, setSeverity] = useState('4');
  const [ageGroup, setAgeGroup] = useState('Adult (18–64)');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [attachedFiles, setAttachedFiles] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [bookingDocId, setBookingDocId] = useState(null);

  // Doctor card selection
  const [selectedDocIndex, setSelectedDocIndex] = useState(0);
  const [selectedDoctorProfile, setSelectedDoctorProfile] = useState(null);

  // Region-aware emergency dispatch state
  const [emergencyRegion, setEmergencyRegion] = useState(() => {
    return localStorage.getItem('bytemed_emergency_region') || 'US';
  });

  // Emergency banner dismiss state
  const [bannerDismissed, setBannerDismissed] = useState(() => {
    return sessionStorage.getItem('bytemed_emergency_dismissed') === 'true';
  });

  // Voice dictation & clinical preset state
  const [isListening, setIsListening] = useState(false);
  const [voiceData, setVoiceData] = useState(null);
  const [transcribingSample, setTranscribingSample] = useState(false);
  const speechRecognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const mediaChunksRef = useRef([]);
  const mediaStreamRef = useRef(null);

  // UI accordion & tips states
  const [showTips, setShowTips] = useState(false);
  const [expandedQueries, setExpandedQueries] = useState({});

  // Follow-up, Triage Preview & Explainer Modals
  const [followUpModalQuery, setFollowUpModalQuery] = useState(null);
  const [followUpText, setFollowUpText] = useState('');
  const [submittingFollowUp, setSubmittingFollowUp] = useState(false);
  const [resolvingQueryId, setResolvingQueryId] = useState(null);
  const [triagePreview, setTriagePreview] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [showVerifiedExplainer, setShowVerifiedExplainer] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  // Patient Health & Allergy Safety Profile modal states
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyBloodGroup, setSafetyBloodGroup] = useState('');
  const [safetyAllergies, setSafetyAllergies] = useState('');
  const [safetyConditions, setSafetyConditions] = useState('');
  const [safetyMedications, setSafetyMedications] = useState('');
  const [safetyEmergencyContact, setSafetyEmergencyContact] = useState('');
  const [savingSafety, setSavingSafety] = useState(false);

  const openSafetyModal = () => {
    const hp = user?.healthProfile || {};
    setSafetyBloodGroup(hp.bloodGroup || '');
    setSafetyAllergies(Array.isArray(hp.allergies) ? hp.allergies.join(', ') : '');
    setSafetyConditions(Array.isArray(hp.chronicConditions) ? hp.chronicConditions.join(', ') : '');
    setSafetyMedications(Array.isArray(hp.currentMedications) ? hp.currentMedications.join(', ') : '');
    setSafetyEmergencyContact(hp.emergencyContact || '');
    setSafetyModalOpen(true);
  };

  const handleSaveSafetyProfile = async (e) => {
    e.preventDefault();
    setSavingSafety(true);
    try {
      const { data } = await api.put('/auth/health-profile', {
        bloodGroup: safetyBloodGroup,
        allergies: safetyAllergies,
        chronicConditions: safetyConditions,
        currentMedications: safetyMedications,
        emergencyContact: safetyEmergencyContact,
      });
      if (data?.user?.healthProfile) {
        updateUser({ healthProfile: data.user.healthProfile });
      }
      toast.success('Allergy & health safety profile saved cleanly!');
      setSafetyModalOpen(false);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Unable to save health safety profile.');
    } finally {
      setSavingSafety(false);
    }
  };

  const rawUserName = user?.name || '';
  const currentUserIdStr = user?.id ? user.id.toString() : '';

  const patientFirstName = useMemo(() => {
    const trimmed = rawUserName.trim();
    if (!trimmed) return 'Alice';
    return trimmed.split(' ')[0];
  }, [rawUserName]);

  // Live AI Routing & Urgency Preview (non-blocking)
  useEffect(() => {
    const cleanText = description.trim();
    const imageObsList = attachedFiles
      .map((f) => f.aiObservation || (!f.analyzing ? f.name : ''))
      .filter(Boolean);
    if (cleanText.length < 30 && !attachedFiles.some((f) => f.aiObservation)) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const { data } = await api.post('/queries/simulate-triage', {
          description: cleanText || imageObsList.join(' '),
          imageObservations: imageObsList,
        });
        setTriagePreview(data || null);
      } catch {
        // Keep silent if preview fails
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [description, attachedFiles]);

  const toggleExpand = (id) => {
    setExpandedQueries((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Live Emergency Keyword Detection
  const matchedEmergencyKeywords = useMemo(() => {
    const lower = description.toLowerCase();
    return EMERGENCY_KEYWORDS.filter((kw) => lower.includes(kw));
  }, [description]);

  const isEmergencyTyping = matchedEmergencyKeywords.length > 0;
  const effectiveBannerVisible = isEmergencyTyping || !bannerDismissed;

  const handleDismissBanner = () => {
    setBannerDismissed(true);
    sessionStorage.setItem('bytemed_emergency_dismissed', 'true');
  };

  const handleRegionChange = (newReg) => {
    setEmergencyRegion(newReg);
    localStorage.setItem('bytemed_emergency_region', newReg);
  };

  const currentEmergencyInfo = EMERGENCY_REGIONS[emergencyRegion] || EMERGENCY_REGIONS.US;

  const fetchQueries = async () => {
    try {
      setLoadingQueries(true);
      const url =
        selectedCategory === 'All'
          ? '/queries'
          : `/queries?category=${encodeURIComponent(selectedCategory)}`;
      const { data } = await api.get(url);
      setQueries(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching queries:', err);
    } finally {
      setLoadingQueries(false);
    }
  };

  const fetchAvailableDoctors = async () => {
    try {
      const { data } = await api.get('/doctors/available');
      setAvailableDoctors(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error fetching available doctors:', err);
    }
  };

  useEffect(() => {
    let active = true;
    const syncQueries = async () => {
      try {
        const url =
          selectedCategory === 'All'
            ? '/queries'
            : `/queries?category=${encodeURIComponent(selectedCategory)}`;
        const { data } = await api.get(url);
        if (active) setQueries(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('Error fetching queries:', err);
      } finally {
        if (active) setLoadingQueries(false);
      }
    };
    const syncAvailableDoctors = async () => {
      try {
        const { data } = await api.get('/doctors/available');
        if (active) setAvailableDoctors(Array.isArray(data) ? data : []);
      } catch (err) {
        console.error('Error fetching available doctors:', err);
      }
    };

    syncQueries();
    syncAvailableDoctors();
    const interval = setInterval(syncAvailableDoctors, 6000);

    const socket = getSocket();
    const onQueriesSync = () => syncQueries();
    const onDoctorsSync = () => syncAvailableDoctors();
    socket.on('response:created', onQueriesSync);
    socket.on('query:updated', onQueriesSync);
    socket.on('doctors:updated', onDoctorsSync);

    return () => {
      active = false;
      clearInterval(interval);
      socket.off('response:created', onQueriesSync);
      socket.off('query:updated', onQueriesSync);
      socket.off('doctors:updated', onDoctorsSync);
    };
  }, [selectedCategory]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      speechRecognitionRef.current?.stop?.();
    };
  }, []);

  const startBrowserSpeechFallback = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.info('Microphone audio recording or SpeechRecognition is required for voice input.');
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsListening(true);
        toast.info('Browser voice dictation listening...');
      };

      recognition.onresult = (event) => {
        let finalizedText = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          finalizedText += event.results[i][0].transcript;
        }
        const cleanSpeech = finalizedText.trim();
        if (cleanSpeech) {
          setVoiceData({
            transcript: cleanSpeech,
            confidence: 0.9,
            audioUrl: 'browser_speech_dictation.webm',
            isEdited: false
          });
          setDescription((prev) => {
            const cleanPrev = (prev || '').trim();
            return cleanPrev ? `${cleanPrev} ${cleanSpeech}` : cleanSpeech;
          });
        }
      };

      recognition.onerror = () => setIsListening(false);
      recognition.onend = () => setIsListening(false);
      speechRecognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleToggleVoice = async () => {
    if (isListening) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (speechRecognitionRef.current) {
        speechRecognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        mediaChunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            mediaChunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
          setIsListening(false);

          const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 400) return;

          setTranscribingSample(true);
          try {
            const audioBase64 = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
              reader.onerror = () => reject(new Error('Audio read failed'));
              reader.readAsDataURL(blob);
            });

            const { data } = await api.post('/queries/transcribe-voice', {
              audioBase64,
              mimeType: recorder.mimeType || 'audio/webm',
              language: 'auto'
            });

            if (data?.transcript) {
              setVoiceData({
                transcript: data.transcript,
                confidence: data.confidence || 0.92,
                audioUrl: data.audioUrl || 'patient_voice_recording.webm',
                isEdited: false
              });
              setDescription((prev) => {
                const cleanPrev = (prev || '').trim();
                return cleanPrev ? `${cleanPrev} ${data.transcript}` : data.transcript;
              });
              toast.success(
                `Transcribed via ${data.provider || 'Cloud STT'} (${Math.round((data.confidence || 0.92) * 100)}% conf)`
              );
            }
          } catch (err) {
            toast.error(err?.response?.data?.error || 'Could not transcribe voice recording.');
          } finally {
            setTranscribingSample(false);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
        setIsListening(true);
        toast.info('Recording voice note (EN / HI / Hinglish)... Click again to transcribe.');
        return;
      } catch {
        // Permission denied or device unavailable -> try browser speech fallback
      }
    }

    startBrowserSpeechFallback();
  };

  const handleVoicePreset = async (voiceSampleType) => {
    setTranscribingSample(true);
    try {
      const { data } = await api.post('/queries/transcribe-voice', { voiceSampleType });
      if (data?.transcript) {
        setVoiceData({
          transcript: data.transcript,
          confidence: data.confidence || 0.94,
          audioUrl: data.audioUrl || `mock_audio_sample_${voiceSampleType}.wav`,
          isEdited: false
        });
        setDescription(data.transcript);
        toast.info(`Transcribed clinical ${voiceSampleType} voice sample (${Math.round((data.confidence || 0.94) * 100)}% conf)`);
      }
    } catch {
      toast.error('Could not load simulated voice sample.');
    } finally {
      setTranscribingSample(false);
    }
  };

  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    try {
      const newAttachments = await Promise.all(
        files.map(async (file, idx) => {
          const dataUrl = await compressImageToDataUrl(file);
          return {
            id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            size: `${(file.size / 1024).toFixed(0)} KB`,
            url: dataUrl,
            dataUrl,
            type: file.type || 'image/jpeg',
            analyzing: true,
            aiObservation: '',
            visionProvider: null,
            visionUrgent: false,
            visionCategory: '',
          };
        })
      );

      setAttachedFiles((prev) => [...prev, ...newAttachments]);
      toast.success(`Attached ${files.length} diagnostic photo(s) — running AI visual triage...`);

      const currentContext = description.trim();
      await Promise.allSettled(
        newAttachments.map(async (item) => {
          try {
            const { data } = await api.post('/ai/vision-triage', {
              imageBase64: item.dataUrl,
              mimeType: item.type,
              filename: item.name,
              contextText: currentContext,
            });
            setAttachedFiles((prev) =>
              prev.map((f) =>
                f.id === item.id
                  ? {
                      ...f,
                      analyzing: false,
                      aiObservation:
                        data?.aiObservation ||
                        'Attached by patient for visual clinical triage',
                      visionProvider: data?.provider || 'offline-fallback',
                      visionUrgent: Boolean(data?.isUrgent),
                      visionCategory: data?.predictedCategory || '',
                    }
                  : f
              )
            );
            if (data?.isUrgent) {
              toast.warning(`AI visual screen flagged urgent findings in ${item.name}`);
            }
          } catch {
            setAttachedFiles((prev) =>
              prev.map((f) =>
                f.id === item.id
                  ? {
                      ...f,
                      analyzing: false,
                      aiObservation: 'Attached by patient for visual clinical triage',
                      visionProvider: 'offline-fallback',
                      visionUrgent: false,
                    }
                  : f
              )
            );
          }
        })
      );
    } catch {
      toast.error('Could not process selected photo. Please try another image.');
    }
  };

  const handleRemoveFile = (index) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitQuery = async (e) => {
    e.preventDefault();
    const cleanText = description.trim();

    if (!cleanText) {
      toast.warning('Please describe your symptoms before submitting.');
      return;
    }
    if (cleanText.length < 30) {
      toast.warning(
        `Please provide at least 30 characters for clinical accuracy (currently ${cleanText.length} characters).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const structuredHeader = `[Duration: ${duration || 'Not specified'} | Severity: ${severity}/10 | Patient: ${ageGroup}]`;
      const fullClinicalDescription = `${structuredHeader}\n\n${cleanText}`;

      const payload = {
        description: fullClinicalDescription,
        patientId: user?.id,
        isAnonymous,
        voiceData: voiceData
          ? {
              ...voiceData,
              isEdited: cleanText !== (voiceData.transcript || '').trim()
            }
          : null,
        images: attachedFiles.map((f) => ({
          url: f.dataUrl || f.url,
          label: f.name,
          aiObservation:
            f.aiObservation || 'Attached by patient for visual clinical triage',
        })),
      };

      const { data } = await api.post('/queries', payload);
      setDescription('');
      setDuration('');
      setVoiceData(null);
      setAttachedFiles([]);
      setTriagePreview(null);
      toast.success(
        `Inquiry submitted to ${data.category || 'General'}! A verified physician will review it shortly.`
      );
      fetchQueries();
    } catch {
      toast.error('Failed to submit question. Please check your network connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBookDoctor = async (doctorId) => {
    setBookingDocId(doctorId);
    try {
      const { data } = await api.post(`/doctors/${doctorId}/book`, { patientId: user?.id });
      toast.success('Doctor reserved. Entering encrypted consultation room...');
      navigate(data.roomUrl);
    } catch (err) {
      toast.error(
        err.response?.data?.message ||
          'Doctor is currently in another consultation. Please try again in a few moments.'
      );
      fetchAvailableDoctors();
    } finally {
      setBookingDocId(null);
    }
  };

  const handleSendFollowUp = async (e) => {
    e.preventDefault();
    if (!followUpText.trim() || !followUpModalQuery) return;
    setSubmittingFollowUp(true);
    try {
      const { data } = await api.post(`/queries/${followUpModalQuery._id}/follow-up`, {
        patientId: user?.id,
        question: followUpText.trim(),
      });
      toast.success('Follow-up question delivered to responding physicians.');
      setQueries((prev) => prev.map((q) => (q._id === data._id ? data : q)));
      setFollowUpModalQuery(null);
      setFollowUpText('');
    } catch {
      toast.error('Failed to send follow-up. Please try again.');
    } finally {
      setSubmittingFollowUp(false);
    }
  };

  const handleResolveQuery = async (queryId) => {
    setResolvingQueryId(queryId);
    try {
      const { data } = await api.put(`/queries/${queryId}/status`, { status: 'RESOLVED' });
      setQueries((prev) =>
        prev.map((q) => (q._id === queryId ? { ...q, status: data.status || 'RESOLVED' } : q))
      );
      toast.success('Inquiry marked as resolved.');
    } catch {
      toast.error('Could not update inquiry status. Please try again.');
    } finally {
      setResolvingQueryId(null);
    }
  };

  // Filter & Sort Queries
  const filteredQueries = useMemo(() => {
    let result = [...queries];

    if (searchQuery.trim()) {
      const term = searchQuery.toLowerCase();
      result = result.filter(
        (q) =>
          (q.title || '').toLowerCase().includes(term) ||
          (q.description || '').toLowerCase().includes(term) ||
          (q.category || '').toLowerCase().includes(term)
      );
    }

    if (feedFilter === 'emergency') {
      result = result.filter((q) => q.aiTriage?.isEmergency);
    } else if (feedFilter === 'answered') {
      result = result.filter((q) => q.status === 'ANSWERED' || q.status === 'RESOLVED');
    } else if (feedFilter === 'my') {
      result = result.filter((q) => {
        const pId = q.patientId?._id || q.patientId;
        return pId && currentUserIdStr && pId.toString() === currentUserIdStr;
      });
    }

    if (sortBy === 'urgent') {
      result.sort((a, b) => (b.aiTriage?.isEmergency ? 1 : 0) - (a.aiTriage?.isEmergency ? 1 : 0));
    } else if (sortBy === 'answered') {
      result.sort(
        (a, b) =>
          (b.status === 'ANSWERED' || b.status === 'RESOLVED' ? 1 : 0) -
          (a.status === 'ANSWERED' || a.status === 'RESOLVED' ? 1 : 0)
      );
    } else {
      result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    return result;
  }, [queries, searchQuery, feedFilter, sortBy, currentUserIdStr]);

  const myInquiriesCount = useMemo(() => {
    return queries.filter((q) => {
      const pId = q.patientId?._id || q.patientId;
      return pId && currentUserIdStr && pId.toString() === currentUserIdStr;
    }).length;
  }, [queries, currentUserIdStr]);

  const myAnsweredCount = useMemo(() => {
    return queries.filter((q) => {
      const pId = q.patientId?._id || q.patientId;
      return (
        pId &&
        currentUserIdStr &&
        pId.toString() === currentUserIdStr &&
        (q.status === 'ANSWERED' || q.status === 'RESOLVED')
      );
    }).length;
  }, [queries, currentUserIdStr]);

  const visibleTriagePreview =
    description.trim().length >= 30 || attachedFiles.some((f) => f.aiObservation)
      ? triagePreview
      : null;

  const activeDoctor = availableDoctors[selectedDocIndex] || availableDoctors[0];
  const numericSeverity = Number(severity);

  return (
    <div className="min-h-[100dvh] bg-[#F6F4FE] text-slate-800 flex flex-col font-sans selection:bg-purple-100 selection:text-[#5B2BE0]">
      {/* =====================================================================
          1. PERSISTENT DISMISSIBLE EMERGENCY BANNER
         ===================================================================== */}
      {effectiveBannerVisible && (
        <aside
          role="region"
          aria-label="Medical Emergency Notice"
          className="w-full bg-rose-50 border-b border-rose-200 text-rose-900 px-4 sm:px-6 lg:px-8 py-2.5 text-xs sm:text-sm font-medium z-50 transition-all duration-200"
        >
          <div className="max-w-[1780px] mx-auto flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
            <div className="flex items-center space-x-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
              <p className="leading-snug">
                <strong className="text-rose-950 font-bold">Medical Emergency Notice:</strong> If
                you are experiencing chest pain, difficulty breathing, sudden severe bleeding, or
                slurred speech, call your local emergency service immediately.
              </p>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              <a
                href={`tel:${currentEmergencyInfo.number}`}
                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
                aria-label={`Call local emergency dispatch at ${currentEmergencyInfo.number}`}
              >
                <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Call {currentEmergencyInfo.number}</span>
              </a>

              {!isEmergencyTyping && (
                <button
                  type="button"
                  onClick={handleDismissBanner}
                  className="p-1.5 rounded-md text-rose-700 hover:text-rose-900 hover:bg-rose-100 transition cursor-pointer"
                  aria-label="Dismiss emergency notice for this session"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* 2. Top Navigation Bar */}
      <Navbar />

      {/* =====================================================================
          3. MAIN WORKSPACE
         ===================================================================== */}
      <main
        id="main-content"
        className="flex-1 w-full max-w-[1780px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10 py-4 sm:py-6 space-y-6"
      >
        {/* ===================================================================
            SYSTEMATIC PATIENT HERO CARE COMMAND BAR
           =================================================================== */}
        <section
          aria-labelledby="patient-greeting"
          className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#180C42] via-[#2D176E] to-[#5B2BE0] text-white p-5 sm:p-7 shadow-[0_16px_40px_rgba(30,16,80,0.14)] border border-purple-400/20"
        >
          {/* Decorative Ambient Orbs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 right-16 w-72 h-72 rounded-full bg-purple-400/20 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-10 w-64 h-64 rounded-full bg-indigo-400/20 blur-3xl"
          />

          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
            {/* Greeting + Quick Pathways */}
            <div className="space-y-4 max-w-2xl">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-purple-100 backdrop-blur-md">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                  <span>ByteMed Patient Care Workspace</span>
                </div>
                <h1
                  id="patient-greeting"
                  className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight"
                >
                  {getTimeGreeting()}, {patientFirstName}
                </h1>
                <p className="text-sm sm:text-base text-purple-100/90 leading-relaxed">
                  Describe your symptoms for verified doctor guidance, run a 24/7 AI skin check, or
                  connect for a live video consultation.
                </p>
              </div>

              {/* Systematic Quick Action Pills */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveCareMode('ask');
                    document
                      .getElementById('care-pathway-card')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white text-[#4C1D95] hover:bg-purple-50 text-xs sm:text-sm font-bold shadow-sm transition cursor-pointer inline-flex items-center gap-2"
                >
                  <MessageSquare className="w-4 h-4 text-[#5B2BE0]" />
                  <span>Ask a Doctor</span>
                </button>

                {ENABLE_AI_PHOTO_CHECK && (
                  <button
                    type="button"
                    onClick={() => navigate('/patient/skin-assessment')}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/25 text-white text-xs sm:text-sm font-semibold backdrop-blur-md transition cursor-pointer inline-flex items-center gap-2"
                  >
                    <ScanLine className="w-4 h-4 text-purple-200" />
                    <span>AI Skin Photo Check</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-purple-200/40 text-white text-xs sm:text-sm font-semibold backdrop-blur-md transition cursor-pointer inline-flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>AI Symptom Copilot</span>
                </button>

                <Link
                  to="/patient/assessments"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-purple-100 hover:text-white text-xs sm:text-sm font-semibold backdrop-blur-md transition inline-flex items-center gap-2"
                >
                  <History className="w-4 h-4" />
                  <span>My Skin Reports</span>
                </Link>
              </div>
            </div>

            {/* Interactive Live Metric Tiles (100% real computed data) */}
            <div className="grid grid-cols-3 gap-3 sm:gap-4 shrink-0 xl:min-w-[420px]">
              <button
                type="button"
                onClick={() => {
                  setFeedFilter('my');
                  document
                    .getElementById('community-board')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-left rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 backdrop-blur-md p-3.5 sm:p-4 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-purple-200">
                  <span>My Questions</span>
                  <FileText className="w-4 h-4 text-purple-200 hidden sm:block" />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-1">
                  {myInquiriesCount}
                </div>
                <div className="text-xs text-purple-200/80 mt-0.5 truncate">View inquiries</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFeedFilter('answered');
                  document
                    .getElementById('community-board')
                    ?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-left rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 backdrop-blur-md p-3.5 sm:p-4 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-purple-200">
                  <span>Answered</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-300 hidden sm:block" />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-1">
                  {myAnsweredCount}
                </div>
                <div className="text-xs text-purple-200/80 mt-0.5 truncate">Doctor replies</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (availableDoctors.length > 0) {
                    setActiveCareMode('video');
                    document
                      .getElementById('care-pathway-card')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  } else if (ENABLE_AI_PHOTO_CHECK) {
                    navigate('/patient/skin-assessment');
                  }
                }}
                className="text-left rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 backdrop-blur-md p-3.5 sm:p-4 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-purple-200">
                  <span>Live Doctors</span>
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      availableDoctors.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-amber-300'
                    }`}
                  />
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-1">
                  {availableDoctors.length}
                </div>
                <div className="text-xs text-purple-200/80 mt-0.5 truncate">
                  {availableDoctors.length > 0 ? 'Online now' : '24/7 AI ready'}
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* ===================================================================
            TWO-COLUMN WORKSPACE GRID (66% Main Flow / 34% Sticky Care Rail)
           =================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* =================================================================
              COLUMN 1: CARE PATHWAY & COMMUNITY BOARD
             ================================================================= */}
          <div className="lg:col-span-8 space-y-6">
            {/* ---------------------------------------------------------------
                CARD A: SYSTEMATIC CARE PATHWAY WORKSPACE
               --------------------------------------------------------------- */}
            <section
              id="care-pathway-card"
              aria-label="Choose Care Pathway"
              className="bg-white rounded-2xl p-5 sm:p-7 border border-purple-200/70 shadow-[0_6px_28px_rgba(30,16,80,0.05)] space-y-6"
            >
              {/* Conversational Copilot Quick Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-[#F8F9FE] to-purple-50/90 border border-purple-200/70">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#5B2BE0] text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-slate-900">
                      Not sure what to write to the doctor?
                    </p>
                    <p className="text-xs text-slate-600">
                      Chat in English, Hindi, or Hinglish with ByteMed AI Copilot to draft a clear clinical summary.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCopilotOpen(true)}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white hover:bg-purple-100/70 text-[#4C1D95] border border-purple-300 text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition cursor-pointer shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#5B2BE0]" />
                  <span>Open AI Copilot</span>
                </button>
              </div>

              {/* Patient Allergy & Health Safety Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-bold text-slate-800">Medical Safety Profile:</span>
                  {user?.healthProfile?.bloodGroup && (
                    <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-200 text-emerald-900 font-bold">
                      {user.healthProfile.bloodGroup}
                    </span>
                  )}
                  {user?.healthProfile?.allergies?.length > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-800 font-bold">
                      Allergies: {user.healthProfile.allergies.join(', ')}
                    </span>
                  ) : (
                    <span className="text-slate-600">No drug allergies recorded</span>
                  )}
                  {user?.healthProfile?.chronicConditions?.length > 0 && (
                    <span className="text-slate-700 font-medium">
                      • Conditions: {user.healthProfile.chronicConditions.join(', ')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    to="/patient/consultations"
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-purple-50 border border-slate-200 text-slate-700 hover:text-[#5B2BE0] font-bold transition"
                  >
                    Rx History
                  </Link>
                  <button
                    type="button"
                    onClick={openSafetyModal}
                    className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold transition cursor-pointer"
                  >
                    {user?.healthProfile?.allergies?.length || user?.healthProfile?.chronicConditions?.length
                      ? 'Edit Profile'
                      : 'Add Allergies'}
                  </button>
                </div>
              </div>

              {/* Segmented Care Pathway Switcher */}
              <div
                role="tablist"
                aria-label="Care Options"
                className="grid grid-cols-1 sm:grid-cols-2 p-1.5 rounded-2xl bg-[#F4F2FC] border border-purple-100 gap-1.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeCareMode === 'ask'}
                  onClick={() => setActiveCareMode('ask')}
                  className={`min-h-[54px] px-4 py-2.5 rounded-xl text-left transition cursor-pointer flex items-center justify-between ${
                    activeCareMode === 'ask'
                      ? 'bg-white text-slate-900 shadow-sm font-bold border border-purple-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                  }`}
                >
                  <div className="flex items-center space-x-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        activeCareMode === 'ask'
                          ? 'bg-purple-100 text-[#5B2BE0]'
                          : 'bg-white text-slate-500'
                      }`}
                    >
                      <MessageSquare className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold">Ask a Doctor</div>
                      <div className="text-xs text-slate-500 font-normal">
                        Written triage • Reply in 2–4 hours
                      </div>
                    </div>
                  </div>
                  {activeCareMode === 'ask' && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[#5B2BE0] shrink-0" />
                  )}
                </button>

                {availableDoctors.length > 0 || !ENABLE_AI_PHOTO_CHECK ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeCareMode === 'video'}
                    onClick={() => setActiveCareMode('video')}
                    className={`min-h-[54px] px-4 py-2.5 rounded-xl text-left transition cursor-pointer flex items-center justify-between ${
                      activeCareMode === 'video'
                        ? 'bg-white text-slate-900 shadow-sm font-bold border border-purple-200/80'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60 font-medium'
                    }`}
                  >
                    <div className="flex items-center space-x-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                          activeCareMode === 'video'
                            ? 'bg-purple-100 text-[#5B2BE0]'
                            : 'bg-white text-slate-500'
                        }`}
                      >
                        <Video className="w-4.5 h-4.5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold">Talk to a Doctor Now</div>
                        <div className="text-xs text-slate-500 font-normal">
                          Live Video •{' '}
                          {availableDoctors.length > 0 ? '~5 min wait' : 'Queue refreshing'}
                        </div>
                      </div>
                    </div>
                    {availableDoctors.length > 0 && (
                      <span className="inline-flex items-center space-x-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200 shrink-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Live</span>
                      </span>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => navigate('/patient/skin-assessment')}
                    className="min-h-[54px] px-4 py-2.5 rounded-xl text-left transition cursor-pointer flex items-center justify-between text-slate-700 hover:text-[#5B2BE0] hover:bg-white font-medium"
                  >
                    <div className="flex items-center space-x-3">
                      <div className="w-9 h-9 rounded-xl bg-purple-50 text-[#5B2BE0] flex items-center justify-center">
                        <Camera className="w-4.5 h-4.5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold">AI Skin Assessment (24/7)</div>
                        <div className="text-xs text-slate-500 font-normal">
                          Doctors offline • Instant photo check
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center space-x-1 text-xs font-bold text-[#5B2BE0] bg-purple-50 px-2.5 py-1 rounded-full border border-purple-200 shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-[#5B2BE0]" />
                      <span>Open</span>
                    </span>
                  </button>
                )}
              </div>

              {/* -------------------------------------------------------------
                  MODE 1: SYSTEMATIC 3-STEP ASYNC QUESTION FORM
                 ------------------------------------------------------------- */}
              {activeCareMode === 'ask' && (
                <div className="space-y-5 animate-in fade-in duration-150">
                  {/* Section Title & Tips Toggle */}
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                        Describe What You&apos;re Experiencing
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        Follow the guided steps below so verified physicians can triage accurately.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowTips(!showTips)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] text-xs font-semibold inline-flex items-center space-x-1.5 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B2BE0]"
                      aria-expanded={showTips}
                    >
                      <Info className="w-4 h-4" aria-hidden="true" />
                      <span>{showTips ? 'Hide clinical tips' : 'Symptom tips'}</span>
                      {showTips ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Tips Drawer */}
                  {showTips && (
                    <div className="p-4 rounded-xl bg-purple-50/80 border border-purple-200 text-xs sm:text-sm text-slate-700 space-y-2">
                      <h4 className="font-bold text-slate-900 flex items-center space-x-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#5B2BE0]" />
                        <span>Key details that help your physician give accurate advice:</span>
                      </h4>
                      <ul className="space-y-1 pl-5 list-disc leading-relaxed text-slate-600">
                        <li>
                          <strong>Timeline:</strong> Note whether symptoms started suddenly or built
                          up over days.
                        </li>
                        <li>
                          <strong>Triggers &amp; Relief:</strong> Mention what makes discomfort
                          better or worse (e.g. resting, eating, bright light).
                        </li>
                        <li>
                          <strong>Medications Taken:</strong> Include any over-the-counter tablets
                          or remedies already tried.
                        </li>
                      </ul>
                    </div>
                  )}

                  {/* Quick-Fill Concern Templates */}
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-slate-600 uppercase tracking-wider block">
                      Quick symptom templates (click to pre-fill):
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {COMMON_CONCERNS.map((item, idx) => {
                        const IconComponent = item.icon;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setDescription(item.text)}
                            className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium transition cursor-pointer flex items-center space-x-2 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B2BE0] ${
                              item.isUrgent
                                ? 'bg-rose-50/70 hover:bg-rose-50 text-rose-900 border-rose-200 hover:border-rose-300'
                                : 'bg-slate-50 hover:bg-purple-50 text-slate-700 hover:text-[#5B2BE0] border-slate-200 hover:border-purple-200'
                            }`}
                          >
                            <IconComponent
                              className={`w-4 h-4 shrink-0 ${
                                item.isUrgent ? 'text-rose-600' : 'text-[#5B2BE0]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Form */}
                  <form onSubmit={handleSubmitQuery} className="space-y-5">
                    {/* STEP 1: STRUCTURED CLINICAL CONTEXT */}
                    <div className="p-4 sm:p-5 rounded-2xl bg-[#F8F9FE] border border-slate-200/90 space-y-3.5">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-2">
                          <span className="w-5 h-5 rounded-full bg-[#5B2BE0] text-white text-xs font-bold inline-flex items-center justify-center">
                            1
                          </span>
                          <Sliders className="w-3.5 h-3.5 text-[#5B2BE0]" />
                          <span>Clinical Context (Optional)</span>
                        </span>
                        <span className="text-xs text-slate-500">Helps physicians triage faster</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        {/* Duration */}
                        <div>
                          <label
                            htmlFor="duration-select"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            How long?
                          </label>
                          <select
                            id="duration-select"
                            value={duration}
                            onChange={(e) => setDuration(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] cursor-pointer"
                          >
                            <option value="">Select duration...</option>
                            <option value="Less than 24 hours">Less than 24 hours</option>
                            <option value="1 – 3 days">1 to 3 days</option>
                            <option value="About a week">About a week</option>
                            <option value="More than a week">More than a week</option>
                            <option value="Several months">Several months</option>
                          </select>
                        </div>

                        {/* Discomfort Level */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label
                              htmlFor="severity-slider"
                              className="text-xs font-semibold text-slate-700"
                            >
                              Discomfort level
                            </label>
                            <span
                              className={`text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                numericSeverity <= 3
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : numericSeverity <= 6
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {severity}/10 (
                              {numericSeverity <= 3
                                ? 'Mild'
                                : numericSeverity <= 6
                                  ? 'Moderate'
                                  : 'Severe'}
                              )
                            </span>
                          </div>
                          <input
                            id="severity-slider"
                            type="range"
                            min="1"
                            max="10"
                            value={severity}
                            onChange={(e) => setSeverity(e.target.value)}
                            className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#5B2BE0] mt-2.5"
                          />
                        </div>

                        {/* Age Group */}
                        <div>
                          <label
                            htmlFor="age-group-select"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            Patient age group
                          </label>
                          <select
                            id="age-group-select"
                            value={ageGroup}
                            onChange={(e) => setAgeGroup(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] cursor-pointer"
                          >
                            <option value="Adult (18–64)">Adult (18–64)</option>
                            <option value="Child (0–12)">Child (0–12)</option>
                            <option value="Teen (13–17)">Teen (13–17)</option>
                            <option value="Senior (65+)">Senior (65+)</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* STEP 2: SYMPTOM DESCRIPTION + VOICE + ATTACHMENTS */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <label
                          htmlFor="symptom-input"
                          className="text-xs sm:text-sm font-bold text-slate-900 flex items-center space-x-2"
                        >
                          <span className="w-5 h-5 rounded-full bg-[#5B2BE0] text-white text-xs font-bold inline-flex items-center justify-center">
                            2
                          </span>
                          <span>
                            Symptom Description <span className="text-rose-600">*</span>
                          </span>
                        </label>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleToggleVoice}
                            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer ${
                              isListening
                                ? 'bg-rose-100 text-rose-700 border border-rose-300 animate-pulse'
                                : 'bg-slate-100 hover:bg-purple-50 text-slate-700 hover:text-[#5B2BE0] border border-slate-200'
                            }`}
                            aria-label={
                              isListening ? 'Stop voice recording' : 'Dictate symptoms using voice'
                            }
                          >
                            {isListening ? (
                              <>
                                <MicOff className="w-3.5 h-3.5 text-rose-600" />
                                <span>Listening... (Click to stop)</span>
                              </>
                            ) : (
                              <>
                                <Mic className="w-3.5 h-3.5 text-[#5B2BE0]" />
                                <span>Voice Input</span>
                              </>
                            )}
                          </button>

                          {[
                            { id: 'cardio', label: 'Cardio Sample' },
                            { id: 'derm', label: 'Derm Sample' },
                            { id: 'neuro', label: 'Neuro Sample' }
                          ].map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={transcribingSample}
                              onClick={() => handleVoicePreset(preset.id)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-purple-50/70 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200/80 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                              title="Simulate clinical speech-to-text sample"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <textarea
                        id="symptom-input"
                        rows={4}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        maxLength={1000}
                        placeholder="Describe how you feel, where the discomfort is located, and any medications or treatments you have already tried..."
                        className="w-full p-4 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-500 text-sm sm:text-base leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] focus:border-transparent transition"
                      />

                      {/* Live Minimum Character Counter */}
                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <div>
                          {description.trim().length === 0 ? (
                            <span className="text-slate-500">
                              Minimum 30 characters recommended for clinical review.
                            </span>
                          ) : description.trim().length < 30 ? (
                            <span className="text-amber-700 font-medium">
                              <span className="tabular-nums font-bold">
                                {description.trim().length}
                              </span>{' '}
                              / 30 characters minimum
                            </span>
                          ) : (
                            <span className="text-emerald-700 font-semibold flex items-center space-x-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Good clinical detail level</span>
                            </span>
                          )}
                        </div>

                        <div className="tabular-nums text-slate-500 font-medium">
                          {description.length} / 1000
                        </div>
                      </div>

                      {/* Live AI Clinical Routing Preview Pill */}
                      {visibleTriagePreview && (
                        <div className="p-3 rounded-xl bg-purple-50/75 border border-purple-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center space-x-2">
                            <Sparkles className="w-4 h-4 text-[#5B2BE0] shrink-0" />
                            <span className="font-semibold text-slate-700">AI Routing Preview:</span>
                            <CategoryBadge category={visibleTriagePreview.predictedCategory} size="xs" />
                          </div>
                          <span
                            className={`font-medium ${
                              visibleTriagePreview.isEmergency ? 'text-rose-700 font-bold' : 'text-slate-600'
                            }`}
                          >
                            {visibleTriagePreview.safetySignal}
                          </span>
                        </div>
                      )}

                      {/* Diagnostic Attachments Preview */}
                      {attachedFiles.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 mt-2">
                          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                            Attached diagnostic photos ({attachedFiles.length}):
                          </span>
                          <div className="flex flex-col gap-2">
                            {attachedFiles.map((file, idx) => (
                              <div
                                key={file.id || idx}
                                className="relative group flex items-start justify-between gap-2.5 bg-white px-3 py-2 rounded-xl border border-slate-200 text-xs"
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <img
                                    src={file.url}
                                    alt={file.name}
                                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 mt-0.5"
                                  />
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-semibold text-slate-800 truncate max-w-[180px]">
                                        {file.name}
                                      </span>
                                      <span className="text-slate-500 tabular-nums">({file.size})</span>
                                      {file.visionUrgent && (
                                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[10px] uppercase">
                                          <AlertTriangle className="w-2.5 h-2.5" /> Urgent
                                        </span>
                                      )}
                                      {file.visionCategory && !file.analyzing && (
                                        <span className="px-1.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 font-semibold text-[10px]">
                                          {file.visionCategory}
                                        </span>
                                      )}
                                      {file.visionProvider === 'bharatderm-swin-cbm' && !file.analyzing && (
                                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px]">
                                          Swin-CBM Real ML
                                        </span>
                                      )}
                                    </div>
                                    {file.analyzing ? (
                                      <p className="text-[11px] text-teal-700 flex items-center gap-1.5 font-medium">
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        Running AI visual triage...
                                      </p>
                                    ) : file.aiObservation ? (
                                      <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-3">
                                        {file.aiObservation}
                                      </p>
                                    ) : null}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFile(idx)}
                                  className="text-slate-400 hover:text-rose-600 transition ml-1 mt-0.5 cursor-pointer shrink-0"
                                  aria-label={`Remove photo ${file.name}`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* STEP 3: PRIVACY & SUBMIT BAR */}
                    <div className="p-4 rounded-2xl bg-[#F8F9FE] border border-slate-200 space-y-4">
                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <label
                            htmlFor="anonymous-toggle"
                            className="text-xs sm:text-sm font-bold text-slate-900 cursor-pointer flex items-center space-x-2"
                          >
                            <span className="w-5 h-5 rounded-full bg-[#5B2BE0] text-white text-xs font-bold inline-flex items-center justify-center">
                              3
                            </span>
                            <span>Post anonymously on community board</span>
                          </label>
                          <p className="text-xs text-slate-600 pl-7">
                            Your real name stays hidden. Doctors only see your age group and symptoms.
                          </p>
                        </div>

                        <button
                          type="button"
                          id="anonymous-toggle"
                          role="switch"
                          aria-checked={isAnonymous}
                          onClick={() => setIsAnonymous(!isAnonymous)}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] ${
                            isAnonymous ? 'bg-[#5B2BE0]' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              isAnonymous ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="pt-3 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="space-y-0.5 max-w-md">
                          <p className="text-xs text-slate-700 flex items-center space-x-1.5 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#5B2BE0] shrink-0" />
                            <span>
                              A verified doctor will reply within about 2–4 hours. You&apos;ll get a
                              notification.
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">
                            Not for emergencies. For life-threatening symptoms, call{' '}
                            {currentEmergencyInfo.number}.
                          </p>
                        </div>

                        <div className="flex items-center space-x-2.5 shrink-0">
                          <label
                            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-1.5 focus-within:ring-2 focus-within:ring-[#5B2BE0]"
                            title="Attach diagnostic photo"
                          >
                            <Paperclip className="w-4 h-4 text-slate-500" />
                            <span>Photo</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handleFileUpload}
                              className="sr-only"
                            />
                          </label>

                          <button
                            type="submit"
                            disabled={submitting || description.trim().length < 30}
                            className="min-h-[48px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#5B2BE0] to-[#6D28D9] hover:from-[#4C1D95] hover:to-[#5B2BE0] text-white text-xs sm:text-sm font-bold shadow-sm transition flex items-center space-x-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B2BE0] focus-visible:ring-offset-2"
                          >
                            {submitting ? (
                              <>
                                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                <span>Submitting inquiry...</span>
                              </>
                            ) : (
                              <>
                                <Send className="w-4 h-4" />
                                <span>Submit Medical Question</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </form>
                </div>
              )}

              {/* -------------------------------------------------------------
                  MODE 2: LIVE VIDEO CONSULTATION
                 ------------------------------------------------------------- */}
              {activeCareMode === 'video' && (
                <div className="space-y-4 animate-in fade-in duration-150 pt-1">
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                      On-Demand 1-on-1 Video Consultation
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                      Connect immediately with an on-duty board-certified physician in a private,
                      encrypted room.
                    </p>
                  </div>

                  {activeDoctor ? (
                    <div className="p-5 rounded-2xl bg-[#F8F9FE] border border-purple-200/70 space-y-4">
                      <div className="flex items-start space-x-4">
                        <img
                          src={doctorFemaleImg || doctorHeroImg}
                          alt={`Dr. ${activeDoctor.name}`}
                          className="w-16 h-16 rounded-2xl object-cover bg-purple-100 border border-purple-200 shrink-0"
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = doctorMaleImg;
                          }}
                        />

                        <div className="min-w-0 space-y-1 flex-1">
                          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                            <h3 className="font-bold text-base text-slate-900">
                              Dr. {activeDoctor.name}
                            </h3>

                            <span className="inline-flex items-center space-x-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              <span>Online now</span>
                            </span>

                            <button
                              type="button"
                              onClick={() => setShowVerifiedExplainer(true)}
                              className="inline-flex items-center space-x-1 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 px-2.5 py-0.5 rounded-full border border-purple-200 cursor-pointer"
                              title="Click to view verification standards"
                            >
                              <ShieldCheck className="w-3 h-3 text-[#5B2BE0]" />
                              <span>Verified physician</span>
                            </button>
                          </div>

                          <div className="text-xs sm:text-sm text-slate-700 font-semibold">
                            {activeDoctor.specialty || 'General Medicine'} •{' '}
                            {activeDoctor.plusRank || 'Plus 1 (+)'}
                            {activeDoctor.averagePatientRating
                              ? ` • ★ ${activeDoctor.averagePatientRating}`
                              : ''}
                          </div>

                          <div className="text-xs text-slate-600">
                            {activeDoctor.credentials || 'Verified ByteMed Physician'}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={bookingDocId === activeDoctor._id}
                        onClick={() => handleBookDoctor(activeDoctor._id)}
                        className="w-full min-h-[48px] px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#5B2BE0] to-[#6D28D9] hover:from-[#4C1D95] hover:to-[#5B2BE0] text-white text-sm font-bold shadow-sm flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-60 transition active:scale-[0.99]"
                      >
                        {bookingDocId === activeDoctor._id ? (
                          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                          <>
                            <Video className="w-4 h-4" />
                            <span>Start video call</span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : (
                    <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
                      <Stethoscope className="w-8 h-8 text-[#5B2BE0] mx-auto" />
                      <h4 className="font-bold text-sm text-slate-900">
                        Doctor queue is currently refreshing
                      </h4>
                      <p className="text-xs text-slate-600 max-w-sm mx-auto">
                        You can ask a question on the board or run a 24/7 AI skin check while
                        physicians come online.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* ---------------------------------------------------------------
                CARD B: COMMUNITY HEALTH INQUIRIES & ADVICE FEED
               --------------------------------------------------------------- */}
            <section
              id="community-board"
              aria-labelledby="community-feed-heading"
              className="space-y-4"
            >
              {/* Feed Controls Header */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-purple-200/70 shadow-xs space-y-4">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div>
                    <h2 id="community-feed-heading" className="text-lg font-bold text-slate-900">
                      Community Medical Questions &amp; Doctor Guidance
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Explore verified physician responses ({filteredQueries.length} shown).
                    </p>
                  </div>

                  {/* Search + Sort Bar */}
                  <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                    <div className="relative flex-1 sm:min-w-[220px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Search questions or symptoms..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full min-h-[40px] pl-9 pr-8 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Clear search query"
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="relative shrink-0">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        aria-label="Sort community inquiries"
                        className="min-h-[40px] pl-8 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                      >
                        <option value="newest">Newest first</option>
                        <option value="urgent">Urgent first</option>
                        <option value="answered">Answered first</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Filter Pills + Specialty Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center space-x-1.5 flex-wrap gap-y-1.5">
                    <button
                      type="button"
                      onClick={() => setFeedFilter('all')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        feedFilter === 'all'
                          ? 'bg-[#5B2BE0] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      All Inquiries
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedFilter('my')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        feedFilter === 'my'
                          ? 'bg-[#5B2BE0] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      My Questions ({myInquiriesCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedFilter('answered')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        feedFilter === 'answered'
                          ? 'bg-[#5B2BE0] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Answered Only
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedFilter('emergency')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        feedFilter === 'emergency'
                          ? 'bg-rose-600 text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Urgent Triage
                    </button>
                  </div>

                  {/* Specialty Chips */}
                  <div className="flex items-center space-x-1 overflow-x-auto pb-1 text-xs">
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg font-medium whitespace-nowrap transition cursor-pointer ${
                          selectedCategory === cat
                            ? 'bg-slate-900 text-white font-bold'
                            : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Feed Queries Cards */}
              {loadingQueries ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="bg-white rounded-2xl p-6 border border-slate-200 space-y-3 animate-pulse"
                    >
                      <div className="h-4 bg-slate-200 rounded w-1/4" />
                      <div className="h-5 bg-slate-200 rounded w-3/4" />
                      <div className="h-4 bg-slate-200 rounded w-full" />
                    </div>
                  ))}
                </div>
              ) : filteredQueries.length === 0 ? (
                <div className="bg-white rounded-2xl p-10 text-center border border-purple-200/70 text-slate-600 space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-full bg-purple-50 text-[#5B2BE0] mx-auto flex items-center justify-center">
                    <MessageSquare className="w-6 h-6" />
                  </div>
                  <h3 className="font-bold text-slate-900 text-base">No questions match</h3>
                  <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
                    {feedFilter === 'my'
                      ? "You haven't asked any questions yet. Use the symptom form above to receive structured guidance from board-certified physicians."
                      : 'No questions match your current filters. Clear search terms or select All Inquiries.'}
                  </p>
                  {(feedFilter !== 'all' || selectedCategory !== 'All' || searchQuery.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFeedFilter('all');
                        setSelectedCategory('All');
                        setSearchQuery('');
                      }}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200 text-xs font-bold transition cursor-pointer"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredQueries.map((q) => {
                    const parsedQuery = parseQueryDescription(q.description);
                    const cleanBody = parsedQuery.body;
                    const isExpanded = !!expandedQueries[q._id];
                    const isLong = cleanBody.length > 240;
                    const displayDescription =
                      isLong && !isExpanded ? cleanBody.slice(0, 240) + '...' : cleanBody;

                    const isMyQuestion =
                      user?.id && (q.patientId?._id === user.id || q.patientId === user.id);

                    const isAnswered = q.status === 'ANSWERED' || q.status === 'RESOLVED';
                    const isUrgent = !!q.aiTriage?.isEmergency;

                    return (
                      <article
                        key={q._id}
                        className={`bg-white rounded-2xl p-5 sm:p-6 border transition-all shadow-xs space-y-3.5 ${
                          isUrgent
                            ? 'border-rose-300 bg-rose-50/10'
                            : 'border-slate-200/90 hover:border-purple-200'
                        }`}
                      >
                        {/* Status Badges & Author Header */}
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isUrgent && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-xs font-bold border border-rose-200">
                                <AlertTriangle className="w-3 h-3 text-rose-600" />
                                <span>Urgent Triage</span>
                              </span>
                            )}

                            {q.status === 'RESOLVED' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold border border-emerald-300">
                                <CheckCircle2 className="w-3 h-3 text-emerald-700" />
                                <span>Resolved</span>
                              </span>
                            ) : isAnswered ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-xs font-bold border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Answered by Doctor</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-semibold border border-amber-200">
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>Awaiting Doctor Review</span>
                              </span>
                            )}

                            {isMyQuestion && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-100 text-[#5B2BE0] text-xs font-bold border border-purple-200">
                                <UserCheck className="w-3 h-3" />
                                <span>Your Question</span>
                              </span>
                            )}

                            <CategoryBadge category={q.category} size="xs" />
                          </div>

                          <div className="flex items-center space-x-1.5 text-xs text-slate-500 tabular-nums">
                            <span>
                              {new Date(q.createdAt).toLocaleDateString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </span>
                            <span>•</span>
                            <span className="font-medium text-slate-700">
                              {q.isAnonymous
                                ? 'Anonymous Patient'
                                : q.patientId?.name || 'Patient'}
                            </span>
                          </div>
                        </div>

                        {/* Title */}
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                          {q.title}
                        </h3>

                        {/* Clean Parsed Clinical Metadata Micro-Pills */}
                        {parsedQuery.meta && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2.5 py-1 rounded-lg bg-[#F8F9FE] border border-slate-200 text-slate-700 font-medium">
                              Duration: <strong>{parsedQuery.meta.duration}</strong>
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-[#F8F9FE] border border-slate-200 text-slate-700 font-medium tabular-nums">
                              Severity: <strong>{parsedQuery.meta.severity}</strong>
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-[#F8F9FE] border border-slate-200 text-slate-700 font-medium">
                              Patient: <strong>{parsedQuery.meta.ageGroup}</strong>
                            </span>
                          </div>
                        )}

                        {/* Attached Photos */}
                        {q.media?.images && q.media.images.length > 0 && (
                          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                            <span className="text-xs font-bold text-slate-700 block">
                              Attached Diagnostic Photo{q.media.images.length > 1 ? 's' : ''} (
                              {q.media.images.length})
                            </span>
                            <div className="flex flex-wrap gap-3">
                              {q.media.images.map((imgItem, imgIdx) => (
                                <button
                                  key={imgIdx}
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({
                                      url: imgItem.url,
                                      label: imgItem.label || 'Diagnostic Photo',
                                      aiObservation: imgItem.aiObservation,
                                    })
                                  }
                                  className="flex items-center space-x-3 bg-white hover:bg-purple-50/50 p-2 rounded-xl border border-slate-200 hover:border-purple-300 transition text-left cursor-pointer"
                                  title="Click to enlarge photo"
                                >
                                  <img
                                    src={imgItem.url}
                                    alt={imgItem.label || 'Diagnostic Photo'}
                                    className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                                  />
                                  <div className="text-xs max-w-[200px]">
                                    <span className="font-semibold text-slate-800 block truncate">
                                      {imgItem.label || 'Clinical visual'}
                                    </span>
                                    {imgItem.aiObservation && (
                                      <span className="text-slate-500 line-clamp-2 block mt-0.5">
                                        {imgItem.aiObservation}
                                      </span>
                                    )}
                                    <span className="text-[#5B2BE0] font-semibold block mt-0.5">
                                      Click to zoom
                                    </span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Description */}
                        <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                          {displayDescription}
                          {isLong && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(q._id)}
                              className="ml-2 text-xs text-[#5B2BE0] hover:underline font-bold inline-flex items-center space-x-0.5 cursor-pointer"
                            >
                              <span>{isExpanded ? 'Show less' : 'Read full'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>

                        {/* AI Triage Banner if Emergency */}
                        {isUrgent && (
                          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1">
                            <span className="font-bold flex items-center gap-1.5 text-rose-950">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                              <span>Clinical Urgency Flag</span>
                            </span>
                            <p className="leading-relaxed">
                              This inquiry exhibits symptoms that require emergency evaluation. If
                              symptoms persist or worsen, call {currentEmergencyInfo.number}.
                            </p>
                          </div>
                        )}

                        {/* Responding Doctors Advice Section */}
                        <ResponsesSection queryId={q._id} />

                        {/* Follow-Up Q&A Conversation Thread */}
                        {q.followUps && q.followUps.length > 0 && (
                          <div className="pt-2 space-y-2.5">
                            <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center space-x-1.5">
                              <MessageCircle className="w-3.5 h-3.5 text-[#5B2BE0]" />
                              <span>Follow-Up Thread ({q.followUps.length})</span>
                            </div>
                            <div className="space-y-2">
                              {q.followUps.map((fu, fuIdx) => (
                                <div
                                  key={fu._id || fuIdx}
                                  className="p-3.5 rounded-xl bg-purple-50/60 border border-purple-200/70 space-y-2 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2 text-slate-600">
                                    <span className="font-bold text-slate-900">
                                      {q.isAnonymous && !isMyQuestion
                                        ? 'Anonymous Patient Follow-Up'
                                        : isMyQuestion
                                          ? 'Your Follow-Up'
                                          : `${fu.patientId?.name || 'Patient'} Follow-Up`}
                                    </span>
                                    <span className="tabular-nums text-slate-500">
                                      {new Date(fu.createdAt).toLocaleDateString(undefined, {
                                        month: 'short',
                                        day: 'numeric',
                                      })}
                                    </span>
                                  </div>
                                  <p className="text-slate-800 leading-relaxed">{fu.question}</p>

                                  {fu.reply ? (
                                    <div className="p-3 rounded-lg bg-white border border-purple-200/80 space-y-1">
                                      <div className="flex items-center justify-between gap-2 flex-wrap">
                                        <span className="font-bold text-[#5B2BE0] inline-flex items-center gap-1">
                                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                          <span>
                                            Dr. {fu.doctorId?.name || 'Physician'}
                                            {fu.doctorId?.plusRank
                                              ? ` (${fu.doctorId.plusRank})`
                                              : ''}
                                          </span>
                                        </span>
                                        {fu.repliedAt && (
                                          <span className="text-slate-500 tabular-nums">
                                            {new Date(fu.repliedAt).toLocaleDateString(undefined, {
                                              month: 'short',
                                              day: 'numeric',
                                            })}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-slate-700 leading-relaxed">{fu.reply}</p>
                                    </div>
                                  ) : (
                                    <div className="text-amber-800 font-medium inline-flex items-center gap-1.5">
                                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                                      <span>Awaiting physician clarification</span>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Patient Follow-up & Mark Resolved Triggers */}
                        {isMyQuestion && isAnswered && (
                          <div className="pt-2 border-t border-slate-100 flex items-center justify-end flex-wrap gap-2">
                            {q.status === 'ANSWERED' && (
                              <button
                                type="button"
                                disabled={resolvingQueryId === q._id}
                                onClick={() => handleResolveQuery(q._id)}
                                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer disabled:opacity-60"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {resolvingQueryId === q._id
                                    ? 'Marking...'
                                    : 'Mark as Resolved'}
                                </span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setFollowUpModalQuery(q)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Ask Physician Follow-Up</span>
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* =================================================================
              COLUMN 2: STICKY RIGHT CARE RAIL
             ================================================================= */}
          <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
            {/* 1. ON-DUTY DOCTOR CARD / AI SKIN PHOTO FALLBACK */}
            <div className="bg-white rounded-2xl p-5 border border-purple-200/70 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center space-x-2">
                  <span className="relative flex h-2.5 w-2.5">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        availableDoctors.length > 0 ? 'bg-emerald-400' : 'bg-purple-400'
                      }`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                        availableDoctors.length > 0 ? 'bg-emerald-500' : 'bg-[#5B2BE0]'
                      }`}
                    />
                  </span>
                  <h3 className="font-bold text-sm sm:text-base text-slate-900">
                    {availableDoctors.length > 0
                      ? 'Doctors Available Now'
                      : 'On-Demand Triage Hub'}
                  </h3>
                </div>

                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border tabular-nums ${
                    availableDoctors.length > 0
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : 'text-[#5B2BE0] bg-purple-50 border-purple-200'
                  }`}
                >
                  {availableDoctors.length}{' '}
                  {availableDoctors.length === 1 ? 'doctor online' : 'doctors online'}
                </span>
              </div>

              {activeDoctor ? (
                <div className="space-y-3.5">
                  <div className="flex items-start space-x-3.5">
                    <img
                      src={doctorFemaleImg || doctorHeroImg}
                      alt={`Dr. ${activeDoctor.name}`}
                      className="w-16 h-16 rounded-2xl object-cover bg-purple-100 border border-purple-200 shrink-0"
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = doctorMaleImg;
                      }}
                    />

                    <div className="min-w-0 space-y-1 flex-1">
                      <div className="flex items-center space-x-1.5 flex-wrap">
                        <span className="font-bold text-sm sm:text-base text-slate-900">
                          Dr. {activeDoctor.name}
                        </span>

                        <button
                          type="button"
                          onClick={() => setShowVerifiedExplainer(true)}
                          className="inline-flex items-center space-x-0.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 px-2 py-0.5 rounded-full border border-purple-200 cursor-pointer"
                          title="Verified by ByteMed Medical Board"
                        >
                          <ShieldCheck className="w-3 h-3 text-[#5B2BE0]" />
                          <span>Verified</span>
                        </button>
                      </div>

                      <div className="text-xs text-slate-700 font-semibold">
                        {activeDoctor.specialty || 'General Medicine'} •{' '}
                        {activeDoctor.plusRank || 'Plus 1 (+)'}
                        {activeDoctor.averagePatientRating
                          ? ` • ★ ${activeDoctor.averagePatientRating}`
                          : ''}
                      </div>

                      <div className="text-xs text-slate-600 leading-snug">
                        {activeDoctor.credentials || 'Verified ByteMed Physician'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedDoctorProfile(activeDoctor)}
                      className="text-[#5B2BE0] hover:underline font-semibold cursor-pointer inline-flex items-center space-x-1"
                    >
                      <span>View credentials &amp; bio</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                    <span className="text-emerald-700 font-semibold">
                      {activeDoctor.availability === 'AVAILABLE' ? 'Ready now' : 'Wait: ~5 min'}
                    </span>
                  </div>

                  {availableDoctors.length > 1 && (
                    <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 text-slate-600">
                      <span>
                        Doctor {selectedDocIndex + 1} of {availableDoctors.length}
                      </span>
                      <div className="flex items-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDocIndex((prev) =>
                              prev > 0 ? prev - 1 : availableDoctors.length - 1
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedDocIndex((prev) =>
                              prev < availableDoctors.length - 1 ? prev + 1 : 0
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={bookingDocId === activeDoctor._id}
                    onClick={() => handleBookDoctor(activeDoctor._id)}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#5B2BE0] to-[#6D28D9] hover:from-[#4C1D95] hover:to-[#5B2BE0] text-white text-xs sm:text-sm font-bold shadow-xs flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-60 transition active:scale-[0.99]"
                  >
                    {bookingDocId === activeDoctor._id ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <Video className="w-4 h-4" />
                        <span>Start video call</span>
                      </>
                    )}
                  </button>
                </div>
              ) : ENABLE_AI_PHOTO_CHECK ? (
                <div className="p-4 sm:p-5 rounded-xl bg-purple-50/75 border border-purple-200 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <div className="w-8 h-8 rounded-xl bg-white text-[#5B2BE0] flex items-center justify-center shadow-xs">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <h4 className="font-bold text-sm text-slate-900">
                        Instant AI photo check (24/7)
                      </h4>
                    </div>
                    <span className="text-xs font-bold text-[#5B2BE0] bg-white px-2 py-0.5 rounded-full border border-purple-200">
                      24/7
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    Upload a photo of a skin condition for quick guidance while doctors are
                    offline.
                  </p>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-md border border-slate-200">
                      Not a diagnosis
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate('/patient/skin-assessment')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold transition flex items-center space-x-1.5 shadow-xs cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Start AI Skin Check</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-1.5">
                  <Stethoscope className="w-6 h-6 text-[#5B2BE0] mx-auto" />
                  <p className="text-xs text-slate-600">
                    No doctor currently in queue. Doctors answer board inquiries within hours.
                  </p>
                </div>
              )}
            </div>

            {/* 2. SKIN HEALTH & RECORDS TOOLKIT (Systematic Quick Links) */}
            <div className="bg-white rounded-2xl p-5 border border-purple-200/70 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-bold text-xs sm:text-sm text-slate-900 flex items-center space-x-1.5">
                  <ScanLine className="w-4 h-4 text-[#5B2BE0]" />
                  <span>Skin Health &amp; Reports</span>
                </span>
                <span className="text-xs font-semibold text-[#5B2BE0] bg-purple-50 px-2 py-0.5 rounded-full">
                  Toolkit
                </span>
              </div>

              <div className="space-y-2">
                {ENABLE_AI_PHOTO_CHECK && (
                  <Link
                    to="/patient/skin-assessment"
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8F9FE] hover:bg-purple-50 border border-slate-200/80 hover:border-purple-200 transition group"
                  >
                    <div className="flex items-center space-x-2.5">
                      <Camera className="w-4 h-4 text-[#5B2BE0]" />
                      <span className="text-xs font-semibold text-slate-800 group-hover:text-[#5B2BE0]">
                        New AI Skin Photo Check
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#5B2BE0]" />
                  </Link>
                )}

                <Link
                  to="/patient/assessments"
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8F9FE] hover:bg-purple-50 border border-slate-200/80 hover:border-purple-200 transition group"
                >
                  <div className="flex items-center space-x-2.5">
                    <History className="w-4 h-4 text-[#5B2BE0]" />
                    <span className="text-xs font-semibold text-slate-800 group-hover:text-[#5B2BE0]">
                      My Assessment Reports
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#5B2BE0]" />
                </Link>

                <Link
                  to="/patient/skin-health"
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[#F8F9FE] hover:bg-purple-50 border border-slate-200/80 hover:border-purple-200 transition group"
                >
                  <div className="flex items-center space-x-2.5">
                    <BookOpen className="w-4 h-4 text-[#5B2BE0]" />
                    <span className="text-xs font-semibold text-slate-800 group-hover:text-[#5B2BE0]">
                      Skin Condition Library
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#5B2BE0]" />
                </Link>
              </div>
            </div>

            {/* 3. REGION-AWARE EMERGENCY HELPLINE CARD */}
            <div className="bg-white rounded-2xl p-5 border border-purple-200/70 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-bold text-xs sm:text-sm text-slate-900 flex items-center space-x-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>Emergency Dispatch</span>
                </span>

                <select
                  value={emergencyRegion}
                  onChange={(e) => handleRegionChange(e.target.value)}
                  className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-slate-700 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#5B2BE0]"
                  aria-label="Select emergency region"
                >
                  <option value="US">USA / Canada (911)</option>
                  <option value="UK">United Kingdom (999)</option>
                  <option value="EU_IN">Europe / India (112)</option>
                  <option value="AU">Australia (000)</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-rose-50 border border-rose-200">
                <div className="flex items-center space-x-2.5">
                  <PhoneCall className="w-4 h-4 text-rose-600" />
                  <div>
                    <div className="text-xs text-rose-950 font-bold">Emergency Number</div>
                    <div className="text-base font-extrabold text-rose-900 tabular-nums">
                      {currentEmergencyInfo.number}
                    </div>
                  </div>
                </div>

                <a
                  href={`tel:${currentEmergencyInfo.number}`}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center space-x-1 shadow-xs cursor-pointer"
                >
                  <span>Call</span>
                </a>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-600 px-1 pt-0.5">
                <span>Poison Control Helpline:</span>
                <a
                  href={`tel:${currentEmergencyInfo.poison.replace(/\s+/g, '')}`}
                  className="font-bold text-slate-800 tabular-nums hover:text-[#5B2BE0]"
                >
                  {currentEmergencyInfo.poison}
                </a>
              </div>

              <a
                href="https://www.google.com/maps/search/nearest+hospital+emergency+room"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[38px] px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:text-[#5B2BE0] hover:bg-purple-50 border border-slate-200 flex items-center justify-between transition"
              >
                <span className="flex items-center space-x-1.5">
                  <Hospital className="w-3.5 h-3.5 text-[#5B2BE0]" />
                  <span>Find nearest hospital ER</span>
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
            </div>

            {/* 4. PATIENT TRUST & SAFETY CARD */}
            <div className="bg-white rounded-2xl p-5 border border-purple-200/70 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="text-xs sm:text-sm font-bold text-slate-900 flex items-center space-x-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#5B2BE0]" />
                  <span>Patient Trust &amp; Safety</span>
                </span>
                <span className="text-xs text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                  Protected
                </span>
              </div>

              <ul className="space-y-2.5 text-xs text-slate-600">
                <li className="flex items-start space-x-2.5">
                  <Lock className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5" />
                  <span>
                    <strong>Private Consultations:</strong> Video rooms and anonymous questions
                    safeguard your medical privacy.
                  </span>
                </li>

                <li className="flex items-start space-x-2.5">
                  <Stethoscope className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5" />
                  <span>
                    <strong>Double-Checked Care:</strong> Answers are double-checked by other
                    doctors to ensure clinical accuracy.
                  </span>
                </li>

                <li className="flex items-start space-x-2.5">
                  <FileCheck className="w-4 h-4 text-[#5B2BE0] shrink-0 mt-0.5" />
                  <span>
                    <strong>Recorded &amp; Audited:</strong> Any edits to a doctor&apos;s answer are
                    recorded in an audit log for accountability.
                  </span>
                </li>
              </ul>

              <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 leading-snug">
                Free questions, answered by board-certified doctors.
              </div>
            </div>
          </aside>
        </div>

        {/* ===================================================================
            4. FULL-WIDTH HEALTHCARE FOOTER
           =================================================================== */}
        <footer className="w-full pt-8 pb-6 border-t border-purple-200/60 mt-8 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6 text-xs text-slate-600">
            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-[#5B2BE0] to-[#7C3AED] flex items-center justify-center text-white shadow-xs">
                  <HeartPulse className="w-3.5 h-3.5" />
                </div>
                <span className="font-extrabold text-base text-slate-900 tracking-tight">
                  Byte<span className="text-[#5B2BE0]">Med</span>
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                A community-first healthcare platform connecting patients with board-certified
                physicians for structured triage, expert advice, and live video consultations.
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="font-bold text-slate-900 uppercase tracking-wider block">
                Patient Services
              </span>
              <ul className="space-y-1 text-slate-600">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCareMode('ask');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="hover:text-[#5B2BE0] cursor-pointer"
                  >
                    Ask a Verified Physician
                  </button>
                </li>
                <li>
                  <Link to="/patient/skin-assessment" className="hover:text-[#5B2BE0]">
                    AI Skin Assessment (24/7)
                  </Link>
                </li>
                <li>
                  <Link to="/patient/assessments" className="hover:text-[#5B2BE0]">
                    My Assessment History
                  </Link>
                </li>
                <li>
                  <Link to="/patient/skin-health" className="hover:text-[#5B2BE0]">
                    Skin Health Library
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <span className="font-bold text-slate-900 uppercase tracking-wider block">
                Trust &amp; Standards
              </span>
              <ul className="space-y-1 text-slate-600">
                <li>
                  <span>End-to-End Encrypted Consultations</span>
                </li>
                <li>
                  <span>Verified Medical Licensing</span>
                </li>
                <li>
                  <span>Audited Clinical Advice Trail</span>
                </li>
                <li>
                  <span>Patient Privacy by Default</span>
                </li>
              </ul>
            </div>

            <div className="space-y-1.5">
              <span className="font-bold text-rose-700 uppercase tracking-wider flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                <span>Emergency Advisory</span>
              </span>
              <p className="text-slate-600 leading-relaxed">
                ByteMed is not an emergency response provider. For chest pain, severe bleeding, or
                acute trauma, call <strong>{currentEmergencyInfo.number}</strong> immediately.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-600 gap-2">
            <div>
              © {new Date().getFullYear()} ByteMed Healthcare Network. All rights reserved.
            </div>
            <div className="flex items-center space-x-3">
              <span>Privacy Policy</span>
              <span>•</span>
              <span>Terms of Service</span>
              <span>•</span>
              <span>Medical Disclaimer</span>
            </div>
          </div>
        </footer>
      </main>

      {/* =====================================================================
          5. MODALS (Crisp Light Surface matching Patient Theme)
         ===================================================================== */}
      {selectedDoctorProfile && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setSelectedDoctorProfile(null)}
          title={`Dr. ${selectedDoctorProfile.name}`}
          subtitle="Verified Physician Profile & Licensing Record"
        >
          <div className="space-y-4 text-slate-800 text-xs sm:text-sm">
            <div className="flex items-center space-x-4 p-4 rounded-xl bg-purple-50 border border-purple-200">
              <img
                src={doctorFemaleImg || doctorHeroImg}
                alt={`Dr. ${selectedDoctorProfile.name}`}
                className="w-16 h-16 rounded-2xl object-cover bg-white border border-purple-200"
              />
              <div className="space-y-1">
                <div className="flex items-center space-x-1.5">
                  <span className="font-bold text-base text-slate-900">
                    Dr. {selectedDoctorProfile.name}
                  </span>
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    Verified MD
                  </span>
                </div>
                <div className="text-xs text-[#5B2BE0] font-semibold">
                  {selectedDoctorProfile.specialty || 'General Medicine'} •{' '}
                  {selectedDoctorProfile.plusRank || 'Plus 1 (+)'}
                </div>
                <div className="text-xs text-slate-600">
                  {selectedDoctorProfile.credentials || 'Verified ByteMed Physician'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-700 block">
                Board Verification &amp; Clinical Metrics
              </span>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs text-slate-700">
                <div>
                  <strong>Credentials:</strong>{' '}
                  {selectedDoctorProfile.credentials || 'Verified State Medical Board Licensure'}
                </div>
                <div>
                  <strong>Specialty:</strong>{' '}
                  {selectedDoctorProfile.specialty || 'General Medicine'}
                </div>
                <div>
                  <strong>Patient Rating:</strong>{' '}
                  {selectedDoctorProfile.averagePatientRating
                    ? `★ ${selectedDoctorProfile.averagePatientRating}/5.0`
                    : '5.0/5.0'}{' '}
                  • <strong>Live Sessions:</strong> {selectedDoctorProfile.liveSessionsCount ?? 0}
                </div>
                {selectedDoctorProfile.bio && (
                  <div className="pt-1 border-t border-slate-200/70">
                    <strong>Bio:</strong> {selectedDoctorProfile.bio}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedDoctorProfile(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold cursor-pointer"
              >
                Close Profile
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showVerifiedExplainer && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setShowVerifiedExplainer(false)}
          title="What does 'Verified Physician' mean?"
          subtitle="ByteMed Clinical Credentialing Standards"
        >
          <div className="space-y-4 text-xs sm:text-sm text-slate-700">
            <p className="leading-relaxed">
              Every doctor answering questions or conducting video consultations on ByteMed
              undergoes primary-source credential verification before seeing patients.
            </p>

            <div className="space-y-2.5">
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                <span className="font-bold text-slate-900 block">
                  1. Active Medical License Validation
                </span>
                <span className="text-xs text-slate-600">
                  Verified directly with the relevant State Medical Board.
                </span>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                <span className="font-bold text-slate-900 block">
                  2. Board Certification &amp; Training
                </span>
                <span className="text-xs text-slate-600">
                  Residency and specialty board certifications independently audited.
                </span>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                <span className="font-bold text-slate-900 block">
                  3. Continuous Peer Evaluation
                </span>
                <span className="text-xs text-slate-600">
                  Clinical recommendations undergo peer review to ensure adherence to standard
                  guidelines.
                </span>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowVerifiedExplainer(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#5B2BE0] text-white text-xs font-bold cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </Modal>
      )}

      {followUpModalQuery && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setFollowUpModalQuery(null)}
          title="Ask a Clinical Follow-Up"
          subtitle={`Regarding inquiry: "${followUpModalQuery.title}"`}
        >
          <form onSubmit={handleSendFollowUp} className="space-y-4 text-slate-800">
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              If a responding doctor requested additional details or if you need clarification on
              their guidance, enter your follow-up below.
            </p>

            <textarea
              rows={4}
              value={followUpText}
              onChange={(e) => setFollowUpText(e.target.value)}
              required
              placeholder="e.g. 'Dr. Smith, the discomfort has stabilized, but I developed a mild headache after taking the paracetamol...'"
              className="w-full p-3.5 text-xs sm:text-sm rounded-xl bg-slate-50 border border-slate-300 text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
            />

            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setFollowUpModalQuery(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingFollowUp || !followUpText.trim()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold disabled:opacity-60 cursor-pointer"
              >
                {submittingFollowUp ? 'Sending...' : 'Send Follow-Up'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {safetyModalOpen && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setSafetyModalOpen(false)}
          title="Health & Allergy Safety Profile"
          subtitle="Auto-attached safely to your AI Copilot chats & doctor inquiries (even when posting anonymously)"
        >
          <form onSubmit={handleSaveSafetyProfile} className="space-y-3.5 text-slate-800 text-xs sm:text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Blood Group</label>
                <select
                  value={safetyBloodGroup}
                  onChange={(e) => setSafetyBloodGroup(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                >
                  <option value="">Not specified</option>
                  {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                    <option key={bg} value={bg}>{bg}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Emergency Contact</label>
                <input
                  type="text"
                  value={safetyEmergencyContact}
                  onChange={(e) => setSafetyEmergencyContact(e.target.value)}
                  placeholder="Name & phone (e.g., Sister +91-98xxx)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-rose-800 mb-1">
                Drug / Food Allergies (comma-separated)
              </label>
              <input
                type="text"
                value={safetyAllergies}
                onChange={(e) => setSafetyAllergies(e.target.value)}
                placeholder="e.g., Penicillin, Sulfa drugs, Ibuprofen, Peanuts"
                className="w-full px-3 py-2 rounded-xl bg-rose-50/40 border border-rose-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Chronic Conditions (comma-separated)
              </label>
              <input
                type="text"
                value={safetyConditions}
                onChange={(e) => setSafetyConditions(e.target.value)}
                placeholder="e.g., Asthma, Type 2 Diabetes, Hypertension"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Current Medications (comma-separated)
              </label>
              <input
                type="text"
                value={safetyMedications}
                onChange={(e) => setSafetyMedications(e.target.value)}
                placeholder="e.g., Metformin 500mg, Cetirizine 10mg"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSafetyModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSafety}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
              >
                {savingSafety ? 'Saving...' : 'Save Safety Profile'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {previewImage && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setPreviewImage(null)}
          title={previewImage.label || 'Diagnostic Photo Preview'}
          subtitle={previewImage.aiObservation || 'Patient uploaded visual attachment'}
          maxWidth="max-w-3xl"
        >
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center max-h-[65vh]">
              <img
                src={previewImage.url}
                alt={previewImage.label || 'Diagnostic Photo'}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </Modal>
      )}

      <ByteMedCopilotModal
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        onUseDraft={(draft) => {
          if (draft?.description) {
            setDescription(draft.description);
          }
          setActiveCareMode('ask');
          setTimeout(() => {
            document.getElementById('symptom-input')?.focus();
            document.getElementById('care-pathway-card')?.scrollIntoView({ behavior: 'smooth' });
          }, 80);
        }}
      />
    </div>
  );
};

// =============================================================================
// SUBCOMPONENT: STRUCTURED PHYSICIAN RESPONSES
// =============================================================================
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

export default PatientDashboard;
