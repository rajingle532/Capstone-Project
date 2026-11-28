import React, { useState } from 'react';
import { 
  Download, Send, RefreshCw, Trash2, CheckCircle2, 
  AlertTriangle, Clock, Calendar, HeartPulse, ShieldCheck, Stethoscope
} from 'lucide-react';
import SeverityBadge from './SeverityBadge';
import EmergencyBanner from './EmergencyBanner';
import ConditionList from './ConditionList';
import CalloutBox from './CalloutBox';
import AiDisclaimer from './AiDisclaimer';
import SendToDoctorModal from './SendToDoctorModal';

export const ReportCard = ({ report, photo, notes, onReset, onDeletePhoto }) => {
  const [showDoctorModal, setShowDoctorModal] = useState(false);
  const [caseSubmittedInfo, setCaseSubmittedInfo] = useState(null);

  if (!report) return null;

  const isHighSeverity = report.severity === 'high';

  // Client-Side Summary Download Generation
  const handleDownloadSummary = () => {
    const summaryText = `
=====================================================
BYTEMED AI CLINICAL PHOTO CHECK REPORT
Date: ${new Date().toLocaleString()}
=====================================================

TRIAGE SEVERITY: ${report.severity.toUpperCase()}
FOLLOW-UP WINDOW: If symptoms do not improve in ${report.followUpDays} days, consult a physician in person.

WHAT WAS OBSERVED:
${report.observation}

DIFFERENTIAL POSSIBILITIES:
${report.possibleConditions.map(c => `• Possible ${c.name} (Confidence: ${c.confidence})`).join('\n') || 'None conclusive'}

RECOMMENDED HOME CARE & HYGIENE:
${report.homeCare.map(h => `• ${h}`).join('\n')}

WHEN TO SEEK IMMEDIATE EMERGENCY MEDICAL CARE:
${report.redFlags.map(r => `• ${r}`).join('\n')}

IMPORTANT CLINICAL DISCLAIMER:
${report.disclaimer}
=====================================================
`;
    const blob = new Blob([summaryText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `ByteMed_Photo_Check_${Date.now()}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-5 sm:p-7 rounded-2xl bg-white border border-slate-200/90 shadow-xs space-y-6 animate-in fade-in duration-200">
      
      {/* 1. HIGH SEVERITY EMERGENCY CALLOUT (IF HIGH) */}
      {isHighSeverity && <EmergencyBanner />}

      {/* 2. SEVERITY STATUS BADGE */}
      <SeverityBadge severity={report.severity} />

      {/* 3. WHAT WE NOTICED (Observation + Photo Thumbnail) */}
      <div className="space-y-2">
        <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
          What we noticed (Visual observation):
        </span>

        <div className="flex flex-col sm:flex-row items-start gap-3.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
          {photo?.previewUrl && (
            <img
              src={photo.previewUrl}
              alt="Evaluated skin photograph thumbnail"
              className="w-20 h-20 rounded-lg object-cover border border-slate-200 shrink-0"
            />
          )}
          <div className="space-y-1 text-xs sm:text-sm text-slate-700 leading-relaxed">
            <p>{report.observation}</p>
            {notes && (
              <p className="text-slate-500 italic pt-1 border-t border-slate-200 text-xs">
                Patient notes: "{notes}"
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 4. WHAT IT COULD BE (Condition List) */}
      <ConditionList conditions={report.possibleConditions} />

      {/* 5. WHAT YOU CAN DO NOW (Home Care & Hygiene) */}
      {report.homeCare && report.homeCare.length > 0 && (
        <div className="space-y-2">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
            What you can do now (Comfort & First-Aid):
          </span>
          <ul className="space-y-1.5">
            {report.homeCare.map((step, idx) => (
              <li 
                key={idx}
                className="flex items-start space-x-2.5 p-3 rounded-xl bg-white border border-slate-200 text-xs sm:text-sm text-slate-800 leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{step}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 6. GET MEDICAL HELP RIGHT AWAY IF (Red Flags Callout) */}
      <CalloutBox 
        title="Get medical help right away if you notice:"
        items={report.redFlags}
      />

      {/* 7. MANDATORY FOLLOW-UP RECOMMENDATION (Shown at every level) */}
      <div className="p-3.5 rounded-xl bg-purple-50/80 border border-purple-200 text-xs sm:text-sm text-[#5B2BE0] font-semibold flex items-center space-x-2">
        <Clock className="w-4 h-4 shrink-0" />
        <span>
          If it doesn't improve in {report.followUpDays} days or gets worse, see a doctor.
        </span>
      </div>

      {/* 8. PERSISTENT DISMISSIBLE DISCLAIMER */}
      <AiDisclaimer />

      {/* 9. SUBMISSION SUCCESS NOTIFICATION (IF ALREADY FORWARDED) */}
      {caseSubmittedInfo && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs sm:text-sm space-y-1">
          <span className="font-bold flex items-center space-x-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>Case forwarded privately (Case ID: {caseSubmittedInfo.caseId})</span>
          </span>
          <p className="text-emerald-800">
            {caseSubmittedInfo.message}
          </p>
        </div>
      )}

      {/* 10. ACTION BUTTONS */}
      <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        
        {/* Primary Action: Send to a Doctor */}
        <div className="flex items-center space-x-2 flex-wrap gap-y-2">
          {!caseSubmittedInfo ? (
            <button
              type="button"
              onClick={() => setShowDoctorModal(true)}
              className="min-h-[48px] px-6 py-2.5 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold shadow-xs transition flex items-center space-x-2 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>Send to a doctor</span>
            </button>
          ) : (
            <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-3 py-2 rounded-xl">
              ✓ Sent to doctors privately
            </span>
          )}

          {/* Secondary Action: Download Summary */}
          <button
            type="button"
            onClick={handleDownloadSummary}
            className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Download summary</span>
          </button>
        </div>

        {/* Secondary / Tertiary Actions */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-slate-600 hover:text-[#5B2BE0] hover:bg-purple-50 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Check another photo</span>
          </button>

          <button
            type="button"
            onClick={onDeletePhoto}
            className="min-h-[44px] px-3.5 py-2 rounded-xl text-rose-600 hover:text-rose-700 hover:bg-rose-50 text-xs sm:text-sm font-semibold transition cursor-pointer flex items-center space-x-1"
            title="Permanently remove uploaded photo"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete my photo</span>
          </button>
        </div>

      </div>

      {/* Send to Doctor Confirmation Modal */}
      {showDoctorModal && (
        <SendToDoctorModal
          report={report}
          photo={photo}
          notes={notes}
          onClose={() => setShowDoctorModal(false)}
          onSuccess={(result) => {
            setCaseSubmittedInfo(result);
            setShowDoctorModal(false);
          }}
        />
      )}

    </div>
  );
};

export default ReportCard;
