const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

/**
 * Detects the patient's language and translates non-English / Hinglish
 * symptom descriptions into clear clinical English using the Gemini API.
 * Falls back gracefully to the original text if GEMINI_API_KEY is not set
 * or if the API request fails.
 */
async function translateClinicalQuery(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { translatedText: cleanText, originalLanguage: 'English', wasTranslated: false };
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { translatedText: cleanText, originalLanguage: 'English', wasTranslated: false };
  }

  const prompt = `You are a medical translation assistant.
Analyze the following patient symptom description:
"""
${cleanText}
"""

1. Detect the primary language (e.g., "English", "Hindi", "Hinglish", "Marathi", "Tamil", "Telugu", "Bengali", "Gujarati", etc.).
2. If it is already clear English, set "wasTranslated" to false and "translatedText" to the exact original text.
3. If it is in any non-English language or Hinglish (Romanized Hindi/regional language), translate it accurately into clear, natural clinical English, preserving all symptoms, duration, severity, and context. Set "wasTranslated" to true.

Respond ONLY with valid JSON in this exact format (no markdown fences):
{"originalLanguage":"<language>","wasTranslated":true|false,"translatedText":"<text>"}`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      GEMINI_MODEL
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 1024,
          thinkingConfig: { thinkingBudget: 0 },
          responseMimeType: 'application/json'
        }
      })
    });

    if (!res.ok) {
      return { translatedText: cleanText, originalLanguage: 'English', wasTranslated: false };
    }

    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) {
      return { translatedText: cleanText, originalLanguage: 'English', wasTranslated: false };
    }

    const parsed = JSON.parse(raw.trim());
    const translatedText =
      typeof parsed?.translatedText === 'string' && parsed.translatedText.trim()
        ? parsed.translatedText.trim()
        : cleanText;
    const originalLanguage =
      typeof parsed?.originalLanguage === 'string' && parsed.originalLanguage.trim()
        ? parsed.originalLanguage.trim()
        : 'English';
    const wasTranslated = Boolean(parsed?.wasTranslated) && translatedText !== cleanText;

    return { translatedText, originalLanguage, wasTranslated };
  } catch {
    return { translatedText: cleanText, originalLanguage: 'English', wasTranslated: false };
  }
}

/**
 * Translates a doctor's English clinical response into the patient's
 * original language using the Gemini API.
 */
async function translateToLanguage(text, targetLanguage) {
  const cleanText = String(text || '').trim();
  const lang = String(targetLanguage || '').trim();
  if (!cleanText || !lang || lang.toLowerCase() === 'english') {
    return cleanText;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return cleanText;
  }

  const prompt = `You are a medical translation assistant.
Translate the following doctor's clinical guidance from English into natural, clear, patient-friendly ${lang}.
Preserve any section headings or bullet formatting if present, and keep all medical instructions accurate.

Doctor's response:
"""
${cleanText}
"""

Respond ONLY with the translated text (no markdown fences or extra commentary).`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      GEMINI_MODEL
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1024,
          thinkingConfig: { thinkingBudget: 0 }
        }
      })
    });

    if (!res.ok) return cleanText;
    const data = await res.json();
    const translated = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof translated === 'string' && translated.trim() ? translated.trim() : cleanText;
  } catch {
    return cleanText;
  }
}

module.exports = {
  translateClinicalQuery,
  translateToLanguage
};
