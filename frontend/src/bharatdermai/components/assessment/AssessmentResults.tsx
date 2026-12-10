import React, { useState, useContext } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  Download,
  RefreshCw,
  History,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Image as ImageIcon,
  Stethoscope,
  Send,
  Lock,
  Flame,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AssessmentResult } from '../../types/assessment';
import {
  downloadAssessmentReport,
  forwardAssessmentToByteMedDoctors,
} from '../../services/bharatDermService';
import { useLanguage } from '../../context/languageContextStore';
import { AuthContext } from '../../../context/authContextStore';
import { useToast } from '../../../context/useToast';
import PossibleConditionCard from './PossibleConditionCard';
import SkinAbnormalityCard from './SkinAbnormalityCard';
import EmergencySafetyAlert from '../common/EmergencySafetyAlert';
import MedicalDisclaimer from '../common/MedicalDisclaimer';
import ByteMedCopilotModal from '../../../components/ByteMedCopilotModal';
import { resolveMediaUrl } from '../../../api';

interface AssessmentResultsProps {
  assessment: AssessmentResult;
  onStartNew: () => void;
  isModal?: boolean;
}

export const AssessmentResults: React.FC<AssessmentResultsProps> = ({
  assessment,
  onStartNew,
  isModal = false,
}) => {
  const { lang } = useLanguage();
  const { user } = useContext(AuthContext);
  const toast = useToast();
  const isInconclusive = assessment.status === 'Inconclusive';

  const [isAnonymous, setIsAnonymous] = useState(true);
  const [sendingToDoctors, setSendingToDoctors] = useState(false);
  const [sentQueryId, setSentQueryId] = useState<string | null>(null);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(Boolean(assessment.saliencyMapUrl));

  const handleSendToDoctors = async () => {
    setSendingToDoctors(true);
    try {
      const createdQuery = await forwardAssessmentToByteMedDoctors({
        assessment,
        patientId: user?.id,
        isAnonymous,
      });
      setSentQueryId(createdQuery?._id || 'SENT');
      toast.success(
        lang === 'hi'
          ? 'आपका मामला सत्यापित ByteMed त्वचा विशेषज्ञों को भेज दिया गया है!'
          : 'Skin case forwarded to verified ByteMed physicians in Dermatology!'
      );
    } catch {
      toast.error('Could not forward to ByteMed physicians. Ensure backend server is running.');
    } finally {
      setSendingToDoctors(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Results Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center space-x-2 flex-wrap gap-y-1">
            {assessment.isDemoData ? (
              <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
                DEMO PROTOTYPE OUTPUT
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold">
                REAL AI VISION • {assessment.modelName || 'Swin-CBM'}
              </span>
            )}
            <span className="text-xs text-slate-500 font-mono">{assessment.id}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 mt-1">
            {lang === 'hi' ? 'आपका AI त्वचा आकलन' : 'Your AI Skin Assessment'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCopilotOpen(true)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#4C1D95] border border-purple-300 text-sm font-bold inline-flex items-center space-x-2 cursor-pointer transition"
          >
            <Bot className="w-4 h-4 text-[#5B2BE0]" />
            <span>{lang === 'hi' ? 'AI Copilot से पूछें' : 'Ask AI Copilot'}</span>
          </button>

          <button
            type="button"
            onClick={() => downloadAssessmentReport(assessment)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-[#F8F9FE] text-slate-800 border border-slate-300 text-sm font-semibold inline-flex items-center space-x-2 cursor-pointer transition"
          >
            <Download className="w-4 h-4 text-[#5B2BE0]" />
            <span>{lang === 'hi' ? 'रिपोर्ट डाउनलोड करें' : 'Download Report'}</span>
          </button>

          {!isModal && (
            <button
              type="button"
              onClick={onStartNew}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-semibold inline-flex items-center space-x-2 shadow-xs cursor-pointer transition"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{lang === 'hi' ? 'नई जांच' : 'New Assessment'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Emergency Override Banner */}
      {assessment.isEmergencyOverride && (
        <EmergencySafetyAlert reasons={assessment.emergencyReasons} />
      )}

      {/* Top Grid: A. Uploaded Image + D. Assessment Reliability */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-purple-100/90 p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
              {lang === 'hi' ? 'A. अपलोड की गई फोटो' : 'A. Uploaded Image'}
            </h3>
            {assessment.saliencyMapUrl && (
              <button
                type="button"
                onClick={() => setShowHeatmap((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  showHeatmap
                    ? 'bg-orange-50 text-orange-700 border-orange-300 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-purple-300 hover:text-[#5B2BE0]'
                }`}
              >
                {showHeatmap ? <EyeOff className="w-3.5 h-3.5" /> : <Flame className="w-3.5 h-3.5 text-orange-500" />}
                <span>
                  {showHeatmap
                    ? lang === 'hi' ? 'हीटमैप छुपाएं' : 'Hide AI Heatmap'
                    : lang === 'hi' ? 'AI हीटमैप दिखाएं' : 'AI Attention Heatmap'}
                </span>
              </button>
            )}
          </div>
          <div className="rounded-xl bg-[#F8F9FE] border border-slate-200 h-56 flex items-center justify-center overflow-hidden p-2">
            {assessment.imageUrl ? (
              <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
                <img
                  src={resolveMediaUrl(assessment.imageUrl)}
                  alt="Evaluated skin condition"
                  className="max-h-52 w-auto h-auto max-w-full block rounded-lg"
                />
                {showHeatmap && assessment.saliencyMapUrl && (
                  <img
                    src={resolveMediaUrl(assessment.saliencyMapUrl)}
                    alt="Swin-CBM spatial attention heatmap"
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none rounded-lg mix-blend-screen sm:mix-blend-normal"
                  />
                )}
              </div>
            ) : (
              <div className="text-center text-slate-500 space-y-1 p-4">
                <ImageIcon className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-xs font-medium">{assessment.imageName}</p>
              </div>
            )}
          </div>
          {showHeatmap && assessment.saliencyMapUrl && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                <Eye className="w-3.5 h-3.5" />
                <span>{lang === 'hi' ? 'Swin-CBM फोकस क्षेत्र' : 'Swin-CBM Lesion Focus'}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-300">Low</span>
                <span className="w-16 h-2 rounded-full bg-gradient-to-r from-cyan-400 via-amber-400 to-rose-600" />
                <span className="text-rose-300 font-bold">High</span>
              </div>
            </div>
          )}
          <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
            <span>
              <strong>{lang === 'hi' ? 'स्थान:' : 'Location:'}</strong>{' '}
              {assessment.patientInfo.location || 'Not specified'}
            </span>
            <span>
              <strong>{lang === 'hi' ? 'अवधि:' : 'Duration:'}</strong>{' '}
              {assessment.patientInfo.duration || 'Not specified'}
            </span>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-purple-100/90 p-5 sm:p-6 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900">
              {lang === 'hi' ? 'D. आकलन की विश्वसनीयता' : 'D. Assessment Reliability'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-purple-100 space-y-1">
                <span className="text-xs text-slate-500 font-medium block">
                  {lang === 'hi' ? 'फोटो गुणवत्ता स्थिति' : 'Image Quality Status'}
                </span>
                <span
                  className={`text-sm font-bold flex items-center space-x-1.5 ${
                    assessment.imageQuality === 'Unclear' ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {assessment.imageQuality === 'Unclear' ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{assessment.imageQuality}</span>
                </span>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-purple-100 space-y-1">
                <span className="text-xs text-slate-500 font-medium block">
                  {lang === 'hi' ? 'मॉडल विश्वसनीयता स्थिति' : 'Model Reliability Status'}
                </span>
                <span
                  className={`text-sm font-bold flex items-center space-x-1.5 ${
                    isInconclusive ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 text-[#5B2BE0]" />
                  <span>{assessment.reliabilityStatus}</span>
                </span>
              </div>
            </div>

            {isInconclusive && assessment.uncertaintyWarning ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-sm text-amber-950 space-y-1">
                <div className="font-bold text-amber-900 flex items-center space-x-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>
                    {lang === 'hi'
                      ? 'विश्वसनीय रूप से आकलन करने में असमर्थ'
                      : 'Unable to assess reliably'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed">{assessment.uncertaintyWarning}</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {assessment.isDemoData
                    ? lang === 'hi'
                      ? 'नीचे दिखाए गए परिणाम प्रोटोटाइप डेमो डेटा हैं (ML सर्वर ऑफलाइन है)। आप इसे सीधे ByteMed के सत्यापित डॉक्टरों को भेज सकते हैं।'
                      : 'Results shown below use DEMO fallback data because the local PyTorch ML server is offline. You can forward this case directly to ByteMed physicians for review.'
                    : lang === 'hi'
                      ? 'नीचे दिए गए परिणाम आपके अपलोड किए गए फोटो और लक्षणों पर वास्तविक Swin Transformer Concept Bottleneck मॉडल द्वारा निकाले गए हैं। पुष्ट निदान के लिए कृपया ByteMed डॉक्टर को भेजें।'
                      : 'Generated live by ByteMed’s Swin Transformer + 96-Concept Bottleneck model fused with your symptom context. Forward below to a verified ByteMed physician for treatment advice.'}
                </p>

                {assessment.topConcepts && assessment.topConcepts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {assessment.topConcepts.map((c) => (
                      <span
                        key={c.name}
                        className="px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-[11px] font-semibold text-[#5B2BE0]"
                      >
                        {c.name.replace('Descriptor_', '').replace('Body_part_', '')}:{' '}
                        {Math.round(c.probability * 100)}%
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <MedicalDisclaimer compact customText={assessment.disclaimer} />
        </div>
      </div>

      {/* Direct Integration Card: Forward to ByteMed Verified Doctors */}
      {!isModal && (
        <section className="rounded-2xl bg-gradient-to-r from-[#5B2BE0]/5 via-purple-50 to-white border border-purple-200 p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center space-x-2 text-sm font-bold text-[#5B2BE0]">
              <Stethoscope className="w-4.5 h-4.5" />
              <span>
                {lang === 'hi'
                  ? 'ByteMed के सत्यापित डॉक्टरों से परामर्श लें'
                  : 'Need Verified Physician Review on ByteMed?'}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              {lang === 'hi'
                ? 'इस फोटो और लक्षणों को सीधे ByteMed डर्मेटोलॉजी डॉक्टर बोर्ड पर भेजें ताकि डॉक्टर वास्तविक चिकित्सीय सलाह दे सकें।'
                : 'Publish this photograph and AI triage summary to ByteMed’s Dermatology doctor queue so verified physicians can reply with structured guidance.'}
            </p>
            <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-700 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={isAnonymous}
                onChange={(e) => setIsAnonymous(e.target.checked)}
                className="rounded border-slate-300 text-[#5B2BE0] focus:ring-[#5B2BE0]"
              />
              <Lock className="w-3.5 h-3.5 text-[#5B2BE0]" />
              <span>
                {lang === 'hi' ? 'मेरा नाम गुप्त रखें (Anonymous)' : 'Post anonymously (Hide my real name)'}
              </span>
            </label>
          </div>

          <div className="shrink-0">
            {sentQueryId ? (
              <Link
                to="/patient"
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold inline-flex items-center space-x-2 transition"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {lang === 'hi' ? 'केयर पोर्टल में देखें' : 'Sent! View in Care Portal'}
                </span>
              </Link>
            ) : (
              <button
                type="button"
                disabled={sendingToDoctors}
                onClick={handleSendToDoctors}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-sm font-bold inline-flex items-center space-x-2 shadow-sm transition cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>
                  {sendingToDoctors
                    ? 'Sending to Doctors...'
                    : lang === 'hi'
                    ? 'ByteMed डॉक्टर को भेजें'
                    : 'Send Case to ByteMed Doctors'}
                </span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* B. Possible Conditions */}
      <section className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-lg font-extrabold text-slate-900">
            {lang === 'hi'
              ? assessment.isDemoData
                ? 'B. संभावित त्वचा स्थितियां (DEMO DATA)'
                : 'B. संभावित त्वचा स्थितियां'
              : 'B. Possible Conditions'}
          </h3>
          <span className="text-xs text-slate-500">
            {lang === 'hi'
              ? 'यह पुष्टि किया गया निदान नहीं है'
              : 'Preliminary educational reference — not a confirmed diagnosis'}
          </span>
        </div>

        {assessment.possibleConditions.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {assessment.possibleConditions.map((cond) => (
              <PossibleConditionCard key={cond.id} condition={cond} />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-sm text-slate-600">
            {lang === 'hi'
              ? 'अस्पष्ट फोटो गुणवत्ता के कारण कोई संभावित स्थिति नहीं दिखाई गई है। कृपया स्पष्ट फोटो दोबारा अपलोड करें।'
              : 'No condition patterns matched because the image could not be reliably assessed. Please retake the photo in natural lighting.'}
          </div>
        )}
      </section>

      {/* C. Visible Skin Abnormalities */}
      <section className="space-y-3">
        <h3 className="text-lg font-extrabold text-slate-900">
          {lang === 'hi' ? 'C. दिखाई देने वाले त्वचा लक्षण' : 'C. Visible Skin Abnormalities'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {assessment.abnormalities.map((abn) => (
            <SkinAbnormalityCard key={abn.id} abnormality={abn} />
          ))}
        </div>
      </section>

      {/* E. Recommended Next Steps */}
      <section className="bg-white rounded-2xl border border-purple-100/90 shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex items-center space-x-2">
          <Stethoscope className="w-5 h-5 text-[#5B2BE0]" />
          <h3 className="text-lg font-extrabold text-slate-900">
            {lang === 'hi' ? 'E. अनुशंसित अगले कदम' : 'Recommended Next Steps'}
          </h3>
        </div>

        <ul className="space-y-2.5">
          {assessment.recommendedNextSteps.map((step, idx) => (
            <li key={idx} className="flex items-start space-x-3 text-sm text-slate-800">
              <span className="w-6 h-6 rounded-full bg-purple-100 text-[#5B2BE0] font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                {idx + 1}
              </span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ul>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/patient/assessments"
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F8F9FE] hover:bg-purple-50 text-slate-800 border border-slate-200 text-sm font-semibold inline-flex items-center space-x-2 transition"
          >
            <History className="w-4 h-4 text-[#5B2BE0]" />
            <span>{lang === 'hi' ? 'आकलन इतिहास देखें' : 'View Assessment History'}</span>
          </Link>

          <button
            type="button"
            onClick={() => downloadAssessmentReport(assessment)}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center space-x-2 cursor-pointer transition"
          >
            <Download className="w-4 h-4" />
            <span>{lang === 'hi' ? 'सारांश डाउनलोड करें' : 'Download Assessment Report'}</span>
          </button>
        </div>
      </section>

      <ByteMedCopilotModal
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        assessmentContext={assessment}
        initialLanguage={lang}
      />
    </div>
  );
};

export default AssessmentResults;
