import React, { useState } from 'react';
import api from '../../api';
import { useToast } from '../../context/useToast';
import { Modal } from '../ui';

const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

/**
 * Modal editor for the patient's allergy, medication, chronic condition, and emergency contact safety profile.
 */
const HealthSafetyModal = ({ onClose, healthProfile, onProfileUpdated }) => {
  const toast = useToast();
  const hp = healthProfile || {};
  const [bloodGroup, setBloodGroup] = useState(hp.bloodGroup || '');
  const [allergies, setAllergies] = useState(Array.isArray(hp.allergies) ? hp.allergies.join(', ') : '');
  const [conditions, setConditions] = useState(
    Array.isArray(hp.chronicConditions) ? hp.chronicConditions.join(', ') : ''
  );
  const [medications, setMedications] = useState(
    Array.isArray(hp.currentMedications) ? hp.currentMedications.join(', ') : ''
  );
  const [emergencyContact, setEmergencyContact] = useState(hp.emergencyContact || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put('/auth/health-profile', {
        bloodGroup,
        allergies,
        chronicConditions: conditions,
        currentMedications: medications,
        emergencyContact,
      });
      if (data?.user?.healthProfile && onProfileUpdated) {
        onProfileUpdated(data.user.healthProfile);
      }
      toast.success('Allergy & health safety profile saved cleanly!');
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Unable to save health safety profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      variant="light"
      isOpen={true}
      onClose={onClose}
      title="Health & Allergy Safety Profile"
      subtitle="Auto-attached safely to your AI Copilot chats & doctor inquiries (even when posting anonymously)"
    >
      <form onSubmit={handleSave} className="space-y-3.5 text-slate-800 text-xs sm:text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Blood Group</label>
            <select
              value={bloodGroup}
              onChange={(e) => setBloodGroup(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
            >
              <option value="">Not specified</option>
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg} value={bg}>{bg}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Emergency Contact</label>
            <input
              type="text"
              value={emergencyContact}
              onChange={(e) => setEmergencyContact(e.target.value)}
              placeholder="Name & phone (e.g., Sister +91-98xxx)"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-rose-800 mb-1">
            Drug / Food Allergies (comma-separated)
          </label>
          <input
            type="text"
            value={allergies}
            onChange={(e) => setAllergies(e.target.value)}
            placeholder="e.g., Penicillin, Sulfa drugs, Ibuprofen, Peanuts"
            className="w-full px-3 py-2 rounded-xl bg-rose-50/40 border border-rose-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Chronic Conditions (comma-separated)
          </label>
          <input
            type="text"
            value={conditions}
            onChange={(e) => setConditions(e.target.value)}
            placeholder="e.g., Asthma, Type 2 Diabetes, Hypertension"
            className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Current Medications (comma-separated)
          </label>
          <input
            type="text"
            value={medications}
            onChange={(e) => setMedications(e.target.value)}
            placeholder="e.g., Metformin 500mg, Cetirizine 10mg"
            className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-5 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Safety Profile'}
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default HealthSafetyModal;
