import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Sparkles,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import { PatientInformation, AssessmentResult } from '../types/assessment';
import { runDemoSkinAssessment, checkMlServiceHealth } from '../services/bharatDermService';
import { useLanguage } from '../context/languageContextStore';
import ImageUploader from '../components/assessment/ImageUploader';
import PatientInformationForm from '../components/assessment/PatientInformationForm';
import AnalysisLoader from '../components/assessment/AnalysisLoader';
import AssessmentResults from '../components/assessment/AssessmentResults';

type WizardStep = 1 | 2 | 3 | 4;

const INITIAL_PATIENT_INFO: PatientInformation = {
  ageGroup: '',
  sex: '',
  location: '',
  duration: '',
  isSpreading: '',
  hasItching: '',
  hasPain: '',
  hasSwelling: '',
  hasRedness: '',
  hasBurning: '',
  emergencyFlags: [],
};

export const AssessmentPage: React.FC = () => {
  const { lang, setLang } = useLanguage();

  const [step, setStep] = useState<WizardStep>(1);
  const [consentGiven, setConsentGiven] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [patientInfo, setPatientInfo] = useState<PatientInformation>(INITIAL_PATIENT_INFO);
  const [analysisStage, setAnalysisStage] = useState(0);
  const [demoMode, setDemoMode] = useState<'standard' | 'inconclusive'>('standard');
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mlHealth, setMlHealth] = useState<{ online: boolean; modelCheckpoint?: string; device?: string }>({ online: false });

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    checkMlServiceHealth().then(setMlHealth);
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleStartAnalysis = async () => {
    if (!selectedFile || !previewUrl) return;
    setErrorMsg(null);
    setAnalysisStage(0);
    setStep(3);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const assessment = await runDemoSkinAssessment({
        imageFile: selectedFile,
        imageDataUrl: previewUrl,
        patientInfo,
        demoMode,
        signal: controller.signal,
        onStageChange: setAnalysisStage,
      });
      setResult(assessment);
      setStep(4);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStep(2);
        return;
      }
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred during processing. Please try again.'
      );
      setStep(2);
    }
  };

  const handleCancelAnalysis = () => {
    abortRef.current?.abort();
    setStep(2);
  };

  const handleResetAll = () => {
    abortRef.current?.abort();
    setStep(1);
    setSelectedFile(null);
    setPreviewUrl(null);
    setPatientInfo(INITIAL_PATIENT_INFO);
    setResult(null);
    setErrorMsg(null);
  };

  const stepsMeta = [
    { num: 1, en: 'Upload Photo', hi: 'फोटो अपलोड' },
    { num: 2, en: 'Patient Info', hi: 'लक्षण विवरण' },
    { num: 3, en: 'AI Analysis', hi: 'AI विश्लेषण' },
    { num: 4, en: 'Assessment', hi: 'परिणाम' },
  ];

  return (
    <div className="min-h-screen bg-[#F8F9FE] text-slate-800 flex flex-col font-sans">
      <Navbar />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
        {/* Page Header + Language Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2 text-xs font-bold text-[#5B2BE0] uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>ByteMed Dermatology Triage</span>
              <span
                className={`inline-flex items-center space-x-1.5 font-semibold normal-case px-2.5 py-0.5 rounded-full border ${
                  mlHealth.online
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-white text-slate-500 border-slate-200'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${mlHealth.online ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
                <Wifi className="w-3 h-3" />
                <span>
                  {mlHealth.online
                    ? `Live ${mlHealth.modelCheckpoint || 'Swin-CBM'}${mlHealth.device ? ` (${mlHealth.device.toUpperCase()})` : ''}`
                    : lang === 'hi'
                    ? 'चिकित्सक समीक्षा मोड'
                    : 'Physician Review Mode'}
                </span>
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
              {lang === 'hi' ? 'AI त्वचा आकलन प्रणाली' : 'AI Skin Assessment'}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {lang === 'hi'
                ? 'भारतीय त्वचा प्रकारों के लिए प्रारंभिक AI सहायता और डॉक्टर परामर्श तैयारी।'
                : 'Preliminary AI dermatology screening for Indian skin tones — integrated with ByteMed verified doctors.'}
            </p>
          </div>

          <div className="flex items-center space-x-2 self-start sm:self-auto">
            <div className="flex items-center bg-white border border-purple-100 rounded-xl p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                  lang === 'en' ? 'bg-[#5B2BE0] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                  lang === 'hi' ? 'bg-[#5B2BE0] text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                हिंदी
              </button>
            </div>

            <Link
              to="/patient"
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-purple-300 text-xs font-semibold text-slate-700 hover:text-[#5B2BE0] transition"
            >
              ← Care Portal
            </Link>
          </div>
        </div>

        {/* Stepper Bar */}
        <div className="bg-white rounded-2xl border border-purple-100/90 p-4 sm:p-5 shadow-xs">
          <div className="grid grid-cols-4 gap-2">
            {stepsMeta.map((s) => {
              const isCompleted = step > s.num;
              const isActive = step === s.num;
              return (
                <div key={s.num} className="space-y-1.5">
                  <div
                    className={`h-1.5 rounded-full transition-all ${
                      isActive || isCompleted ? 'bg-[#5B2BE0]' : 'bg-slate-200'
                    }`}
                  />
                  <div className="flex items-center space-x-1.5 text-xs">
                    <span
                      className={`font-bold ${
                        isActive
                          ? 'text-[#5B2BE0]'
                          : isCompleted
                          ? 'text-slate-900'
                          : 'text-slate-400'
                      }`}
                    >
                      {s.num}. {lang === 'hi' ? s.hi : s.en}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Main Step Card */}
        <div className="bg-white rounded-3xl border border-purple-100/90 shadow-[0_8px_30px_rgba(91,43,224,0.03)] p-5 sm:p-8 space-y-6">
          {errorMsg && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-sm flex items-center justify-between gap-3"
            >
              <div className="flex items-center space-x-2">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={handleStartAnalysis}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold inline-flex items-center space-x-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {step === 1 && (
            <>
              <ImageUploader
                selectedFile={selectedFile}
                previewUrl={previewUrl}
                consentGiven={consentGiven}
                onConsentChange={setConsentGiven}
                onImageSelect={(file, dataUrl) => {
                  setSelectedFile(file);
                  setPreviewUrl(dataUrl);
                }}
                onImageRemove={() => {
                  setSelectedFile(null);
                  setPreviewUrl(null);
                }}
              />

              <div className="pt-4 border-t border-slate-100 flex justify-end">
                <button
                  type="button"
                  disabled={!selectedFile || !consentGiven}
                  onClick={() => setStep(2)}
                  className="min-h-[48px] px-6 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm sm:text-base font-semibold inline-flex items-center space-x-2 shadow-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>{lang === 'hi' ? 'आगे बढ़ें: लक्षण जानकारी' : 'Continue to Patient Info'}</span>
                  <ArrowRight className="w-4.5 h-4.5" />
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <PatientInformationForm value={patientInfo} onChange={setPatientInfo} />

              <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-purple-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${mlHealth.online ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  {mlHealth.online
                    ? `Live AI Engine Ready (${mlHealth.modelCheckpoint || 'Swin-CBM'}${mlHealth.device ? ` • ${mlHealth.device.toUpperCase()}` : ''})`
                    : 'Local AI Engine Standby — Submit for Verified Physician Review'}
                </span>
                {import.meta.env.VITE_ENABLE_DEMO_MODE === 'true' && (
                  <select
                    value={demoMode}
                    onChange={(e) => setDemoMode(e.target.value as 'standard' | 'inconclusive')}
                    aria-label="Select inference mode"
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="standard">
                      {mlHealth.online ? 'Live Swin-CBM PyTorch Analysis' : 'Standard Demo Result'}
                    </option>
                    <option value="inconclusive">Simulate Unclear Image (&quot;Unable to assess reliably&quot;)</option>
                  </select>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 hover:bg-[#F8F9FE] text-slate-800 text-sm font-semibold inline-flex items-center space-x-2 cursor-pointer transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{lang === 'hi' ? 'पीछे जाएं' : 'Back to Photo'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartAnalysis}
                  className="min-h-[48px] px-6 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm sm:text-base font-semibold inline-flex items-center space-x-2 shadow-xs cursor-pointer transition"
                >
                  <Sparkles className="w-4.5 h-4.5" />
                  <span>{lang === 'hi' ? 'AI आकलन शुरू करें' : 'Run AI Assessment'}</span>
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <AnalysisLoader
              imageUrl={previewUrl}
              currentStage={analysisStage}
              onCancel={handleCancelAnalysis}
            />
          )}

          {step === 4 && result && (
            <AssessmentResults assessment={result} onStartNew={handleResetAll} />
          )}
        </div>
      </main>
    </div>
  );
};

export default AssessmentPage;
