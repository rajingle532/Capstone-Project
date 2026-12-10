/**
 * ByteMed Unified Cloud LLM & Speech-to-Text Client
 * Supports Google Gemini (AI Studio), OpenAI, and Groq with live health telemetry,
 * honest error tracking, thinking-budget tuning for Gemini 2.5/3 models, and audio STT.
 */

const PROBE_TTL_MS = 60 * 1000;

const telemetry = {
  totalCalls: 0,
  totalFailures: 0,
  consecutiveFailures: 0,
  lastSuccessAt: null,
  lastSuccessProvider: null,
  lastSuccessModel: null,
  lastError: null,
  lastProbeAt: 0,
  lastProbeOk: null,
};

function getConfiguredProviders() {
  const providers = [];
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    providers.push({
      name: 'gemini',
      model: (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim(),
      supportsVision: true,
      supportsAudioStt: true,
    });
  }
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim()) {
    providers.push({
      name: 'openai',
      model: (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
      supportsVision: true,
      supportsAudioStt: true,
    });
  }
  if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) {
    providers.push({
      name: 'groq',
      model: (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
      supportsVision: false,
      supportsAudioStt: true,
    });
  }
  return providers;
}

function recordSuccess(provider, model) {
  telemetry.totalCalls += 1;
  telemetry.consecutiveFailures = 0;
  telemetry.lastSuccessAt = new Date().toISOString();
  telemetry.lastSuccessProvider = provider;
  telemetry.lastSuccessModel = model;
  telemetry.lastProbeAt = Date.now();
  telemetry.lastProbeOk = true;
}

function recordFailure(provider, model, statusCode, message) {
  telemetry.totalCalls += 1;
  telemetry.totalFailures += 1;
  telemetry.consecutiveFailures += 1;
  telemetry.lastError = {
    provider,
    model,
    status: statusCode || null,
    message: String(message || 'Unknown LLM provider error').slice(0, 300),
    at: new Date().toISOString(),
  };
  telemetry.lastProbeAt = Date.now();
  telemetry.lastProbeOk = false;
}

function buildGeminiGenerationConfig({
  temperature = 0.35,
  maxOutputTokens = 1024,
  responseMimeType = null,
  disableThinking = true,
}) {
  const cfg = {
    temperature,
    maxOutputTokens,
  };
  if (responseMimeType) {
    cfg.responseMimeType = responseMimeType;
  }
  // Gemini 2.5/3 models allocate thinking tokens inside maxOutputTokens unless capped.
  if (disableThinking) {
    cfg.thinkingConfig = { thinkingBudget: 0 };
  }
  return cfg;
}

async function parseErrorBody(resp) {
  try {
    const raw = await resp.text();
    try {
      const parsed = JSON.parse(raw);
      return parsed?.error?.message || parsed?.message || raw.slice(0, 260);
    } catch {
      return raw.slice(0, 260) || `HTTP ${resp.status}`;
    }
  } catch {
    return `HTTP ${resp.status}`;
  }
}

async function callGeminiGenerate({
  systemPrompt = '',
  contents,
  temperature = 0.35,
  maxOutputTokens = 1024,
  responseMimeType = null,
  timeoutMs = 20000,
}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const primaryModel = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
  const candidateModels = [...new Set([primaryModel, 'gemini-2.5-flash', 'gemini-2.0-flash'])];

  const makePayload = (disableThinking) => {
    const body = {
      contents,
      generationConfig: buildGeminiGenerationConfig({
        temperature,
        maxOutputTokens,
        responseMimeType,
        disableThinking,
      }),
    };
    if (systemPrompt) {
      body.systemInstruction = { parts: [{ text: systemPrompt }] };
    }
    return body;
  };

  let lastErr = null;
  let quotaErr = null;
  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    const hasMoreCandidates = i < candidateModels.length - 1;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makePayload(true)),
      signal: AbortSignal.timeout(timeoutMs),
    });

    // Retry without thinkingConfig if a model rejects it (HTTP 400)
    if (resp.status === 400) {
      await resp.text().catch(() => '');
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makePayload(false)),
        signal: AbortSignal.timeout(timeoutMs),
      });
    }

    if (!resp.ok) {
      const msg = await parseErrorBody(resp);
      const err = new Error(msg);
      err.status = resp.status;
      if (resp.status === 429 && !quotaErr) quotaErr = err;
      lastErr = err;
      if (hasMoreCandidates && [400, 404, 429, 503].includes(resp.status)) {
        continue;
      }
      throw quotaErr || err;
    }

    const data = await resp.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!text) {
      const finishReason = data?.candidates?.[0]?.finishReason || 'EMPTY_RESPONSE';
      const err = new Error(`Gemini returned empty output (${finishReason})`);
      err.status = 502;
      throw quotaErr || err;
    }

    recordSuccess('gemini', model);
    return { text, provider: 'gemini', model };
  }

  throw quotaErr || lastErr || new Error('All configured Gemini models failed');
}

async function callOpenAICompatible({
  providerName,
  endpoint,
  apiKey,
  model,
  messages,
  temperature = 0.35,
  maxTokens = 900,
  jsonMode = false,
  timeoutMs = 20000,
}) {
  const payload = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
  };
  if (jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!resp.ok) {
    const msg = await parseErrorBody(resp);
    const err = new Error(msg);
    err.status = resp.status;
    throw err;
  }

  const data = await resp.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) {
    const err = new Error(`${providerName} returned empty output`);
    err.status = 502;
    throw err;
  }

  recordSuccess(providerName, model);
  return { text, provider: providerName, model };
}

/**
 * Multi-provider chat/vision generation with explicit error capture.
 */
async function generateChatCompletion({
  systemPrompt = '',
  messages = [],
  imageBase64 = null,
  imageMimeType = 'image/jpeg',
  temperature = 0.35,
  maxTokens = 1024,
  timeoutMs = 20000,
}) {
  const errors = [];

  if (process.env.GEMINI_API_KEY?.trim()) {
    const model = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
    try {
      const recent = messages.slice(-10);
      const contents = recent.map((m, idx) => {
        const parts = [{ text: String(m.content || '') }];
        const isLastUser = idx === recent.length - 1 && m.role !== 'assistant';
        if (isLastUser && imageBase64) {
          parts.push({
            inlineData: {
              mimeType: imageMimeType || 'image/jpeg',
              data: imageBase64,
            },
          });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      });
      return await callGeminiGenerate({
        systemPrompt,
        contents,
        temperature,
        maxOutputTokens: maxTokens,
        timeoutMs,
      });
    } catch (err) {
      recordFailure('gemini', model, err.status, err.message);
      errors.push({ provider: 'gemini', model, status: err.status || null, message: err.message });
    }
  }

  if (process.env.OPENAI_API_KEY?.trim()) {
    const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
    try {
      const recent = messages.slice(-10);
      const openaiMessages = [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...recent.map((m, idx) => {
          const isLastUser = idx === recent.length - 1 && m.role !== 'assistant';
          if (isLastUser && imageBase64) {
            return {
              role: 'user',
              content: [
                { type: 'text', text: String(m.content || '') },
                {
                  type: 'image_url',
                  image_url: { url: `data:${imageMimeType || 'image/jpeg'};base64,${imageBase64}` },
                },
              ],
            };
          }
          return {
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: String(m.content || ''),
          };
        }),
      ];
      return await callOpenAICompatible({
        providerName: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: process.env.OPENAI_API_KEY.trim(),
        model,
        messages: openaiMessages,
        temperature,
        maxTokens,
        timeoutMs,
      });
    } catch (err) {
      recordFailure('openai', model, err.status, err.message);
      errors.push({ provider: 'openai', model, status: err.status || null, message: err.message });
    }
  }

  if (process.env.GROQ_API_KEY?.trim()) {
    const model = (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    try {
      const groqMessages = [
        ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
        ...messages.slice(-10).map((m) => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
        })),
      ];
      return await callOpenAICompatible({
        providerName: 'groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY.trim(),
        model,
        messages: groqMessages,
        temperature,
        maxTokens,
        timeoutMs,
      });
    } catch (err) {
      recordFailure('groq', model, err.status, err.message);
      errors.push({ provider: 'groq', model, status: err.status || null, message: err.message });
    }
  }

  if (errors.length > 0) {
    const last = errors[errors.length - 1];
    const combinedErr = new Error(last.message);
    combinedErr.providerErrors = errors;
    combinedErr.status = last.status;
    throw combinedErr;
  }

  return null;
}

function parseJsonSafe(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Model response did not contain valid JSON');
  }
}

/**
 * Generates and parses structured JSON output from the active Cloud LLM.
 * Optionally accepts a base64 image for multimodal vision prompts (Gemini / OpenAI).
 */
async function generateStructuredJson({
  systemPrompt = '',
  userPrompt,
  imageBase64 = null,
  imageMimeType = 'image/jpeg',
  temperature = 0.15,
  maxTokens = 700,
  timeoutMs = 15000,
}) {
  const errors = [];
  const cleanB64 = imageBase64
    ? String(imageBase64).replace(/^data:[^;]+;base64,/, '').trim()
    : null;
  const cleanMime = String(imageMimeType || 'image/jpeg').split(';')[0].trim();

  if (process.env.GEMINI_API_KEY?.trim()) {
    const model = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
    try {
      const parts = [{ text: userPrompt }];
      if (cleanB64) {
        parts.push({ inlineData: { mimeType: cleanMime, data: cleanB64 } });
      }
      const res = await callGeminiGenerate({
        systemPrompt,
        contents: [{ role: 'user', parts }],
        temperature,
        maxOutputTokens: maxTokens,
        responseMimeType: 'application/json',
        timeoutMs,
      });
      return {
        data: parseJsonSafe(res.text),
        provider: res.provider,
        model: res.model,
      };
    } catch (err) {
      recordFailure('gemini', model, err.status, err.message);
      errors.push({ provider: 'gemini', model, status: err.status || null, message: err.message });
    }
  }

  if (process.env.OPENAI_API_KEY?.trim()) {
    const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
    try {
      const userContent = cleanB64
        ? [
            { type: 'text', text: userPrompt },
            { type: 'image_url', image_url: { url: `data:${cleanMime};base64,${cleanB64}` } },
          ]
        : userPrompt;
      const res = await callOpenAICompatible({
        providerName: 'openai',
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: process.env.OPENAI_API_KEY.trim(),
        model,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userContent },
        ],
        temperature,
        maxTokens,
        jsonMode: true,
        timeoutMs,
      });
      return {
        data: parseJsonSafe(res.text),
        provider: res.provider,
        model: res.model,
      };
    } catch (err) {
      recordFailure('openai', model, err.status, err.message);
      errors.push({ provider: 'openai', model, status: err.status || null, message: err.message });
    }
  }

  if (!cleanB64 && process.env.GROQ_API_KEY?.trim()) {
    const model = (process.env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim();
    try {
      const res = await callOpenAICompatible({
        providerName: 'groq',
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: process.env.GROQ_API_KEY.trim(),
        model,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userPrompt },
        ],
        temperature,
        maxTokens,
        jsonMode: true,
        timeoutMs,
      });
      return {
        data: parseJsonSafe(res.text),
        provider: res.provider,
        model: res.model,
      };
    } catch (err) {
      recordFailure('groq', model, err.status, err.message);
      errors.push({ provider: 'groq', model, status: err.status || null, message: err.message });
    }
  }

  if (errors.length > 0) {
    const last = errors[errors.length - 1];
    const combinedErr = new Error(last.message);
    combinedErr.providerErrors = errors;
    combinedErr.status = last.status;
    throw combinedErr;
  }

  return null;
}

/**
 * Transcribes patient voice audio via Gemini Multimodal Audio or Whisper (OpenAI / Groq).
 */
async function transcribeAudioWithLLM({
  audioBase64,
  mimeType = 'audio/webm',
  languageHint = 'auto',
  timeoutMs = 25000,
}) {
  const cleanB64 = String(audioBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanB64) {
    throw new Error('Empty audio payload.');
  }

  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim();
  const errors = [];

  if (process.env.GEMINI_API_KEY?.trim()) {
    const model = (process.env.GEMINI_MODEL || 'gemini-3-flash-preview').trim();
    try {
      const prompt = [
        'Transcribe the patient audio verbatim into clean, natural clinical text.',
        'The speaker may use English, Hindi (Devanagari or Hinglish), or mixed clinical terms.',
        languageHint && languageHint !== 'auto'
          ? `Preferred script/language hint: ${languageHint}.`
          : 'Preserve the speaker language clearly.',
        'Return strict JSON with keys: "transcript" (string), "detectedLanguage" (string, e.g. "en", "hi", "hinglish"), and "confidence" (number 0..1).',
        'If the audio contains only silence or unintelligible background noise, return "transcript": "" and "confidence": 0.',
      ].join(' ');

      const res = await callGeminiGenerate({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: cleanB64,
                },
              },
            ],
          },
        ],
        temperature: 0.1,
        maxOutputTokens: 600,
        responseMimeType: 'application/json',
        timeoutMs,
      });

      const parsed = parseJsonSafe(res.text);
      return {
        transcript: String(parsed?.transcript || '').trim(),
        detectedLanguage: String(parsed?.detectedLanguage || languageHint || 'en'),
        confidence:
          typeof parsed?.confidence === 'number'
            ? Math.max(0, Math.min(1, Number(parsed.confidence.toFixed(2))))
            : 0.92,
        provider: 'gemini-stt',
        model: res.model,
      };
    } catch (err) {
      recordFailure('gemini-stt', model, err.status, err.message);
      errors.push({ provider: 'gemini-stt', model, status: err.status || null, message: err.message });
    }
  }

  // OpenAI or Groq Whisper multipart transcription fallback
  const whisperTargets = [];
  if (process.env.OPENAI_API_KEY?.trim()) {
    whisperTargets.push({
      provider: 'openai-whisper',
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: process.env.OPENAI_API_KEY.trim(),
      model: 'whisper-1',
    });
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    whisperTargets.push({
      provider: 'groq-whisper',
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: process.env.GROQ_API_KEY.trim(),
      model: 'whisper-large-v3-turbo',
    });
  }

  for (const target of whisperTargets) {
    try {
      const audioBuf = Buffer.from(cleanB64, 'base64');
      const ext = cleanMime.includes('wav')
        ? 'wav'
        : cleanMime.includes('mpeg') || cleanMime.includes('mp3')
        ? 'mp3'
        : cleanMime.includes('ogg')
        ? 'ogg'
        : 'webm';

      const form = new FormData();
      form.append('file', new Blob([audioBuf], { type: cleanMime }), `patient_voice.${ext}`);
      form.append('model', target.model);
      if (languageHint && ['en', 'hi'].includes(languageHint)) {
        form.append('language', languageHint);
      }
      form.append('response_format', 'verbose_json');

      const resp = await fetch(target.endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${target.apiKey}` },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!resp.ok) {
        const msg = await parseErrorBody(resp);
        const err = new Error(msg);
        err.status = resp.status;
        throw err;
      }

      const data = await resp.json();
      recordSuccess(target.provider, target.model);
      return {
        transcript: String(data?.text || '').trim(),
        detectedLanguage: String(data?.language || languageHint || 'en'),
        confidence: 0.94,
        provider: target.provider,
        model: target.model,
      };
    } catch (err) {
      recordFailure(target.provider, target.model, err.status, err.message);
      errors.push({
        provider: target.provider,
        model: target.model,
        status: err.status || null,
        message: err.message,
      });
    }
  }

  if (errors.length > 0) {
    const last = errors[errors.length - 1];
    const combinedErr = new Error(last.message);
    combinedErr.providerErrors = errors;
    combinedErr.status = last.status;
    throw combinedErr;
  }

  return null;
}

/**
 * Computes honest live health status for /api/ai/status & Ops Telemetry.
 * Optionally performs a lightweight 1-token probe (cached for 60s) when requested or never tested.
 */
async function getLlmStatus({ probe = false } = {}) {
  const configured = getConfiguredProviders();
  const primary = configured[0] || null;

  if (!primary) {
    return {
      cloudLlmEnabled: false,
      healthy: false,
      status: 'OFFLINE_RAG_ONLY',
      activeProvider: 'bytemed-clinical-rag',
      model: 'ByteMed Clinical RAG + Safety v1',
      supportsVision: false,
      supportsAudioStt: false,
      configuredProviders: [],
      lastError: null,
      lastSuccessAt: telemetry.lastSuccessAt,
      metrics: {
        totalCalls: telemetry.totalCalls,
        totalFailures: telemetry.totalFailures,
        consecutiveFailures: telemetry.consecutiveFailures,
      },
    };
  }

  const probeStale = Date.now() - telemetry.lastProbeAt > PROBE_TTL_MS;
  if (probe || (telemetry.lastProbeOk === null && probeStale)) {
    try {
      await generateChatCompletion({
        messages: [{ role: 'user', content: 'Reply OK' }],
        temperature: 0,
        maxTokens: 16,
        timeoutMs: 8000,
      });
    } catch {
      // Failure already captured in telemetry.lastError
    }
  }

  const healthy =
    telemetry.consecutiveFailures === 0 && telemetry.lastProbeOk !== false;

  return {
    cloudLlmEnabled: true,
    healthy,
    status: healthy ? 'ONLINE' : 'DEGRADED',
    activeProvider: telemetry.lastSuccessProvider || primary.name,
    model: telemetry.lastSuccessModel || primary.model,
    supportsVision: primary.supportsVision,
    supportsAudioStt: configured.some((p) => p.supportsAudioStt),
    configuredProviders: configured.map((p) => p.name),
    lastError: healthy ? null : telemetry.lastError,
    lastSuccessAt: telemetry.lastSuccessAt,
    metrics: {
      totalCalls: telemetry.totalCalls,
      totalFailures: telemetry.totalFailures,
      consecutiveFailures: telemetry.consecutiveFailures,
    },
  };
}

module.exports = {
  getConfiguredProviders,
  generateChatCompletion,
  generateStructuredJson,
  transcribeAudioWithLLM,
  getLlmStatus,
};
