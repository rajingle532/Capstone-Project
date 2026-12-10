
import {
  AssessmentResult,
  PatientInformation,
} from '../types/assessment';
import {
  DEMO_ABNORMALITIES_STANDARD,
  DEMO_CONDITIONS_STANDARD,
  INITIAL_ASSESSMENT_HISTORY,
} from '../data/mockSkinData';
import api from '../../api';

const HISTORY_STORAGE_KEY = 'bytemed_skin_assessments_v1';
const EXPLICIT_ML_URL = import.meta.env.VITE_ML_API_URL || '';
const IS_LOCAL_HOST =
  typeof window === 'undefined' ||
  ['localhost', '127.0.0.1'].includes(window.location.hostname);
const ML_API_URL = EXPLICIT_ML_URL || (IS_LOCAL_HOST ? 'http://localhost:8000' : '');

function getAuthToken(): string | null {
  try {
    return sessionStorage.getItem('token') || localStorage.getItem('token');
  } catch {
    return null;
  }
}

function buildRealMlAssessment(
  mlData: any,
  imageFile: File,
  imageDataUrl: string,
  patientInfo: PatientInformation
): AssessmentResult {
  const realResult: AssessmentResult = {
    id: `BM-DERM-${Math.floor(1000 + Math.random() * 9000)}`,
    createdAt: new Date().toISOString(),
    imageUrl: imageDataUrl,
    saliencyMapUrl: mlData.saliencyMapUrl || undefined,
    imageName: imageFile.name,
    patientInfo,
    status: mlData.status || 'Completed',
    isDemoData: false,
    analysisSource: 'REAL_ML',
    modelName: mlData.modelName || 'Swin-CBM',
    topConcepts: mlData.topConcepts || [],
    isEmergencyOverride: Boolean(mlData.isEmergencyOverride),
    emergencyReasons: Array.isArray(mlData.emergencyReasons) ? mlData.emergencyReasons : [],
    imageQuality: mlData.imageQuality || 'Good',
    reliabilityStatus: mlData.reliabilityStatus || 'Real AI Vision Assessment (Swin-CBM)',
    uncertaintyWarning: mlData.uncertaintyWarning || undefined,
    possibleConditions: Array.isArray(mlData.possibleConditions) ? mlData.possibleConditions : [],
    abnormalities: Array.isArray(mlData.abnormalities) ? mlData.abnormalities : [],
    recommendedNextSteps: Array.isArray(mlData.recommendedNextSteps) ? mlData.recommendedNextSteps : [],
    disclaimer: mlData.disclaimer,
  };

  saveAssessmentToHistory(realResult);
  persistAssessmentRemote(realResult);
  return realResult;
}

function persistAssessmentRemote(assessment: AssessmentResult): void {
  if (!getAuthToken()) return;
  api
    .post('/skin-assessments', assessment)
    .then(({ data }) => {
      if (data && (data.imageUrl || data.saliencyMapUrl)) {
        saveAssessmentToHistory({
          ...assessment,
          imageUrl: data.imageUrl || assessment.imageUrl,
          saliencyMapUrl: data.saliencyMapUrl || assessment.saliencyMapUrl,
        });
      }
    })
    .catch(() => {});
}

/**
 * Queries FastAPI PyTorch Swin-CBM microservice health directly, with Node backend proxy fallback.
 */
export async function checkMlServiceHealth(): Promise<{ online: boolean; modelCheckpoint?: string; device?: string }> {
  if (ML_API_URL) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const res = await fetch(`${ML_API_URL}/health`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data?.status === 'ONLINE') {
          return {
            online: true,
            modelCheckpoint: data?.modelCheckpoint,
            device: data?.device,
          };
        }
      }
    } catch {
      // Fall through to Node backend ML health proxy
    }
  }
  try {
    const { data } = await api.get('/ai/ml-health', { timeout: 2500 });
    return {
      online: Boolean(data?.online || data?.status === 'ONLINE'),
      modelCheckpoint: data?.modelCheckpoint,
      device: data?.device,
    };
  } catch {
    return { online: false };
  }
}

/**
 * Modular Dermatology Inference Provider Interface
 * Uses real FastAPI PyTorch Swin-CBM API at ML_API_URL with clean fallback to Demo Mode when offline.
 */
export interface DermInferenceInput {
  imageFile: File;
  imageDataUrl: string;
  patientInfo: PatientInformation;
  demoMode?: 'standard' | 'inconclusive';
  signal?: AbortSignal;
  onStageChange?: (stageIndex: number) => void;
}

const delayWithAbort = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Assessment canceled by user', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Assessment canceled by user', 'AbortError'));
      },
      { once: true }
    );
  });

/**
 * Runs clearly-labelled DEMO AI analysis with 4 realistic UI stages.
 * Never pretends to be a validated clinical diagnostic model.
 */
export async function runDemoSkinAssessment({
  imageFile,
  imageDataUrl,
  patientInfo,
  demoMode = 'standard',
  signal,
  onStageChange,
}: DermInferenceInput): Promise<AssessmentResult> {
  onStageChange?.(0);
  await delayWithAbort(350, signal);

  onStageChange?.(1);
  // Attempt real PyTorch Swin-CBM inference (direct FastAPI first, then Node backend proxy) unless Demo inconclusive forced
  if (demoMode !== 'inconclusive') {
    let mlData: any = null;
    if (ML_API_URL) {
      try {
        const formData = new FormData();
        formData.append('file', imageFile);
        formData.append('patientInfo', JSON.stringify(patientInfo));

        onStageChange?.(2);
        const res = await fetch(`${ML_API_URL}/v1/derm/assess`, {
          method: 'POST',
          body: formData,
          signal,
        });

        if (res.ok) {
          mlData = await res.json();
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
      }
    }

    if (!mlData && getAuthToken()) {
      try {
        onStageChange?.(2);
        const { data } = await api.post(
          '/ai/derm-assess',
          {
            imageBase64: imageDataUrl,
            mimeType: imageFile.type || 'image/jpeg',
            filename: imageFile.name,
            patientInfo,
          },
          { signal }
        );
        if (data && data.status) {
          mlData = data;
        }
      } catch (err: any) {
        if (err?.name === 'CanceledError' || err?.name === 'AbortError') {
          throw new DOMException('Assessment canceled by user', 'AbortError');
        }
      }
    }

    if (mlData) {
      onStageChange?.(3);
      await delayWithAbort(250, signal);
      return buildRealMlAssessment(mlData, imageFile, imageDataUrl, patientInfo);
    }
  }

  onStageChange?.(1);
  await delayWithAbort(450, signal);

  onStageChange?.(2);
  await delayWithAbort(500, signal);

  onStageChange?.(3);
  await delayWithAbort(400, signal);

  const hasEmergency = patientInfo.emergencyFlags && patientInfo.emergencyFlags.length > 0;
  const isInconclusive = demoMode === 'inconclusive';

  const id = `BM-DERM-${Math.floor(1000 + Math.random() * 9000)}`;

  const customizedAbnormalities = DEMO_ABNORMALITIES_STANDARD.map((abn) => {
    if (isInconclusive) {
      return { ...abn, status: 'Not Observed' as const };
    }
    if (abn.name === 'Redness' && patientInfo.hasRedness === 'yes') {
      return { ...abn, status: 'Detected' as const };
    }
    if (abn.name === 'Swelling' && patientInfo.hasSwelling === 'yes') {
      return { ...abn, status: 'Detected' as const };
    }
    if (abn.name === 'Blisters' && patientInfo.hasBurning === 'yes') {
      return { ...abn, status: 'Possible' as const };
    }
    return abn;
  });

  const result: AssessmentResult = {
    id,
    createdAt: new Date().toISOString(),
    imageUrl: imageDataUrl,
    imageName: imageFile.name,
    patientInfo,
    status: isInconclusive ? 'Inconclusive' : 'Completed',
    isDemoData: true,
    analysisSource: 'DEMO_FALLBACK',
    isEmergencyOverride: hasEmergency,
    emergencyReasons: hasEmergency ? patientInfo.emergencyFlags : [],
    imageQuality: isInconclusive ? 'Unclear' : 'Good',
    reliabilityStatus: isInconclusive
      ? 'Unable to assess reliably'
      : 'Preliminary Demo Pattern Match',
    uncertaintyWarning: isInconclusive
      ? 'DEMO INCONCLUSIVE STATE: The uploaded photograph lacked sharp focus or balanced lighting to evaluate dermatological features reliably. Please retake the photo in natural daylight or send directly to a ByteMed physician.'
      : undefined,
    possibleConditions: isInconclusive ? [] : DEMO_CONDITIONS_STANDARD,
    abnormalities: customizedAbnormalities,
    recommendedNextSteps: hasEmergency
      ? [
          'Seek immediate emergency medical care or visit the nearest hospital emergency department.',
          'Call 112 / 108 / 911 if you have trouble breathing, throat/tongue swelling, or uncontrolled bleeding.',
          'Do not rely on an AI image screening tool for urgent or life-threatening symptoms.',
        ]
      : isInconclusive
      ? [
          'Retake the photo in bright natural daylight without filters or heavy zoom.',
          'Hold your phone 15-20 cm away and tap to focus on the affected skin region.',
          'Send the query to a verified ByteMed dermatologist for clinical review.',
        ]
      : [
          'Monitor changes in size, colour, scaling, or discomfort over the next 3–5 days.',
          'Avoid self-prescribing steroid creams or unverified OTC mixtures.',
          'Send this assessment to a verified ByteMed physician or consult a dermatologist in person.',
          'Seek urgent medical attention if you notice spreading redness, fever, pus, or severe pain.',
        ],
    disclaimer:
      'DEMO DATA NOTICE: This prototype demonstrates ByteMed’s AI Skin Assessment workflow using sample placeholder outputs. A real PyTorch/FastAPI Indian dermatology model will replace this mock service once training is completed. This is NOT a confirmed medical diagnosis.',
  };

  saveAssessmentToHistory(result);
  persistAssessmentRemote(result);
  return result;
}

/**
 * Integrates directly with ByteMed Backend (POST /api/queries)
 * Routes the skin photo + AI preliminary findings to Verified ByteMed Doctors.
 */
export async function forwardAssessmentToByteMedDoctors(params: {
  assessment: AssessmentResult;
  patientId?: string;
  isAnonymous: boolean;
}) {
  const { assessment, patientId, isAnonymous } = params;
  const info = assessment.patientInfo;

  const symptomSummary = [
    info.location ? `Location: ${info.location}` : null,
    info.duration ? `Duration: ${info.duration}` : null,
    info.ageGroup ? `Age Group: ${info.ageGroup}` : null,
    info.hasItching === 'yes' ? 'Itching: Yes' : null,
    info.hasPain === 'yes' ? 'Pain: Yes' : null,
    info.hasSwelling === 'yes' ? 'Swelling: Yes' : null,
    info.hasRedness === 'yes' ? 'Redness: Yes' : null,
    info.isSpreading === 'yes' ? 'Spreading: Yes' : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const detectedSigns = assessment.abnormalities
    .filter((a) => a.status !== 'Not Observed')
    .map((a) => `${a.name} (${a.status})`)
    .join(', ');

  const modeTag = assessment.isDemoData ? 'DEMO' : assessment.modelName || 'Real Swin-CBM AI';
  const aiObservation = `ByteMed AI Skin Pre-Screen (${assessment.id} — ${modeTag}): ${assessment.reliabilityStatus}. Visible signs: ${
    detectedSigns || 'Requires direct physician inspection'
  }.`;

  const description = [
    `[Skin Assessment Forwarded from ByteMed AI Pre-Screen • Ref: ${assessment.id}]`,
    symptomSummary ? `Reported Context: ${symptomSummary}` : 'Patient uploaded skin photograph for physician review.',
    assessment.isEmergencyOverride
      ? `URGENT SYMPTOMS FLAGGED: ${assessment.emergencyReasons.join(', ')}`
      : null,
    `Visual Morphology Notes (${modeTag}): ${detectedSigns || 'See attached photograph'}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const payload = {
    title: `Dermatology Photo Review${info.location ? ` (${info.location})` : ''} — ${assessment.id}`,
    description,
    category: 'Dermatology',
    patientId,
    isAnonymous,
    images: assessment.imageUrl
      ? [
          {
            url: assessment.imageUrl,
            label: assessment.imageName || 'Skin Condition Upload',
            aiObservation,
          },
        ]
      : [],
  };

  const { data } = await api.post('/queries', payload);
  return data;
}

function getCurrentUserIdFromStorage(): string | null {
  try {
    const rawUser = sessionStorage.getItem('user') || localStorage.getItem('user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed?.id) return String(parsed.id);
    }
    const token = getAuthToken();
    if (!token || !token.includes('.')) return null;
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64));
    return payload?.id ? String(payload.id) : null;
  } catch {
    return null;
  }
}

function getScopedHistoryStorageKey(): string | null {
  const userId = getCurrentUserIdFromStorage();
  if (userId) {
    // Purge legacy shared cache key so prior or demo assessments never leak to another account
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    return `${HISTORY_STORAGE_KEY}_${userId}`;
  }
  return import.meta.env.VITE_ENABLE_DEMO_MODE === 'true' ? HISTORY_STORAGE_KEY : null;
}

export async function fetchAssessmentHistoryFromServer(): Promise<AssessmentResult[]> {
  try {
    if (!getAuthToken()) return getAssessmentHistory();
    const { data } = await api.get<AssessmentResult[]>('/skin-assessments/me');
    if (Array.isArray(data)) {
      const serverIds = new Set(data.map((d) => d.id));
      const localRealOnly = getAssessmentHistory().filter(
        (item) => !item.isDemoData && !serverIds.has(item.id)
      );
      const merged = [...data, ...localRealOnly].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      const scopedKey = getScopedHistoryStorageKey();
      if (scopedKey) {
        try {
          localStorage.setItem(scopedKey, JSON.stringify(merged.slice(0, 20)));
        } catch {
          // ignore quota limits
        }
      }
      return merged;
    }
  } catch {
    // Graceful fallback to user-scoped cached local history
  }
  return getAssessmentHistory();
}

export function getAssessmentHistory(): AssessmentResult[] {
  const scopedKey = getScopedHistoryStorageKey();
  if (!scopedKey) return [];
  const allowDemoSeed =
    import.meta.env.VITE_ENABLE_DEMO_MODE === 'true' && !getAuthToken();
  try {
    const raw = localStorage.getItem(scopedKey);
    if (!raw) {
      if (allowDemoSeed) {
        localStorage.setItem(scopedKey, JSON.stringify(INITIAL_ASSESSMENT_HISTORY));
        return INITIAL_ASSESSMENT_HISTORY;
      }
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return allowDemoSeed ? INITIAL_ASSESSMENT_HISTORY : [];
    const filtered = getAuthToken() ? parsed.filter((item) => !item?.isDemoData) : parsed;
    if (filtered.length > 0) return filtered;
    return allowDemoSeed ? INITIAL_ASSESSMENT_HISTORY : [];
  } catch {
    return allowDemoSeed ? INITIAL_ASSESSMENT_HISTORY : [];
  }
}

export function saveAssessmentToHistory(assessment: AssessmentResult): void {
  const scopedKey = getScopedHistoryStorageKey();
  if (!scopedKey) return;
  try {
    const existing = getAssessmentHistory();
    const updated = [assessment, ...existing.filter((item) => item.id !== assessment.id)].slice(0, 20);
    localStorage.setItem(scopedKey, JSON.stringify(updated));
  } catch {
    try {
      const existing = getAssessmentHistory();
      const lightweight = { ...assessment, imageUrl: '' };
      localStorage.setItem(scopedKey, JSON.stringify([lightweight, ...existing].slice(0, 20)));
    } catch {
      // ignore storage quota limits
    }
  }
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function downloadAssessmentReport(assessment: AssessmentResult): void {
  const dateStr = new Date(assessment.createdAt).toLocaleString('en-IN');
  const isDemo = Boolean(assessment.isDemoData);
  const modelLabel = escapeHtml(assessment.modelName || 'ByteMed Swin-CBM AI');

  const conditionsHtml =
    assessment.possibleConditions.length > 0
      ? assessment.possibleConditions
          .map((c) => {
            const condIsDemo = isDemo || Boolean(c.isDemo);
            const badgeStyle = condIsDemo
              ? 'background:#FEF3C7;color:#92400E;'
              : 'background:#EDE9FE;color:#5B2BE0;';
            const badgeText = condIsDemo ? 'DEMO DATA' : modelLabel;
            return `
          <div style="border:1px solid #E2E8F0;border-radius:10px;padding:12px;margin-bottom:10px;">
            <div style="font-weight:700;color:#1E1050;font-size:15px;">${escapeHtml(c.name)} <span style="${badgeStyle}font-size:11px;padding:2px 8px;border-radius:99px;margin-left:6px;">${badgeText}</span></div>
            <p style="margin:6px 0;color:#1E293B;font-size:13px;">${escapeHtml(c.shortExplanation)}</p>
            <div style="font-size:12px;color:#64748B;"><strong>Not a confirmed diagnosis.</strong> ${escapeHtml(c.confidenceScoreText || '')}</div>
          </div>`;
          })
          .join('')
      : '<p style="color:#64748B;font-size:13px;">No preliminary condition matches generated (Inconclusive or Emergency Override).</p>';

  const abnormalitiesHtml = assessment.abnormalities
    .map(
      (a) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #E2E8F0;font-weight:600;color:#1E1050;">${escapeHtml(a.name)}</td>
        <td style="padding:8px;border-bottom:1px solid #E2E8F0;color:#5B2BE0;font-weight:600;">${escapeHtml(a.status)}</td>
        <td style="padding:8px;border-bottom:1px solid #E2E8F0;color:#475569;">${escapeHtml(a.explanation)}</td>
      </tr>`
    )
    .join('');

  const topConceptsHtml =
    !isDemo && Array.isArray(assessment.topConcepts) && assessment.topConcepts.length > 0
      ? `<div style="margin-top:16px;">
           <strong style="font-size:13px;color:#1E1050;">Top CBM Visual Concepts:</strong>
           <div style="margin-top:6px;">${assessment.topConcepts
             .map(
               (c) =>
                 `<span style="display:inline-block;background:#F3E8FF;color:#5B2BE0;border:1px solid #DDD6FE;border-radius:99px;padding:3px 10px;font-size:11px;font-weight:600;margin:2px 4px 2px 0;">${escapeHtml(
                   c.name.replace('Descriptor_', '').replace('Body_part_', '')
                 )}: ${Math.round((c.probability || 0) * 100)}%</span>`
             )
             .join('')}</div>
         </div>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>ByteMed AI Skin Assessment Report — ${escapeHtml(assessment.id)}</title>
</head>
<body style="font-family:Arial,sans-serif;background:#F8F9FE;color:#0F172A;padding:32px;max-width:820px;margin:0 auto;">
  <div style="background:#FFFFFF;border-radius:16px;padding:32px;border:1px solid #E2E8F0;">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #5B2BE0;padding-bottom:16px;margin-bottom:20px;">
      <div>
        <h1 style="margin:0;color:#1E1050;font-size:24px;">ByteMed — AI Skin Assessment Report</h1>
        <p style="margin:4px 0 0;color:#64748B;font-size:13px;">${
          isDemo
            ? 'Preliminary Dermatology Support (DEMO PROTOTYPE REPORT)'
            : `Preliminary AI Dermatology Pre-Screen (${modelLabel})`
        }</p>
      </div>
      <div style="text-align:right;font-size:13px;color:#0F172A;">
        <div><strong>ID:</strong> ${escapeHtml(assessment.id)}</div>
        <div><strong>Date:</strong> ${escapeHtml(dateStr)}</div>
      </div>
    </div>

    <div style="background:#FFFBEB;border:1px solid #F59E0B;border-radius:10px;padding:12px 16px;margin-bottom:20px;font-size:13px;color:#78350F;">
      <strong>Medical Disclaimer:</strong> ${escapeHtml(assessment.disclaimer)}
    </div>

    ${
      assessment.isEmergencyOverride
        ? `<div style="background:#FEF2F2;border:2px solid #E11D48;border-radius:10px;padding:14px;margin-bottom:20px;color:#9F1239;font-size:14px;">
            <strong>URGENT CARE RECOMMENDED:</strong> Severe symptoms reported (${escapeHtml(
              assessment.emergencyReasons.join(', ')
            )}). Please seek immediate in-person medical evaluation or call 112 / 108 / 911.
           </div>`
        : ''
    }

    <h2 style="color:#1E1050;font-size:17px;margin-top:20px;">Patient Context (Provided)</h2>
    <p style="font-size:13px;color:#475569;">
      <strong>Age Group:</strong> ${escapeHtml(assessment.patientInfo.ageGroup || 'Skipped')} &nbsp;|&nbsp;
      <strong>Location:</strong> ${escapeHtml(assessment.patientInfo.location || 'Not specified')} &nbsp;|&nbsp;
      <strong>Duration:</strong> ${escapeHtml(assessment.patientInfo.duration || 'Not specified')}
    </p>

    <h2 style="color:#1E1050;font-size:17px;margin-top:24px;">Assessment Reliability</h2>
    <p style="font-size:13px;"><strong>Image Quality:</strong> ${escapeHtml(
      assessment.imageQuality
    )} &nbsp;|&nbsp; <strong>Status:</strong> ${escapeHtml(assessment.reliabilityStatus)}</p>
    ${topConceptsHtml}

    <h2 style="color:#1E1050;font-size:17px;margin-top:24px;">${
      isDemo ? 'Possible Conditions (DEMO DATA)' : 'Possible Conditions (AI Vision Screening)'
    }</h2>
    ${conditionsHtml}

    <h2 style="color:#1E1050;font-size:17px;margin-top:24px;">Visible Skin Abnormalities</h2>
    <table style="width:100%;border-collapse:collapse;font-size:13px;">
      <thead>
        <tr style="background:#F8F9FE;text-align:left;">
          <th style="padding:8px;">Abnormality</th>
          <th style="padding:8px;">Status</th>
          <th style="padding:8px;">Notes</th>
        </tr>
      </thead>
      <tbody>
        ${abnormalitiesHtml}
      </tbody>
    </table>

    <h2 style="color:#1E1050;font-size:17px;margin-top:24px;">Recommended Next Steps</h2>
    <ul style="font-size:13px;color:#0F172A;line-height:1.6;">
      ${assessment.recommendedNextSteps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
    </ul>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ByteMed_Skin_Report_${assessment.id}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
