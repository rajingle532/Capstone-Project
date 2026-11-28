import React, { useState } from 'react';
import { Flag, AlertTriangle } from 'lucide-react';
import api from '../api';
import { useToast } from '../context/ToastContext';
import { Modal, Button } from './ui';

const REASON_OPTIONS = [
  'CLINICALLY_UNSAFE',
  'PRIVACY_VIOLATION',
  'SPAM_PROMOTION',
  'HARASSMENT_ABUSE',
  'OTHER_RULE_VIOLATION'
];

const REASON_LABELS = {
  CLINICALLY_UNSAFE: 'Clinically unsafe or missing emergency red flags',
  PRIVACY_VIOLATION: 'Private health info / PII / face photo privacy issue',
  SPAM_PROMOTION: 'Spam or commercial solicitation',
  HARASSMENT_ABUSE: 'Abusive or inappropriate language',
  OTHER_RULE_VIOLATION: 'Other Trust & Safety policy concern'
};

const ReportModal = ({ isOpen, onClose, targetType, targetId, targetLabel }) => {
  const toast = useToast();
  const [reasonCategory, setReasonCategory] = useState('CLINICALLY_UNSAFE');
  const [severity, setSeverity] = useState('MEDIUM');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!targetId) return;
    setSubmitting(true);
    try {
      await api.post('/moderation/report', {
        targetType,
        targetId,
        reasonCategory,
        severity,
        description: description.trim()
      });
      toast.success('Safety report submitted to ByteMed moderation moderators.');
      setDescription('');
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Report Clinical Safety Concern"
      subtitle={targetLabel || 'Flagged items are reviewed by Trust & Safety moderators'}
      variant="light"
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm text-slate-800">
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Reports create an encrypted moderation ticket audited by ByteMed administrators.
          </span>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Reason Category
          </label>
          <select
            value={reasonCategory}
            onChange={(e) => setReasonCategory(e.target.value)}
            className="w-full px-3 py-2.5 text-xs rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          >
            {REASON_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {REASON_LABELS[opt]}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Severity Level
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['LOW', 'MEDIUM', 'HIGH'].map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setSeverity(lvl)}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  severity === lvl
                    ? lvl === 'HIGH'
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-[#5B2BE0] text-white border-[#5B2BE0]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-purple-50'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5">
            Details for Moderator Review
          </label>
          <textarea
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Briefly explain why this case or clinical advice needs safety review..."
            className="w-full p-3 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            Cancel
          </button>
          <Button type="submit" size="sm" variant="danger" isLoading={submitting} icon={Flag}>
            Submit Safety Report
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default ReportModal;
