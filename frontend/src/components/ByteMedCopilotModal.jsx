import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Camera,
  CheckCircle2,
  Send,
  Sparkles,
  Stethoscope,
  User,
} from 'lucide-react';
import Modal from './ui/Modal';
import api from '../api';

const EXPLICIT_ML_URL = (import.meta.env.VITE_ML_API_URL || '').trim().replace(/\/+$/, '');
const IS_LOCAL_HOST =
  typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname);
const ML_API_URL = EXPLICIT_ML_URL || (IS_LOCAL_HOST ? 'http://localhost:8000' : '');

const STARTER_CHIPS = {
  general: [
    'Mujhe 4 din se skin par laal khujli wale patches hain',
    'I have a throbbing headache and mild fever since yesterday',
    'Which ByteMed specialist should I ask for knee swelling?',
  ],
  assessment: [
    'Explain what my Skin Check result means in simple words',
    'Kya yeh skin condition chhoone se phailti hai?',
    'What creams or treatments should I avoid before seeing a doctor?',
  ],
};

let messageSeq = 0;
function nextMessageId(prefix) {
  messageSeq += 1;
  return `${prefix}_${messageSeq}`;
}

function compressImageToBase64(file, maxSide = 768) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(dataUrl.replace(/^data:image\/jpeg;base64,/, ''));
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

function renderFormattedLines(text) {
  return String(text || '')
    .split('\n')
    .map((line, i) => {
      // Render **bold** segments safely without dangerouslySetInnerHTML
      const parts = line.split(/(\*\*[^*]+\*\*)/g);
      return (
        <p key={i} className={line.trim() === '' ? 'h-2' : 'leading-relaxed'}>
          {parts.map((seg, idx) =>
            seg.startsWith('**') && seg.endsWith('**') ? (
              <strong key={idx} className="font-bold">
                {seg.slice(2, -2)}
              </strong>
            ) : (
              <React.Fragment key={idx}>{seg}</React.Fragment>
            )
          )}
        </p>
      );
    });
}

const ByteMedCopilotDialog = ({
  onClose,
  assessmentContext: initialAssessmentContext = null,
  initialLanguage = 'en',
  onUseDraft = null,
}) => {
  const [activeAssessment, setActiveAssessment] = useState(initialAssessmentContext);
  const topCondition =
    activeAssessment?.possibleConditions?.[0] || activeAssessment?.conditions?.[0] || null;

  const [messages, setMessages] = useState(() => {
    const welcomeText = topCondition
      ? `Namaste! Main **ByteMed AI Clinical Copilot** hoon.\n\nMaine aapki **Skin Check report (${topCondition.name})** load kar li hai. Aap mujhse English, Hindi ya Hinglish mein poochh sakte hain — jaise yeh result kya batata hai, kya yeh contagious hai, ya doctor se kya poochhna chahiye.`
      : `Namaste! Main **ByteMed AI Clinical Copilot** hoon.\n\nApne symptoms English, Hindi ya Hinglish mein batayein — ya **Photo** button se skin image / medical report bhejkar AI se step-by-step analysis aur doctor summary tayyar karwayein.`;

    return [
      {
        id: 'welcome',
        role: 'assistant',
        content: welcomeText,
        provider: 'bytemed-clinical-rag',
      },
    ];
  });

  const [aiStatus, setAiStatus] = useState(null);
  const [inputValue, setInputValue] = useState('');
  const [sending, setSending] = useState(false);
  const [analyzingPhoto, setAnalyzingPhoto] = useState(false);
  const [suggestedPrompts, setSuggestedPrompts] = useState(() =>
    topCondition ? STARTER_CHIPS.assessment : STARTER_CHIPS.general
  );
  const [latestDraft, setLatestDraft] = useState(null);
  const [emergencyBanner, setEmergencyBanner] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const scrollEndRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    let active = true;
    api
      .get('/ai/status')
      .then((res) => {
        if (active && res?.data) {
          setAiStatus(res.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, analyzingPhoto]);

  const sendMessageText = async (rawText, overrideAssessment = null, imageBase64 = null) => {
    const clean = String(rawText || '').trim();
    if (!clean || sending) return;

    const currentContext = overrideAssessment || activeAssessment;
    setErrorMsg('');
    const userMsg = {
      id: nextMessageId('u'),
      role: 'user',
      content: clean,
    };

    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userMsg];
    setMessages((prev) => [...prev, userMsg]);
    setInputValue('');
    setSending(true);

    try {
      const res = await api.post('/ai/chat', {
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        assessmentContext: currentContext,
        language: initialLanguage,
        imageBase64,
        imageMimeType: imageBase64 ? 'image/jpeg' : null,
      });

      const data = res.data || {};
      const assistantMsg = {
        id: nextMessageId('a'),
        role: 'assistant',
        content: data.reply || 'Please share a bit more detail about how long you have noticed this.',
        provider: data.provider || 'bytemed-clinical-rag',
        modelLabel: data.model || null,
        isEmergency: Boolean(data.isEmergency),
        predictedCategory: data.predictedCategory || null,
      };

      setMessages((prev) => [...prev, assistantMsg]);

      if (Array.isArray(data.suggestedPrompts) && data.suggestedPrompts.length > 0) {
        setSuggestedPrompts(data.suggestedPrompts);
      }
      if (data.draftInquiry?.description) {
        setLatestDraft(data.draftInquiry);
      }
      if (data.isEmergency && data.safetyNotice) {
        setEmergencyBanner(data.safetyNotice);
      }
      if (data.fallbackUsed && data.llmError) {
        setAiStatus((prev) =>
          prev
            ? {
                ...prev,
                healthy: false,
                status: 'DEGRADED',
                lastError: data.llmError,
              }
            : prev
        );
      } else if (!data.fallbackUsed) {
        setAiStatus((prev) =>
          prev
            ? {
                ...prev,
                healthy: true,
                status: 'ONLINE',
                lastError: null,
              }
            : prev
        );
      }
    } catch (err) {
      setErrorMsg(
        err?.response?.data?.error ||
          'AI Copilot could not respond right now. Please try again or consult a ByteMed doctor directly.'
      );
    } finally {
      setSending(false);
    }
  };

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || analyzingPhoto || sending) return;

    setErrorMsg('');
    setAnalyzingPhoto(true);
    const previewUrl = URL.createObjectURL(file);

    setMessages((prev) => [
      ...prev,
      {
        id: nextMessageId('u_img'),
        role: 'user',
        content: `Uploaded photo for AI screening: **${file.name}**`,
        imageUrl: previewUrl,
      },
    ]);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('patientInfo', JSON.stringify({}));

      const [imgB64, directMlResp] = await Promise.all([
        compressImageToBase64(file),
        ML_API_URL
          ? fetch(`${ML_API_URL}/v1/derm/assess`, {
              method: 'POST',
              body: formData,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      let mlData = null;
      if (directMlResp && directMlResp.ok) {
        mlData = await directMlResp.json();
      } else if (imgB64) {
        try {
          const { data: proxyMlData } = await api.post('/ai/derm-assess', {
            imageBase64: imgB64,
            mimeType: file.type || 'image/jpeg',
            filename: file.name || 'skin-photo.jpg',
            patientInfo: {},
          });
          mlData = proxyMlData;
        } catch {
          mlData = null;
        }
      }

      if (mlData) {
        setActiveAssessment(mlData);

        if (mlData.status === 'Inconclusive') {
          setMessages((prev) => [
            ...prev,
            {
              id: nextMessageId('a_img'),
              role: 'assistant',
              content:
                mlData.uncertaintyWarning ||
                'Uploaded photo clarity or model confidence is too low to screen reliably. Please retake a sharp daylight photo or ask a ByteMed doctor directly.',
              provider: 'swin-cbm-vision',
            },
          ]);
          if (aiStatus?.cloudLlmEnabled && aiStatus?.supportsVision && imgB64) {
            await sendMessageText(
              'Check this uploaded image too (skin photo or lab report) and summarize next safe steps',
              mlData,
              imgB64
            );
          }
          return;
        }

        const top = mlData.possibleConditions?.[0];
        const conceptsTxt = Array.isArray(mlData.topConcepts)
          ? mlData.topConcepts
              .slice(0, 3)
              .map((c) => `${c.name.replace(/^Descriptor_/, '')} (${Math.round((c.probability || 0) * 100)}%)`)
              .join(', ')
          : '';

        const visionSummary = top
          ? `📸 **ByteMed Swin-CBM Vision Scan Complete** (${mlData.modelName || 'Swin-CBM'}):\n\n• **Top Pattern:** ${top.name}${top.confidenceScoreText ? ` — *${top.confidenceScoreText}*` : ''}\n` +
            (conceptsTxt ? `• **Detected Visual Concepts:** ${conceptsTxt}\n` : '') +
            `• **Note:** This is visual screening guidance, not a final diagnosis.`
          : 'Photo analyzed cleanly by ByteMed Swin-CBM Vision.';

        setMessages((prev) => [
          ...prev,
          {
            id: nextMessageId('a_img'),
            role: 'assistant',
            content: visionSummary,
            provider: 'swin-cbm-vision',
            isEmergency: Boolean(mlData.isEmergencyOverride),
            predictedCategory: 'Dermatology',
          },
        ]);

        setSuggestedPrompts(STARTER_CHIPS.assessment);
        if (mlData.isEmergencyOverride) {
          setEmergencyBanner('Priority Dermatology Review Recommended: Possible high-risk lesion signal detected.');
        }

        await sendMessageText('Explain what my Skin Check result means and what I should do next', mlData, imgB64);
      } else if (aiStatus?.cloudLlmEnabled && aiStatus?.supportsVision && imgB64) {
        await sendMessageText(
          'Please examine this medical photo or report and guide me safely on next steps',
          null,
          imgB64
        );
      } else {
        setErrorMsg(
          'Dermatology ML Vision engine is offline right now. You can still describe your symptoms in chat or consult a physician directly.'
        );
      }
    } catch {
      setErrorMsg(
        'Dermatology ML Vision engine is offline right now. You can still describe your symptoms in chat or consult a physician directly.'
      );
    } finally {
      setAnalyzingPhoto(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendMessageText(inputValue);
  };

  const handleTransferToDoctor = () => {
    if (!latestDraft || typeof onUseDraft !== 'function') return;
    onUseDraft(latestDraft);
    onClose();
  };

  return (
    <Modal
      variant="light"
      isOpen={true}
      onClose={onClose}
      maxWidth="max-w-2xl"
      title="ByteMed AI Clinical Copilot"
      subtitle="Multi-turn symptom & skin photo triage (English / Hindi / Hinglish)"
    >
      <div className="flex flex-col space-y-3 text-slate-800">
        {/* Active AI Engine Status Pill */}
        {aiStatus && (
          <div className="px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-[11px] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-600">
                Copilot Engine:{' '}
                <span
                  className={
                    aiStatus.cloudLlmEnabled && aiStatus.healthy !== false
                      ? 'text-emerald-700 font-bold'
                      : aiStatus.cloudLlmEnabled
                      ? 'text-rose-700 font-bold'
                      : 'text-slate-800 font-bold'
                  }
                >
                  {aiStatus.model}
                </span>
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-bold ${
                  aiStatus.cloudLlmEnabled && aiStatus.healthy !== false
                    ? 'bg-emerald-100 text-emerald-800'
                    : aiStatus.cloudLlmEnabled
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {aiStatus.cloudLlmEnabled && aiStatus.healthy !== false
                  ? 'Cloud LLM Active'
                  : aiStatus.cloudLlmEnabled
                  ? 'Cloud LLM Degraded (RAG Fallback)'
                  : 'Offline Clinical RAG'}
              </span>
            </div>
            {aiStatus.cloudLlmEnabled && aiStatus.healthy === false && aiStatus.lastError?.message && (
              <div className="text-[10px] text-rose-700 font-medium truncate" title={aiStatus.lastError.message}>
                Provider diagnostic: {aiStatus.lastError.status ? `HTTP ${aiStatus.lastError.status} — ` : ''}{aiStatus.lastError.message}
              </div>
            )}
          </div>
        )}

        {/* Attached Skin Context Pill */}
        {topCondition && (
          <div className="px-3.5 py-2.5 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[#5B2BE0] shrink-0" />
              <span className="font-semibold text-[#4C1D95] truncate">
                Skin Scan Context: {topCondition.name}
                {topCondition.confidenceScoreText ? ` (${topCondition.confidenceScoreText})` : ''}
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-white text-[#5B2BE0] border border-purple-200 font-bold shrink-0">
              Grounded
            </span>
          </div>
        )}

        {/* Emergency Safety Banner */}
        {emergencyBanner && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-semibold flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{emergencyBanner}</span>
          </div>
        )}

        {/* Chat Thread */}
        <div className="h-[340px] overflow-y-auto pr-1 space-y-3 bg-[#F8F9FE] border border-slate-200/80 rounded-2xl p-3.5">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
              >
                {!isUser && (
                  <div className="w-7 h-7 rounded-full bg-[#5B2BE0] text-white flex items-center justify-center shrink-0 mt-0.5 shadow-xs">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] space-y-1.5 shadow-xs ${
                    isUser
                      ? 'bg-[#5B2BE0] text-white rounded-br-sm'
                      : msg.isEmergency
                      ? 'bg-rose-50 border border-rose-200 text-rose-950 rounded-bl-sm'
                      : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm'
                  }`}
                >
                  {msg.imageUrl && (
                    <img
                      src={msg.imageUrl}
                      alt="Uploaded skin scan"
                      className="max-h-36 w-auto rounded-xl border border-white/25 object-cover"
                    />
                  )}
                  {renderFormattedLines(msg.content)}

                  {!isUser && msg.predictedCategory && (
                    <div className="pt-1.5 mt-1.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#5B2BE0]">
                        <Stethoscope className="w-3 h-3" />
                        Specialty: {msg.predictedCategory}
                      </span>
                      <span>
                        {msg.provider === 'swin-cbm-vision'
                          ? 'PyTorch Swin-CBM'
                          : msg.provider === 'gemini' || msg.provider === 'openai' || msg.provider === 'groq'
                          ? msg.modelLabel || 'Cloud LLM + Safety'
                          : 'Clinical RAG + Safety'}
                      </span>
                    </div>
                  )}
                </div>

                {isUser && (
                  <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })}

          {(sending || analyzingPhoto) && (
            <div className="flex items-center gap-2.5 text-xs text-slate-500">
              <div className="w-7 h-7 rounded-full bg-[#5B2BE0]/15 text-[#5B2BE0] flex items-center justify-center">
                <Bot className="w-4 h-4 animate-pulse" />
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl px-3.5 py-2 font-medium">
                {analyzingPhoto ? 'Running Swin-CBM Vision analysis on photo...' : 'Analyzing clinical context...'}
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Clickable Follow-up Chips */}
        {suggestedPrompts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestedPrompts.slice(0, 3).map((chip, idx) => (
              <button
                key={idx}
                type="button"
                disabled={sending || analyzingPhoto}
                onClick={() => sendMessageText(chip)}
                className="text-left text-[11px] sm:text-xs font-medium px-2.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#4C1D95] border border-purple-200/80 transition cursor-pointer disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
            {errorMsg}
          </div>
        )}

        {/* Composer with Photo Upload + Send */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handlePhotoUpload}
          />
          <button
            type="button"
            disabled={sending || analyzingPhoto}
            onClick={() => fileInputRef.current?.click()}
            title="Upload skin photo or report for AI screening"
            className="min-h-[44px] px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#5B2BE0] border border-purple-200 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">Photo</span>
          </button>
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="Ask or upload skin photo (e.g. Kya yeh rash 5 din mein theek hoga?)..."
            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />
          <button
            type="submit"
            disabled={sending || analyzingPhoto || !inputValue.trim()}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>

        {/* Hand-off CTA to Verified ByteMed Doctor */}
        <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            AI triage assistant for guidance only — not a substitute for a licensed doctor.
          </span>

          {latestDraft && typeof onUseDraft === 'function' && (
            <button
              type="button"
              onClick={handleTransferToDoctor}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Ask ByteMed Doctor with This Summary</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};

const ByteMedCopilotModal = ({ isOpen, ...props }) => {
  if (!isOpen) return null;
  const contextKey =
    props.assessmentContext?.id ||
    props.assessmentContext?.possibleConditions?.[0]?.name ||
    'general';
  return <ByteMedCopilotDialog key={contextKey} {...props} />;
};

export default ByteMedCopilotModal;
