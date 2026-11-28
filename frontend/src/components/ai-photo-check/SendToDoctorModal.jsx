import React, { useState } from 'react';
import { ShieldCheck, Lock, CheckCircle2, X } from 'lucide-react';
import { sendToDoctor } from '../../services/visionTriage';

export const SendToDoctorModal = ({ report, photo, notes, onClose, onSuccess }) => {
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleConfirmSend = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const result = await sendToDoctor({
        caseData: {
          report,
          photoName: photo?.name,
          notes
        },
        anonymous: isAnonymous
      });

      onSuccess(result);
    } catch (err) {
      setError('Could not connect to medical dispatch. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-labelledby="modal-title"
      aria-modal="true"
    >
      <div className="bg-white rounded-2xl max-w-md w-full p-6 border border-slate-200 shadow-xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div className="flex items-center space-x-2">
            <Lock className="w-4 h-4 text-[#5B2BE0]" />
            <h3 id="modal-title" className="font-bold text-base text-slate-900">
              Send Case Privately to Doctors
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Your photo and AI triage evaluation will be forwarded <strong>privately</strong> to licensed physicians. It will <strong>NOT</strong> be posted on the public community health board.
        </p>

        {/* Privacy Toggle Confirmation */}
        <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <span className="text-xs sm:text-sm font-bold text-slate-900 block">
              Hide my personal identity
            </span>
            <span className="text-xs text-slate-600">
              Doctors only see clinical photos and notes.
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isAnonymous}
            onClick={() => setIsAnonymous(!isAnonymous)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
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

        {error && (
          <p className="text-xs text-rose-600 font-semibold">{error}</p>
        )}

        <div className="flex items-center justify-end space-x-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleConfirmSend}
            disabled={submitting}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs sm:text-sm font-bold shadow-xs cursor-pointer flex items-center space-x-1.5 disabled:opacity-60"
          >
            {submitting ? (
              <span>Forwarding...</span>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>Confirm Private Send</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SendToDoctorModal;
