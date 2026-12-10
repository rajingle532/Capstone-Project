import React, { useState, useContext } from 'react';
import { Lock, LogOut, ShieldCheck } from 'lucide-react';
import api from '../api';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import { Modal } from './ui';

/**
 * Modal for rotating user password and revoking all active JWT sessions across devices.
 */
const SecurityAccountModal = ({ onClose, onSignedOutAll }) => {
  const { user, updateSessionToken, logout } = useContext(AuthContext);
  const toast = useToast();
  const needsInitialPassword =
    user?.hasPassword === false ||
    (user?.authProvider === 'GOOGLE' && user?.hasPassword !== true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState(false);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      const payload = needsInitialPassword
        ? { newPassword }
        : { currentPassword, newPassword };
      const { data } = await api.post('/auth/change-password', payload);
      if (data?.token && data?.user) {
        updateSessionToken(data.token, data.user);
      }
      toast.success(
        data?.message ||
          (needsInitialPassword
            ? 'Password added! You can now sign in with Google or Email + Password.'
            : 'Password updated cleanly! Other active sessions were signed out.')
      );
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not update password.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogoutAll = async () => {
    setRevoking(true);
    try {
      await api.post('/auth/logout-all');
      toast.info('All active sessions revoked across all devices.');
      logout();
      onClose();
      onSignedOutAll?.();
    } catch {
      toast.error('Could not revoke remote sessions.');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <Modal
      variant="light"
      isOpen={true}
      onClose={onClose}
      title="Password & Session Security"
      subtitle="Rotate your credentials or immediately revoke access across all signed-in devices"
    >
      <div className="space-y-4 text-xs sm:text-sm text-slate-800">
        {needsInitialPassword && (
          <div className="p-3 rounded-xl bg-purple-50 border border-purple-200 text-xs text-[#4C1D95] leading-relaxed">
            <strong>Google-linked account ({user?.email}):</strong> Add a ByteMed password below so you can sign in with <strong>either</strong> Google or Email + Password anytime.
          </div>
        )}
        <form onSubmit={handleChangePassword} className="space-y-3">
          {!needsInitialPassword && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Current Password</label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">New Password</label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
                placeholder="Min 6 characters"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? 'Saving...'
                  : needsInitialPassword
                  ? 'Enable Email Password'
                  : 'Update Password'}
              </span>
            </button>
          </div>
        </form>

        <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>Revoke all existing JWT tokens on other phones or browsers.</span>
          </div>
          <button
            type="button"
            disabled={revoking}
            onClick={handleLogoutAll}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{revoking ? 'Revoking...' : 'Sign Out All Devices'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default SecurityAccountModal;
