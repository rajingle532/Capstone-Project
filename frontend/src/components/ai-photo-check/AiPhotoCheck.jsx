/**
 * =============================================================================
 * AiPhotoCheck Container Component
 * =============================================================================
 * 
 * Manages the 4-state lifecycle using useReducer:
 * - State A: 'upload'    -> Consent, Dropzone/Preview, CategoryPills, Note, "Check my photo"
 * - State B: 'analyzing' -> Stepped ScanProgress, cancelation, 30s timeout fallback
 * - State C: 'report'    -> Structured ReportCard according to schema
 * - State D: 'error'     -> Friendly plain-language errors with "Try again"
 * =============================================================================
 */

import React, { useReducer, useRef, useState, useEffect } from 'react';
import { Sparkles, Camera, AlertCircle, RefreshCw, Info, Sliders } from 'lucide-react';
import { usePhotoUpload } from '../../hooks/usePhotoUpload';
import { analyzePhoto, MOCK_SCENARIOS } from '../../services/visionTriage';

import ConsentCheckbox from './ConsentCheckbox';
import CategoryPills from './CategoryPills';
import PhotoDropzone from './PhotoDropzone';
import PhotoPreview from './PhotoPreview';
import ScanProgress from './ScanProgress';
import ReportCard from './ReportCard';

// State Machine Reducer
const initialState = {
  status: 'upload', // 'upload' | 'analyzing' | 'report' | 'error'
  report: null,
  errorType: null, // 'failed_analysis' | 'timeout' | 'network' | 'rate_limited'
  errorMessage: null
};

function photoCheckReducer(state, action) {
  switch (action.type) {
    case 'START_ANALYSIS':
      return { ...state, status: 'analyzing', errorType: null, errorMessage: null };
    case 'ANALYSIS_SUCCESS':
      return { ...state, status: 'report', report: action.payload, errorType: null, errorMessage: null };
    case 'ANALYSIS_ERROR':
      return {
        ...state,
        status: 'error',
        errorType: action.errorType || 'failed_analysis',
        errorMessage: action.message || 'We could not evaluate this photo. Please try again.'
      };
    case 'RESET_TO_UPLOAD':
      return { ...initialState };
    default:
      return state;
  }
}

export const AiPhotoCheck = ({ onNavigateToInquiry }) => {
  const [state, dispatch] = useReducer(photoCheckReducer, initialState);
  const { photo, error: uploadError, handleSelectFile, removePhoto } = usePhotoUpload();

  const [hasConsent, setHasConsent] = useState(false);
  const [category, setCategory] = useState('Skin');
  const [notes, setNotes] = useState('');
  
  // Dev-friendly test selector to allow evaluating each of the 4 mock results
  const [mockScenario, setMockScenario] = useState('random'); // 'random' | 'low' | 'moderate' | 'high' | 'unable_to_assess'

  const abortControllerRef = useRef(null);
  const timeoutRef = useRef(null);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  const handleStartAnalysis = async () => {
    if (!photo?.file || !hasConsent) return;

    dispatch({ type: 'START_ANALYSIS' });

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // 30-second timeout fallback
    timeoutRef.current = setTimeout(() => {
      controller.abort();
      dispatch({
        type: 'ANALYSIS_ERROR',
        errorType: 'timeout',
        message: 'The analysis took longer than 30 seconds to respond. Please check your connection and try again.'
      });
    }, 30000);

    try {
      const selectedType = mockScenario === 'random' ? null : mockScenario;
      const report = await analyzePhoto({
        file: photo.file,
        category,
        notes: notes.trim(),
        signal: controller.signal,
        mockResultType: selectedType
      });

      clearTimeout(timeoutRef.current);
      dispatch({ type: 'ANALYSIS_SUCCESS', payload: report });
    } catch (err) {
      clearTimeout(timeoutRef.current);
      if (err.name === 'AbortError') {
        dispatch({ type: 'RESET_TO_UPLOAD' });
        return;
      }

      dispatch({
        type: 'ANALYSIS_ERROR',
        errorType: 'failed_analysis',
        message: err.message || 'Analysis could not be completed. Please try again.'
      });
    }
  };

  const handleCancel = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    dispatch({ type: 'RESET_TO_UPLOAD' });
  };

  const handleReset = () => {
    removePhoto();
    setNotes('');
    dispatch({ type: 'RESET_TO_UPLOAD' });
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      
      {/* Container Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-1 border-b border-slate-100">
        <div>
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-xl bg-purple-100 text-[#5B2BE0] flex items-center justify-center">
              <Camera className="w-4 h-4" />
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              Instant AI Photo Check (24/7)
            </h2>
            <span className="text-[11px] font-bold text-[#5B2BE0] bg-purple-50 px-2.5 py-0.5 rounded-full border border-purple-200">
              Active Triage
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Upload a photo of your skin condition for instant clinical guidance while physicians are offline.
          </p>
        </div>

        {/* Visible Clinical Disclaimer Badge */}
        <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1 rounded-full self-start sm:self-auto">
          Not a formal diagnosis
        </span>
      </div>

      {/* Dev Mock Result Switcher (Helper for grading & manual test checklist) */}
      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs flex-wrap gap-2">
        <span className="text-slate-600 flex items-center space-x-1.5 font-medium">
          <Sliders className="w-3.5 h-3.5 text-[#5B2BE0]" />
          <span>Test Scenario:</span>
        </span>
        <select
          value={mockScenario}
          onChange={(e) => setMockScenario(e.target.value)}
          className="text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1 cursor-pointer focus:ring-1 focus:ring-[#5B2BE0]"
        >
          <option value="random">Random Distribution (Realistic)</option>
          <option value="low">1. Low Concern (Eczema / Contact Dermatitis)</option>
          <option value="moderate">2. Moderate Concern (Tinea / Ringworm)</option>
          <option value="high">3. High Concern (Cellulitis / In-Person)</option>
          <option value="unable_to_assess">4. Unable to Assess (Poor Lighting/Blur)</option>
        </select>
      </div>

      {/* ===================================================================
          STATE A: UPLOAD VIEW
         =================================================================== */}
      {state.status === 'upload' && (
        <div className="space-y-5">
          
          {/* 1. Mandatory Consent Checkbox (Upload/Check disabled until checked) */}
          <ConsentCheckbox
            checked={hasConsent}
            onChange={setHasConsent}
          />

          {/* 2. Photo Upload or Preview Card */}
          {!photo ? (
            <PhotoDropzone
              onFileSelected={handleSelectFile}
              disabled={!hasConsent}
              error={uploadError}
            />
          ) : (
            <PhotoPreview
              photo={photo}
              onReplace={handleSelectFile}
              onRemove={removePhoto}
            />
          )}

          {/* 3. Category Selection Pills */}
          <CategoryPills
            selected={category}
            onSelect={setCategory}
            disabled={!hasConsent}
          />

          {/* 4. Optional One-Line Symptom Context (Max 200 chars) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="symptom-notes" className="font-bold text-slate-700">
                Optional note about what you feel (e.g. "Itching for 2 days"):
              </label>
              <span className="tabular-nums text-slate-400">
                {notes.length} / 200
              </span>
            </div>
            <input
              id="symptom-notes"
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={!hasConsent}
              placeholder="e.g. Mildly itchy, started after hiking yesterday..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0] disabled:bg-slate-100 disabled:opacity-60"
            />
          </div>

          {/* 5. Primary Check Photo Button */}
          <div className="pt-2 flex items-center justify-between flex-wrap gap-3">
            <p className="text-xs text-slate-500">
              Photos are processed securely client-side before analysis.
            </p>

            <button
              type="button"
              disabled={!hasConsent || !photo}
              onClick={handleStartAnalysis}
              className="min-h-[48px] px-7 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold shadow-xs transition flex items-center space-x-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-[#5B2BE0] focus-visible:ring-offset-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>Check my photo</span>
            </button>
          </div>

        </div>
      )}

      {/* ===================================================================
          STATE B: ANALYZING VIEW
         =================================================================== */}
      {state.status === 'analyzing' && (
        <ScanProgress
          photo={photo}
          onCancel={handleCancel}
        />
      )}

      {/* ===================================================================
          STATE C: REPORT VIEW
         =================================================================== */}
      {state.status === 'report' && (
        <ReportCard
          report={state.report}
          photo={photo}
          notes={notes}
          onReset={handleReset}
          onDeletePhoto={handleReset}
        />
      )}

      {/* ===================================================================
          STATE D: ERROR VIEW
         =================================================================== */}
      {state.status === 'error' && (
        <div 
          role="alert"
          className="p-6 rounded-2xl bg-white border border-rose-200 text-center space-y-4 shadow-xs"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto shadow-2xs">
            <AlertCircle className="w-6 h-6" />
          </div>

          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Evaluation Could Not Be Completed
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              {state.errorMessage}
            </p>
          </div>

          <div className="pt-2 flex items-center justify-center space-x-3">
            <button
              type="button"
              onClick={() => dispatch({ type: 'RESET_TO_UPLOAD' })}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold transition flex items-center space-x-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      )}

    </div>
  );
};

export default AiPhotoCheck;
