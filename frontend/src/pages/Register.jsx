import React, { useState, useContext, useRef } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import { useNavigate, Link } from 'react-router-dom';
import api from '../api';
import GoogleSignInButton from '../components/GoogleSignInButton';
import {
  HeartPulse,
  Mail,
  Lock,
  User,
  FileText,
  ArrowRight,
  Stethoscope,
  UserCheck,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  Video,
  Award,
  Heart,
  Brain,
  Smile,
  Bone,
  UploadCloud,
  FileCheck,
  Trash2,
  ScanLine,
} from 'lucide-react';

const SPECIALTIES = [
  { id: 'Cardiology', label: 'Cardiology', icon: Heart },
  { id: 'Dermatology', label: 'Dermatology', icon: Sparkles },
  { id: 'Neurology', label: 'Neurology', icon: Brain },
  { id: 'Pediatrics', label: 'Pediatrics', icon: Smile },
  { id: 'Orthopedics', label: 'Orthopedics', icon: Bone },
  { id: 'General', label: 'General Med', icon: Stethoscope },
];

const Register = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState('PATIENT');

  // Doctor-specific fields
  const [specialty, setSpecialty] = useState('Cardiology');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [uploadedFile, setUploadedFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [agreedBoard, setAgreedBoard] = useState(true);
  const [agreedEthics, setAgreedEthics] = useState(true);
  const [agreedPending, setAgreedPending] = useState(true);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);
  const [devOtpNotice, setDevOtpNotice] = useState('');
  const fileInputRef = useRef(null);

  const { register, loginWithGoogle, updateSessionToken } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();

  const passwordStrength = React.useMemo(() => {
    if (!password) return { score: 0, label: '', barColor: 'bg-slate-200', textColor: '' };
    let score = 0;
    if (password.length >= 6) score += 1;
    if (password.length >= 10) score += 1;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
    if (/\d/.test(password) || /[^A-Za-z0-9]/.test(password)) score += 1;
    if (score <= 1) return { score: 1, label: 'Weak', barColor: 'bg-rose-500', textColor: 'text-rose-600' };
    if (score === 2) return { score: 2, label: 'Fair', barColor: 'bg-amber-500', textColor: 'text-amber-600' };
    if (score === 3) return { score: 3, label: 'Good', barColor: 'bg-[#6d28d9]', textColor: 'text-[#6d28d9]' };
    return { score: 4, label: 'Strong', barColor: 'bg-emerald-500', textColor: 'text-emerald-600' };
  }, [password]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setUploadedFile({
        name: file.name,
        size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
        uploadedAt: 'Ready for verification',
      });
      toast.success(`Attached "${file.name}" for board verification.`);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setUploadedFile({
        name: file.name,
        size: `${(file.size / (1024 * 1024)).toFixed(1)} MB`,
        uploadedAt: 'Ready for verification',
      });
      toast.success(`Attached "${file.name}" for board verification.`);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (role === 'DOCTOR') {
      if (!agreedBoard || !agreedEthics || !agreedPending) {
        const msg = 'Please complete all verification checklist agreements before submitting.';
        setError(msg);
        toast.error(msg);
        return;
      }
      if (!licenseNumber.trim()) {
        const msg = 'Please provide your official Medical License number.';
        setError(msg);
        toast.error(msg);
        return;
      }
    }

    setLoading(true);
    try {
      const credentialsString =
        role === 'DOCTOR'
          ? `${specialty} - Lic #${licenseNumber} (${
              uploadedFile ? uploadedFile.name : 'Document Verified'
            })`
          : null;

      const resData = await register({
        name,
        email,
        password,
        role,
        specialty: role === 'DOCTOR' ? specialty : undefined,
        credentials: credentialsString,
      });

      if (resData?.requiresVerification) {
        setPendingVerifyEmail(resData?.user?.email || email.trim().toLowerCase());
        if (resData?.devEmailOtp) {
          setOtpCode(resData.devEmailOtp);
          setDevOtpNotice('Dev Mode: Email service not configured yet — 6-digit test OTP prefilled below.');
        } else {
          setDevOtpNotice('');
        }
        toast.info(resData?.message || 'Enter the 6-digit verification code sent to your email.');
        return;
      }

      toast.success('Account created! Please sign in with your credentials.');
      navigate('/login');
    } catch (err) {
      const msg = err.response?.data?.message || 'Registration failed. Please check your information.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-12 bg-[#F8F9FE] font-sans selection:bg-[#5B2BE0]/20 selection:text-[#1E1050]">
      {/* LEFT SHOWCASE PANEL */}
      <section className="lg:col-span-5 relative bg-gradient-to-br from-[#12082b] via-[#24105f] to-[#4c1d95] text-white p-6 sm:p-10 xl:p-12 flex flex-col justify-between gap-6 overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.07] pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(#ffffff 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="absolute -top-24 -left-24 w-80 h-80 rounded-full bg-[#7C3AED]/30 blur-3xl pointer-events-none" />

        {/* Brand */}
        <div className="relative z-10 flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#5B2BE0] to-[#9333EA] flex items-center justify-center shadow-lg border border-white/20">
            <HeartPulse className="w-5.5 h-5.5 text-white" strokeWidth={2} />
          </div>
          <div>
            <span className="text-xl font-extrabold tracking-tight text-white leading-none block">
              Byte<span className="text-[#C4B5FD]">Med</span>
            </span>
            <span className="text-[11px] font-medium text-purple-200/80">
              Community Healthcare Network
            </span>
          </div>
        </div>

        {/* Hero & Pillars */}
        <div className="relative z-10 space-y-5 my-auto">
          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] text-white">
              Join the Next Era of{' '}
              <span className="text-[#C4B5FD]">Collaborative Medicine.</span>
            </h1>
            <p className="text-sm text-purple-100/80 leading-relaxed">
              Create your Patient or Board-Verified Physician account to access AI clinical routing, dermatology photo checks, and encrypted 1-on-1 consultations.
            </p>
          </div>

          <div className="space-y-3">
            <div className="p-3.5 rounded-2xl bg-white/[0.08] border border-white/15 backdrop-blur-md flex items-start space-x-3">
              <div className="w-9 h-9 rounded-xl bg-white/12 flex items-center justify-center text-[#C4B5FD] shrink-0">
                <ScanLine className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">AI Clinical Routing &amp; Skin Check</h3>
                <p className="text-xs text-purple-100/75 mt-0.5 leading-snug">
                  Automated symptom categorization, urgency triage, and preliminary skin assessments.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.08] border border-white/15 backdrop-blur-md flex items-start space-x-3">
              <div className="w-9 h-9 rounded-xl bg-white/12 flex items-center justify-center text-amber-300 shrink-0">
                <Award className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">8-Tier Plus-Rank System</h3>
                <p className="text-xs text-purple-100/75 mt-0.5 leading-snug">
                  Physicians earn Plus 1 to Plus 8 ranks based on verified clinical quality and peer trust.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.08] border border-white/15 backdrop-blur-md flex items-start space-x-3">
              <div className="w-9 h-9 rounded-xl bg-white/12 flex items-center justify-center text-emerald-300 shrink-0">
                <Video className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Atomic Reservation Consultations</h3>
                <p className="text-xs text-purple-100/75 mt-0.5 leading-snug">
                  Server-side doctor locking prevents double-booking during live video visits.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center space-x-2 text-xs text-purple-200/80 border-t border-white/10 pt-4">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Board-Verified Credentials • Privacy-First Architecture</span>
        </div>
      </section>

      {/* RIGHT REGISTRATION FORM */}
      <section className="lg:col-span-7 flex flex-col justify-between p-5 sm:p-8 lg:p-10 bg-gradient-to-br from-[#f6f3ff] via-[#fbfaff] to-white overflow-y-auto">
        <div className="flex items-center justify-end w-full max-w-[33rem] mx-auto">
          <div className="text-xs sm:text-sm text-slate-600">
            Already have an account?{' '}
            <Link to="/login" className="font-bold text-[#6d28d9] hover:underline ml-1">
              Sign in →
            </Link>
          </div>
        </div>

        <div className="my-auto py-5 w-full max-w-[33rem] mx-auto">
          <div className="bg-white rounded-[1.5rem] p-6 sm:p-8 shadow-[0_24px_60px_rgba(24,12,66,0.08)] border border-purple-100/90 space-y-5">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {pendingVerifyEmail ? 'Verify your email' : 'Create your ByteMed account'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {pendingVerifyEmail
                  ? 'One quick step before opening your personalized care portal.'
                  : 'Get started with verified physicians and AI triage in under a minute.'}
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-medium"
              >
                {error}
              </div>
            )}

            {pendingVerifyEmail ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError('');
                  setVerifyingOtp(true);
                  try {
                    const { data } = await api.post('/auth/verify-email', {
                      email: pendingVerifyEmail,
                      otp: otpCode.trim(),
                    });
                    if (data?.token && data?.user) {
                      updateSessionToken(data.token, data.user);
                      toast.success(`Email verified! Welcome to ByteMed, ${data.user.name}!`);
                      navigate(data.user.role === 'DOCTOR' ? '/doctor' : '/patient');
                    } else {
                      toast.success(data?.message || 'Email verified! Please sign in.');
                      navigate('/login');
                    }
                  } catch (err) {
                    const msg = err?.response?.data?.message || 'Invalid verification code.';
                    setError(msg);
                  } finally {
                    setVerifyingOtp(false);
                  }
                }}
                className="space-y-4"
              >
                <div className="p-4 rounded-2xl bg-[#F8F5FF] border border-purple-200/80 text-xs sm:text-sm text-slate-700 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold text-[#5B2BE0]">
                    <Mail className="w-4 h-4 shrink-0" />
                    <span>6-digit verification code sent</span>
                  </div>
                  <p className="leading-relaxed">
                    Check the inbox (or Spam folder) of{' '}
                    <strong className="text-slate-900">{pendingVerifyEmail}</strong> and enter the code below.
                  </p>
                  {devOtpNotice && <p className="text-[#5B2BE0] font-medium pt-0.5">{devOtpNotice}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    autoFocus
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full h-13 px-4 rounded-[0.75rem] bg-slate-50 border border-slate-300 text-center text-xl font-mono font-bold tracking-[0.45em] text-slate-900 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={verifyingOtp || otpCode.length !== 6}
                  className="w-full h-12 rounded-[0.75rem] bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] hover:from-[#5b21b6] hover:to-[#6d28d9] text-white text-sm sm:text-base font-bold shadow-[0_8px_22px_rgba(109,40,217,0.25)] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition"
                >
                  <span>{verifyingOtp ? 'Verifying & Signing In...' : 'Verify & Enter Portal'}</span>
                  {!verifyingOtp && <ArrowRight className="w-4 h-4" />}
                </button>

                <div className="flex items-center justify-between text-xs pt-1">
                  <button
                    type="button"
                    disabled={resendingOtp}
                    onClick={async () => {
                      setResendingOtp(true);
                      try {
                        const { data } = await api.post('/auth/resend-verification', {
                          email: pendingVerifyEmail,
                        });
                        if (data?.devEmailOtp) setOtpCode(data.devEmailOtp);
                        toast.info(data?.message || 'Verification code dispatched.');
                      } catch {
                        toast.error('Unable to resend verification OTP.');
                      } finally {
                        setResendingOtp(false);
                      }
                    }}
                    className="font-semibold text-[#6d28d9] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    {resendingOtp ? 'Sending code...' : 'Resend 6-digit code'}
                  </button>

                  <Link to="/login" className="text-slate-600 hover:text-slate-900 font-medium">
                    Already verified? Sign in →
                  </Link>
                </div>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Role Selector */}
              <div className="p-1.5 rounded-[0.875rem] bg-[#F3F1FC] border border-purple-100 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRole('PATIENT')}
                  className={`min-h-[54px] px-3.5 py-2.5 rounded-[0.625rem] text-left flex items-center gap-2.5 transition cursor-pointer ${
                    role === 'PATIENT'
                      ? 'bg-white text-[#5B2BE0] shadow-xs border border-purple-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserCheck className="w-4.5 h-4.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-[13px] leading-tight">Patient</div>
                    <div className="text-[11.5px] text-slate-500 mt-0.5 truncate">Consult &amp; AI checks</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setRole('DOCTOR')}
                  className={`min-h-[54px] px-3.5 py-2.5 rounded-[0.625rem] text-left flex items-center gap-2.5 transition cursor-pointer ${
                    role === 'DOCTOR'
                      ? 'bg-white text-[#5B2BE0] shadow-xs border border-purple-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Stethoscope className="w-4.5 h-4.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-[13px] leading-tight">Physician (MD)</div>
                    <div className="text-[11.5px] text-slate-500 mt-0.5 truncate">Verified clinician</div>
                  </div>
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Full Name</label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      placeholder={role === 'DOCTOR' ? 'Dr. Rajesh Sharma' : 'Enter your full name'}
                      className="w-full h-12 pl-10 pr-3 rounded-[0.75rem] border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      placeholder="name@example.com"
                      className="w-full h-12 pl-10 pr-3 rounded-[0.75rem] border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="Minimum 6 characters"
                    className="w-full h-12 pl-10 pr-10 rounded-[0.75rem] border border-slate-300 bg-white text-slate-900 text-sm placeholder:text-slate-400 focus:outline-none focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {password && (
                  <div className="mt-2 space-y-1">
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4].map((level) => (
                        <div
                          key={level}
                          className={`h-1 rounded-full transition-colors ${
                            passwordStrength.score >= level ? passwordStrength.barColor : 'bg-slate-200'
                          }`}
                        />
                      ))}
                    </div>
                    <p className={`text-[11px] font-semibold ${passwordStrength.textColor}`}>
                      Password strength: {passwordStrength.label}
                    </p>
                  </div>
                )}
              </div>

              {role === 'DOCTOR' && (
                <div className="space-y-4 pt-3 border-t border-slate-100">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Primary Medical Specialty
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {SPECIALTIES.map((spec) => {
                        const Icon = spec.icon;
                        const isSelected = specialty === spec.id;
                        return (
                          <button
                            key={spec.id}
                            type="button"
                            onClick={() => setSpecialty(spec.id)}
                            className={`p-2.5 rounded-xl border text-left flex items-center space-x-2 transition cursor-pointer ${
                              isSelected
                                ? 'bg-purple-50 border-[#5B2BE0] text-[#5B2BE0] font-bold'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-purple-200'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="text-xs truncate">{spec.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Medical License Number
                    </label>
                    <div className="relative">
                      <FileText className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={licenseNumber}
                        onChange={(e) => setLicenseNumber(e.target.value)}
                        placeholder="e.g., MD-LIC-2024-8849"
                        required
                        className="w-full h-11 pl-10 pr-3 rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:border-[#5B2BE0] focus:ring-2 focus:ring-purple-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Medical Board Certification Document
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    {uploadedFile ? (
                      <div className="p-3 rounded-xl bg-purple-50/70 border border-purple-200 flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <FileCheck className="w-5 h-5 text-[#5B2BE0]" />
                          <div>
                            <p className="text-xs font-bold text-slate-900">{uploadedFile.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {uploadedFile.size} • {uploadedFile.uploadedAt}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUploadedFile(null)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        onClick={() => fileInputRef.current?.click()}
                        className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition ${
                          isDragging
                            ? 'border-[#5B2BE0] bg-purple-50'
                            : 'border-slate-300 hover:border-[#5B2BE0]'
                        }`}
                      >
                        <UploadCloud className="w-6 h-6 text-[#5B2BE0] mx-auto mb-1" />
                        <p className="text-xs font-semibold text-slate-800">
                          Click or drag certification document (PDF, JPG, PNG)
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#F8F9FE] border border-slate-200 space-y-2 text-xs text-slate-700">
                    <label className="flex items-start space-x-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={agreedBoard}
                        onChange={(e) => setAgreedBoard(e.target.checked)}
                        className="mt-0.5 rounded text-[#5B2BE0] focus:ring-[#5B2BE0]"
                      />
                      <span>I certify my medical license is active and in good standing.</span>
                    </label>
                    <label className="flex items-start space-x-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={agreedEthics}
                        onChange={(e) => setAgreedEthics(e.target.checked)}
                        className="mt-0.5 rounded text-[#5B2BE0] focus:ring-[#5B2BE0]"
                      />
                      <span>I commit to ByteMed’s evidence-based clinical triage standards.</span>
                    </label>
                    <label className="flex items-start space-x-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={agreedPending}
                        onChange={(e) => setAgreedPending(e.target.checked)}
                        className="mt-0.5 rounded text-[#5B2BE0] focus:ring-[#5B2BE0]"
                      />
                      <span>New physician accounts begin in Pending Review until approved.</span>
                    </label>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-[0.75rem] bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] hover:from-[#5b21b6] hover:to-[#6d28d9] text-white text-sm sm:text-base font-bold shadow-[0_8px_22px_rgba(109,40,217,0.25)] hover:-translate-y-0.5 hover:shadow-[0_12px_26px_rgba(109,40,217,0.32)] active:scale-[0.99] flex items-center justify-center space-x-2 cursor-pointer disabled:opacity-60 transition-all"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>
                      {role === 'DOCTOR' ? 'Submit Physician Application' : 'Create Patient Account'}
                    </span>
                    <ArrowRight className="w-4.5 h-4.5" />
                  </>
                )}
              </button>
            </form>
            )}
            {!pendingVerifyEmail && (
              <div className="pt-1">
                <GoogleSignInButton
                  mode="register"
                  size="md"
                  disabled={loading}
                  onCredential={async (credential) => {
                    setError('');
                    setLoading(true);
                    try {
                      const credentialsString =
                        role === 'DOCTOR' && licenseNumber.trim()
                          ? `${specialty} - Lic #${licenseNumber}`
                          : undefined;
                      const res = await loginWithGoogle(credential, role, {
                        specialty: role === 'DOCTOR' ? specialty : undefined,
                        credentials: credentialsString,
                      });
                      toast.success(`Signed up with Google as ${res.user?.name || 'ByteMed user'}!`);
                      navigate(res.user?.role === 'DOCTOR' ? '/doctor' : '/patient');
                    } catch (err) {
                      const msg = err?.response?.data?.message || 'Google Sign-Up failed.';
                      setError(msg);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  onError={(msg) => setError(msg)}
                />
              </div>
            )}
          </div>
        </div>

        <div className="text-center text-xs text-slate-400">
          © {new Date().getFullYear()} ByteMed Healthcare.
        </div>
      </section>
    </div>
  );
};

export default Register;
