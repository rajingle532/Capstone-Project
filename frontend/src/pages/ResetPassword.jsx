import React, { useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { HeartPulse, Lock, Eye, EyeOff, CheckCircle2, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react';
import api from '../api';
import { useToast } from '../context/useToast';

function getPasswordStrength(pw) {
  if (!pw) return { score: 0, label: '', color: 'bg-slate-200' };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { score: 1, label: 'Weak', color: 'bg-rose-500 text-rose-600' };
  if (score === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500 text-amber-600' };
  if (score === 3) return { score: 3, label: 'Good', color: 'bg-[#6d28d9] text-[#6d28d9]' };
  return { score: 4, label: 'Strong', color: 'bg-emerald-500 text-emerald-600' };
}

const ResetPassword = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();

  const token = (searchParams.get('token') || searchParams.get('resetToken') || '').trim();
  const initialEmail = (searchParams.get('email') || '').trim();

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const strength = getPasswordStrength(newPassword);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    if (!token && (!email.trim() || otp.trim().length !== 6)) {
      setError('Enter your registered email and the 6-digit code sent to your inbox.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = token
        ? { token, newPassword }
        : { email: email.trim(), otp: otp.trim(), newPassword };
      await api.post('/auth/reset-password', payload);
      setDone(true);
      toast.success('Password updated! Redirecting you to sign in...');
    } catch (err) {
      setError(err?.response?.data?.message || 'This reset link or code is invalid or has expired.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-[100dvh] w-full flex flex-col justify-between px-4 py-8 font-sans"
      style={{
        background: 'linear-gradient(155deg, #12082b 0%, #24105f 48%, #f6f3ff 48%, #ffffff 100%)',
      }}
    >
      <header className="w-full max-w-md mx-auto flex items-center justify-between">
        <Link to="/login" className="inline-flex items-center gap-2.5 group">
          <div className="w-10 h-10 rounded-[0.875rem] bg-gradient-to-tr from-[#6d28d9] to-[#9333ea] flex items-center justify-center shadow-lg border border-white/25">
            <HeartPulse className="w-5 h-5 text-white" strokeWidth={2.2} />
          </div>
          <span className="text-xl font-extrabold tracking-tight text-white">
            Byte<span className="text-[#DDD6FE]">Med</span>
          </span>
        </Link>
        <Link to="/login" className="text-xs font-semibold text-white/90 hover:text-white hover:underline">
          Back to Sign In
        </Link>
      </header>

      <main className="w-full max-w-md mx-auto my-8">
        <div className="bg-white rounded-[1.5rem] p-6 sm:p-8 border border-purple-100 shadow-[0_24px_60px_rgba(24,12,66,0.14)] space-y-5">
          {done ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-2xl font-extrabold text-slate-900">Password Updated</h1>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Your ByteMed password has been updated and previous active sessions were revoked for security.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="w-full h-12 rounded-[0.75rem] bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] hover:from-[#5b21b6] hover:to-[#6d28d9] text-white font-bold text-sm shadow-md shadow-purple-600/20 flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <span>Continue to Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="space-y-1">
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Set a new password</h1>
                <p className="text-sm text-slate-600">
                  {token
                    ? initialEmail
                      ? `Choose a strong password for ${initialEmail}.`
                      : 'Choose a new password for your ByteMed account.'
                    : 'Enter the 6-digit verification code sent to your email.'}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-[0.75rem] bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4.5 h-4.5 text-rose-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {!token && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Email Address</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full h-12 px-3.5 rounded-[0.75rem] border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">6-Digit Reset Code</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full h-12 px-3.5 rounded-[0.75rem] border border-slate-300 bg-slate-50 text-center font-mono text-lg font-bold tracking-[0.35em] text-slate-900 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">New Password</label>
                  <div className="relative">
                    <Lock className="w-4.5 h-4.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full h-12 pl-10 pr-11 rounded-[0.75rem] border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {newPassword && (
                    <div className="mt-2 space-y-1">
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((level) => (
                          <div
                            key={level}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= level ? strength.color.split(' ')[0] : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <p className={`text-[11px] font-semibold ${strength.color.split(' ')[1]}`}>
                        Password strength: {strength.label}
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Confirm New Password</label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full h-12 px-3.5 rounded-[0.75rem] border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-12 rounded-[0.75rem] bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] hover:from-[#5b21b6] hover:to-[#6d28d9] text-white font-bold text-sm shadow-md shadow-purple-600/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition"
                >
                  {submitting ? (
                    <span className="w-5 h-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                  ) : (
                    <>
                      <span>Save New Password</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            </>
          )}
        </div>
      </main>

      <footer className="w-full max-w-md mx-auto flex items-center justify-center gap-2 text-xs text-slate-500">
        <ShieldCheck className="w-4 h-4 text-[#6d28d9]" />
        <span>Encrypted ByteMed Account Recovery</span>
      </footer>
    </div>
  );
};

export default ResetPassword;
