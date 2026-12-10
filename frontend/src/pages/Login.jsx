import React, { useState, useContext } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import {
  HeartPulse,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  Share2,
  Video,
  BarChart3,
  User,
  Users,
  ArrowRight,
  Stethoscope,
  AlertCircle,
  Check,
  ChevronDown,
} from 'lucide-react';
import doctorImg from '../assets/doctor.webp';
import { DEMO_ACCOUNTS, DEMO_MODE_ENABLED } from '../utils/demoAccounts';
import api from '../api';
import { Modal } from '../components/ui';
import GoogleSignInButton from '../components/GoogleSignInButton';

const FEATURES = [
  {
    title: 'AI Clinical Routing',
    desc: 'Smart symptom categorization & skin photo triage.',
    icon: Share2,
  },
  {
    title: 'Verified Physicians',
    desc: 'Licensed physicians provide reliable clinical guidance.',
    icon: ShieldCheck,
  },
  {
    title: 'Live Consultations',
    desc: 'On-demand 1-on-1 HD video consultations with doctors.',
    icon: Video,
  },
  {
    title: 'Plus-Rank System',
    desc: 'Recognizes valuable community contributions (Plus 1–8).',
    icon: BarChart3,
  },
];

const Login = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialResetToken = searchParams.get('resetToken') || '';
  const initialResetEmail = searchParams.get('email') || '';

  const [role, setRole] = useState('PATIENT'); // 'PATIENT' | 'DOCTOR'
  const [email, setEmail] = useState(initialResetEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(Boolean(initialResetToken));
  const [resetEmail, setResetEmail] = useState(initialResetEmail);
  const [resetStep, setResetStep] = useState(initialResetToken ? 'confirm' : 'request'); // 'request' | 'confirm'
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetConfirmPass, setResetConfirmPass] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyOtpModalEmail, setVerifyOtpModalEmail] = useState('');
  const [verifyOtpInput, setVerifyOtpInput] = useState('');
  const [verifyOtpBusy, setVerifyOtpBusy] = useState(false);

  const { login, loginWithGoogle, updateSessionToken } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();

  const navigateByRole = (loggedUser) => {
    if (loggedUser.role === 'ADMIN' || loggedUser.role === 'MODERATOR') {
      navigate('/admin');
    } else if (loggedUser.role === 'DOCTOR') {
      navigate('/doctor');
    } else {
      navigate('/patient');
    }
  };

  const handleGoogleLogin = async (credential) => {
    setError('');
    setErrorCode('');
    setLoading(true);
    try {
      const res = await loginWithGoogle(credential, role);
      const u = res.user;
      toast.success(`Signed in with Google as ${u.role === 'DOCTOR' ? 'Dr. ' : ''}${u.name}!`);
      navigateByRole(u);
    } catch (err) {
      const msg = err.response?.data?.message || 'Google Sign-In failed. Please try again.';
      setError(msg);
      setErrorCode(err.response?.data?.code || '');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setErrorCode('');

    if (!email.trim() || !password.trim()) {
      setError('Please provide both email and password.');
      return;
    }

    setLoading(true);
    try {
      const user = await login(email.trim(), password.trim(), role);
      toast.success(`Welcome back, ${user.role === 'DOCTOR' ? 'Dr. ' : ''}${user.name}!`);
      navigateByRole(user);
    } catch (err) {
      const respData = err.response?.data;
      if (err.response?.status === 403 && respData?.requiresEmailVerification) {
        setVerifyOtpModalEmail(respData.email || email.trim().toLowerCase());
        setVerifyOtpInput('');
      }
      const msg = respData?.message || 'Invalid email or password. Please try again.';
      setError(msg);
      setErrorCode(respData?.code || '');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoFill = (acc) => {
    setEmail(acc.email);
    setPassword(acc.password);
    setRole(acc.role === 'ADMIN' ? 'PATIENT' : acc.role);
    setError('');
    toast.info(`Filled credentials for ${acc.loginLabel || acc.label}`);
  };

  return (
    <div
      className="w-full min-h-[100dvh] overflow-x-hidden relative flex flex-col font-sans tracking-normal selection:bg-[#6D3BEB]/25 selection:text-white"
      style={{
        letterSpacing: '0',
        wordSpacing: 'normal',
        background: 'linear-gradient(180deg, #f6f3ff 0%, #ffffff 100%)',
      }}
    >
      {/* =========================================================================
          1. FULL-BLEED BACKGROUND STAGE (Touches all 4 viewport edges up to 3440px+)
         ========================================================================= */}
      <div className="hidden lg:block absolute inset-0 pointer-events-none select-none overflow-hidden z-0">
        {/* Deep Navy-to-Purple Base Backdrop */}
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(135deg, #12082b 0%, #24105f 52%, #4c1d95 100%)',
          }}
        />

        {/* Subtle Slow-Floating Radial Glow Orbs on Dark Left Canvas */}
        <div
          className="bm-animate-float-slow absolute -top-32 -left-24 w-[38rem] h-[38rem] rounded-full blur-[95px] opacity-25"
          style={{
            background: 'radial-gradient(circle, #8b5cf6 0%, transparent 70%)',
          }}
        />
        <div
          className="bm-animate-float-slow-alt absolute top-[45%] left-[10%] w-[32rem] h-[32rem] rounded-full blur-[100px] opacity-20"
          style={{
            background: 'radial-gradient(circle, #6d28d9 0%, transparent 72%)',
          }}
        />
        <div
          className="bm-animate-float-slow absolute -bottom-28 left-[28%] w-[30rem] h-[30rem] rounded-full blur-[95px] opacity-20"
          style={{
            background: 'radial-gradient(circle, #a78bfa 0%, transparent 72%)',
          }}
        />

        {/* Full-Height SVG Curve framing Hero Doctor + Light Right Stage */}
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 1600 900"
          fill="none"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="bmSwooshGrad" x1="1120" y1="-40" x2="760" y2="940" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.92" />
              <stop offset="50%" stopColor="#a78bfa" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#c4b5fd" stopOpacity="0.9" />
            </linearGradient>

            <linearGradient id="bmRightBgGrad" x1="840" y1="0" x2="1600" y2="900" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#f6f3ff" />
              <stop offset="50%" stopColor="#fbfaff" />
              <stop offset="100%" stopColor="#ffffff" />
            </linearGradient>

            <radialGradient id="bmCardHaloGrad" cx="84%" cy="52%" r="32%">
              <stop offset="0%" stopColor="#ddd6fe" stopOpacity="0.68" />
              <stop offset="55%" stopColor="#ede9fe" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="bmTopRightHalo" cx="94%" cy="8%" r="28%">
              <stop offset="0%" stopColor="#e9d5ff" stopOpacity="0.55" />
              <stop offset="65%" stopColor="#f3e8ff" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>

            <pattern id="bmRightDotGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.25" fill="rgba(109, 40, 217, 0.075)" />
            </pattern>
          </defs>

          {/* Graceful Sweeping C-Arc around Left Side of Doctor Portrait */}
          <path
            d="M 1140 -60 C 805 210, 745 535, 825 960"
            stroke="url(#bmSwooshGrad)"
            strokeWidth="185"
            strokeLinecap="round"
          />

          {/* Light Gradient Right Canvas */}
          <path
            d="M 1185 -25 C 855 220, 795 540, 878 930 L 1600 930 L 1600 -25 Z"
            fill="url(#bmRightBgGrad)"
          />

          {/* Faint Dot-Grid + 2 Soft Radial Purple Glows on Right Stage */}
          <path
            d="M 1185 -25 C 855 220, 795 540, 878 930 L 1600 930 L 1600 -25 Z"
            fill="url(#bmRightDotGrid)"
          />
          <rect x="820" y="0" width="780" height="900" fill="url(#bmCardHaloGrad)" />
          <rect x="900" y="0" width="700" height="550" fill="url(#bmTopRightHalo)" />
        </svg>
      </div>

      {/* =========================================================================
          2. FULL-WIDTH INNER STAGE (max-w 2400px, balanced fluid side padding)
         ========================================================================= */}
      <div className="relative z-10 w-full max-w-[2400px] mx-auto px-[clamp(20px,4.5vw,120px)] flex-1 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto] min-h-[100dvh]">
        {/* -----------------------------------------------------------------------
            HERO DOCTOR STAGE (>=1280px: Anchored to absolute bottom=0, positioned cleanly
            around 54% viewport so left elbow stays clear of Col 1 text)
           ----------------------------------------------------------------------- */}
        <div
          className="hidden xl:block absolute bottom-0 left-[54%] -translate-x-1/2 w-[min(44vw,66rem)] h-full pointer-events-none select-none z-10 overflow-visible"
          aria-hidden="true"
        >
          {/* Decorative Aura, Concentric Rings & Masked Dot-Grid Behind Doctor */}
          <div className="absolute bottom-[6%] left-1/2 -translate-x-1/2 w-[min(40vw,52rem)] h-[min(40vw,52rem)] flex items-center justify-center">
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'radial-gradient(rgba(255, 255, 255, 0.45) 1.25px, transparent 1.25px)',
                backgroundSize: '22px 22px',
                maskImage: 'radial-gradient(circle, black 12%, transparent 66%)',
                WebkitMaskImage: 'radial-gradient(circle, black 12%, transparent 66%)',
              }}
            />

            <div
              className="w-[82%] h-[82%] rounded-full blur-3xl opacity-85"
              style={{
                background:
                  'radial-gradient(circle, rgba(237,233,254,0.58) 0%, rgba(167,139,250,0.22) 50%, transparent 72%)',
              }}
            />

            <div className="absolute w-[64%] h-[64%] rounded-full border border-white/[0.08]" />
            <div className="absolute w-[84%] h-[84%] rounded-full border border-white/[0.06]" />
          </div>

          {/* Hero Physician Image (Runs cleanly to viewport bottom=0, explicit CSS height in index.css) */}
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 flex items-end justify-center">
            <img
              src={doctorImg}
              alt="Smiling ByteMed physician wearing a white coat and stethoscope"
              width={700}
              height={1004}
              loading="eager"
              fetchPriority="high"
              decoding="sync"
              className="bm-animate-fade-in bm-hero-doctor w-auto max-w-none object-contain object-bottom"
              style={{
                animationDelay: '0ms',
                filter: 'drop-shadow(0 30px 60px rgba(20, 8, 60, 0.42))',
              }}
            />
          </div>
        </div>

        {/* Soft Bottom Gradient Scrim Under Left Footer Text (Above Doctor z-10, Below Footer z-30) */}
        <div
          className="hidden lg:block pointer-events-none fixed inset-x-0 bottom-0 h-[4.5rem] z-20"
          style={{
            background:
              'linear-gradient(to top, rgba(18, 8, 43, 0.72) 0%, rgba(18, 8, 43, 0.25) 55%, transparent 100%)',
            maskImage: 'linear-gradient(to right, black 0%, black 52%, transparent 66%)',
            WebkitMaskImage: 'linear-gradient(to right, black 0%, black 52%, transparent 66%)',
          }}
          aria-hidden="true"
        />

        {/* -----------------------------------------------------------------------
            ROW 1: HEADER ROW (Logo only on Desktop; Compact Logo+Pill on <1024px)
           ----------------------------------------------------------------------- */}
        <header
          className="bm-login-header bm-animate-enter relative z-20 -mx-[clamp(20px,4.5vw,120px)] px-[clamp(20px,4.5vw,120px)] py-[0.875rem] lg:mx-0 lg:px-0 lg:pt-[clamp(20px,2.2vw,44px)] lg:pb-[0.375rem] bg-gradient-to-r from-[#12082b] via-[#24105f] to-[#4c1d95] lg:bg-none flex flex-wrap items-center justify-between lg:justify-start gap-[0.75rem] min-w-0"
          style={{ animationDelay: '0ms' }}
        >
          <div className="flex items-center gap-[0.75rem]">
            <div className="w-[2.75rem] h-[2.75rem] xl:w-[3rem] xl:h-[3rem] rounded-[0.875rem] bg-gradient-to-tr from-[#6d28d9] to-[#9333ea] flex items-center justify-center shadow-lg shadow-purple-950/50 border border-white/25 shrink-0">
              <HeartPulse className="w-[1.5rem] h-[1.5rem] text-white" strokeWidth={2.2} />
            </div>
            <span className="text-[1.5rem] xl:text-[1.85rem] font-extrabold leading-none tracking-[-0.015em]">
              <span className="text-white">Byte</span>
              <span className="text-[#DDD6FE]">Med</span>
            </span>
          </div>

          <div className="inline-flex lg:hidden items-center gap-[0.5rem] px-[0.75rem] py-[0.375rem] rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[0.8125rem] sm:text-[0.875rem] font-medium text-white/95">
            <Users className="w-[0.9375rem] h-[0.9375rem] text-[#DDD6FE] shrink-0" strokeWidth={1.8} />
            <span>Community Healthcare Platform</span>
          </div>
        </header>

        {/* -----------------------------------------------------------------------
            ROW 2: MAIN ROW
            - >=1280px: minmax(0,1.2fr) minmax(0,1fr) minmax(0,0.95fr)
            - 1024-1279px: 2 columns (text + card), smaller doctor at bottom-right of left col
            - <1024px: single centered card column
           ----------------------------------------------------------------------- */}
        <main className="bm-login-main relative z-20 grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.95fr)] gap-x-[clamp(24px,2.5vw,64px)] items-center py-[clamp(8px,1.4vh,24px)] min-w-0 min-h-0">
          {/* COLUMN 1: TEXT ZONE (Shares exact left x-position with header & footer) */}
          <div className="hidden lg:flex flex-col justify-between xl:justify-center justify-self-start w-full min-w-0 z-20">
            <div className="space-y-[clamp(14px,1.5vw,28px)]">
              {/* Eyebrow Pill Directly Above Headline */}
              <div
                className="bm-animate-enter inline-flex items-center gap-[0.5rem] px-[1rem] py-[0.4rem] rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[0.875rem] xl:text-[0.9375rem] font-medium text-white/95"
                style={{ animationDelay: '30ms' }}
              >
                <Users className="w-[1rem] h-[1rem] text-[#DDD6FE] shrink-0" strokeWidth={1.85} />
                <span>Community Healthcare Platform</span>
              </div>

              {/* Exact 3-Line Desktop Headline + Fluid Description */}
              <div
                className="bm-animate-enter space-y-[clamp(12px,1.2vw,22px)]"
                style={{ animationDelay: '50ms' }}
              >
                <h1 className="bm-hero-headline font-extrabold text-white leading-[1.1] tracking-[-0.02em] [text-wrap:balance] xl:[text-wrap:initial] lg:[font-size:clamp(2rem,2.6vw,2.6rem)] xl:[font-size:clamp(2.15rem,2.85vw,4.75rem)]">
                  <span className="block xl:whitespace-nowrap">Collaborative Care,</span>
                  <span className="block xl:whitespace-nowrap">Powered by Doctors</span>
                  <span className="block xl:whitespace-nowrap text-[#DDD6FE]">
                    &amp; Intelligent Triage.
                  </span>
                </h1>

                <p className="bm-hero-desc text-[clamp(1rem,1.1vw,1.45rem)] leading-[1.55] text-white/[0.82] max-w-[38ch] mt-[1rem]">
                  Describe your symptoms, get verified medical guidance, or consult a doctor live — all in one place.
                </p>
              </div>

              {/* Vertical Feature List (max-w kept safely inside Col 1 clear of doctor coat) */}
              <ul className="bm-features-list flex flex-col gap-[clamp(14px,1.35vw,28px)] max-w-[36rem]">
                {FEATURES.map((item, idx) => {
                  const IconComp = item.icon;
                  return (
                    <li
                      key={idx}
                      className="bm-animate-enter group flex items-center gap-[1rem] transition-transform duration-200 ease-out hover:translate-x-1"
                      style={{ animationDelay: `${70 + idx * 30}ms` }}
                    >
                      <div className="bm-feature-tile w-[clamp(50px,3vw,70px)] h-[clamp(50px,3vw,70px)] rounded-[1rem] bg-white/10 backdrop-blur-md border border-white/15 flex items-center justify-center shrink-0 transition-colors duration-200 group-hover:bg-white/20 group-hover:border-white/30">
                        <IconComp className="w-[1.45rem] h-[1.45rem] text-[#EDE9FE]" strokeWidth={1.85} />
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-[clamp(1.0625rem,1.08vw,1.35rem)] font-semibold text-white leading-snug">
                          {item.title}
                        </h2>
                        <p className="hidden xl:block text-[clamp(0.9375rem,0.92vw,1.12rem)] text-white/78 leading-snug mt-[0.125rem] max-w-[32ch]">
                          {item.desc}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Compact Doctor at bottom of Left Zone strictly for 1024-1279px */}
            <div className="hidden lg:flex xl:hidden items-end justify-end h-[11.5rem] mt-[0.5rem] overflow-hidden pointer-events-none select-none">
              <img
                src={doctorImg}
                alt="Smiling ByteMed physician wearing a white coat and stethoscope"
                width={700}
                height={1004}
                loading="eager"
                fetchPriority="high"
                decoding="sync"
                className="bm-animate-fade-in h-full w-auto object-contain object-bottom"
                style={{
                  animationDelay: '0ms',
                  filter: 'drop-shadow(0 18px 36px rgba(20, 8, 60, 0.45))',
                }}
              />
            </div>
          </div>

          {/* COLUMN 2: SPACER COLUMN FOR ABSOLUTE HERO DOCTOR (>=1280px) */}
          <div className="hidden xl:block min-w-0 pointer-events-none" aria-hidden="true" />

          {/* COLUMN 3: CARD ZONE (justify-self end -> shares exact right edge with footer) */}
          <div className="relative z-20 w-full md:max-w-[32.5rem] lg:w-[min(100%,clamp(26rem,26vw,44rem))] lg:max-w-none justify-self-center lg:justify-self-end flex flex-col items-center lg:items-end justify-center py-[1.25rem] md:py-[1.5rem] lg:py-0 min-w-0">
            <div
              className="bm-animate-enter w-full min-w-0"
              style={{ animationDelay: '60ms' }}
            >
              <div
                className={`bm-login-card bg-white rounded-[1.5rem] p-[1.25rem] sm:p-[1.5rem] md:p-[clamp(1.75rem,2.1vw,3.25rem)] border border-[rgba(139,92,246,0.16)] shadow-[0_24px_60px_-12px_rgba(76,29,149,0.25)] space-y-[1rem] ${
                  error ? 'bm-animate-shake' : ''
                }`}
              >
                {/* Heading + Subtext (rem scaled) */}
                <div>
                  <h2 className="text-[1.625rem] sm:text-[1.75rem] xl:text-[1.875rem] font-bold text-slate-900 leading-tight tracking-normal">
                    Sign in to ByteMed
                  </h2>
                  <p className="text-[0.9375rem] xl:text-[1rem] text-gray-600 mt-[0.25rem] leading-snug">
                    Access your health portal or physician workspace.
                  </p>
                </div>

                {/* Patient/Doctor Segmented Control (role="tablist", 52px+ scaled in rem) */}
                <div
                  role="tablist"
                  aria-label="Account role"
                  className="bm-login-tabs relative grid grid-cols-2 items-center h-[3.25rem] p-[0.25rem] rounded-[0.75rem] bg-[#F3F0FB] border border-purple-200/70"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-[0.25rem] bottom-[0.25rem] left-[0.25rem] w-[calc(50%-0.25rem)] rounded-[0.5rem] bg-white border border-purple-300 shadow-sm transition-transform duration-200 ease-out pointer-events-none ${
                      role === 'DOCTOR' ? 'translate-x-full' : 'translate-x-0'
                    }`}
                  />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={role === 'PATIENT'}
                    onClick={() => {
                      setRole('PATIENT');
                      setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') {
                        setRole('DOCTOR');
                        setError('');
                      }
                    }}
                    className={`relative z-10 h-full rounded-[0.5rem] text-[0.9375rem] font-semibold flex items-center justify-center gap-[0.5rem] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9] ${
                      role === 'PATIENT'
                        ? 'text-[#6d28d9]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <User className="w-[1.125rem] h-[1.125rem]" strokeWidth={1.9} />
                    <span>Patient</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={role === 'DOCTOR'}
                    onClick={() => {
                      setRole('DOCTOR');
                      setError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft') {
                        setRole('PATIENT');
                        setError('');
                      }
                    }}
                    className={`relative z-10 h-full rounded-[0.5rem] text-[0.9375rem] font-semibold flex items-center justify-center gap-[0.5rem] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9] ${
                      role === 'DOCTOR'
                        ? 'text-[#6d28d9]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Stethoscope className="w-[1.125rem] h-[1.125rem]" strokeWidth={1.9} />
                    <span>Doctor</span>
                  </button>
                </div>

                {/* Error Alert (aria-live) */}
                {error && (
                  <div
                    id="login-error-msg"
                    role="alert"
                    aria-live="polite"
                    className="p-[0.875rem] rounded-[0.75rem] bg-rose-50 border border-rose-300 text-rose-800 text-[0.875rem] font-medium flex items-start gap-[0.625rem]"
                  >
                    <AlertCircle className="w-[1.25rem] h-[1.25rem] text-rose-600 shrink-0 mt-[0.125rem]" strokeWidth={2} />
                    <div className="space-y-1.5 min-w-0">
                      <p>{error}</p>
                      {errorCode === 'GOOGLE_ONLY_ACCOUNT' && (
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(email.trim());
                            setResetStep('request');
                            setResetToken('');
                            setResetOtp('');
                            setResetNewPass('');
                            setResetConfirmPass('');
                            setResetModalOpen(true);
                          }}
                          className="text-xs font-bold text-[#5B2BE0] hover:underline cursor-pointer"
                        >
                          Send password setup email →
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Form */}
                <form onSubmit={handleSubmit} className="bm-login-form space-y-[0.875rem] text-left min-w-0">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-[0.875rem] font-semibold text-slate-700 mb-[0.375rem]"
                    >
                      Email Address
                    </label>
                    <div className="relative">
                      <div
                        className={`absolute inset-y-0 left-0 pl-[0.875rem] flex items-center pointer-events-none transition-colors ${
                          error ? 'text-rose-500' : 'text-slate-500'
                        }`}
                      >
                        <Mail className="w-[1.25rem] h-[1.25rem]" strokeWidth={1.75} />
                      </div>
                      <input
                        id="login-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Enter your email"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'login-error-msg' : undefined}
                        className={`bm-login-input w-full min-w-0 h-[3.375rem] pl-[2.75rem] pr-[1rem] rounded-[0.75rem] border text-[1rem] text-slate-900 placeholder:text-slate-500 transition-colors focus:outline-none ${
                          error
                            ? 'border-rose-500 bg-rose-50/30 hover:border-rose-600 focus:border-rose-600 focus:ring-4 focus:ring-rose-500/15'
                            : 'border-slate-300 bg-white hover:border-purple-300 focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15'
                        }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-[0.875rem] font-semibold text-slate-700 mb-[0.375rem]"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <div
                        className={`absolute inset-y-0 left-0 pl-[0.875rem] flex items-center pointer-events-none transition-colors ${
                          error ? 'text-rose-500' : 'text-slate-500'
                        }`}
                      >
                        <Lock className="w-[1.25rem] h-[1.25rem]" strokeWidth={1.75} />
                      </div>
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'login-error-msg' : undefined}
                        className={`bm-login-input w-full min-w-0 h-[3.375rem] pl-[2.75rem] pr-[3rem] rounded-[0.75rem] border text-[1rem] text-slate-900 placeholder:text-slate-500 transition-colors focus:outline-none ${
                          error
                            ? 'border-rose-500 bg-rose-50/30 hover:border-rose-600 focus:border-rose-600 focus:ring-4 focus:ring-rose-500/15'
                            : 'border-slate-300 bg-white hover:border-purple-300 focus:border-[#6d28d9] focus:ring-4 focus:ring-[#7c3aed]/15'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-[0.375rem] top-1/2 -translate-y-1/2 w-[2.75rem] h-[2.75rem] rounded-[0.5rem] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9] transition-colors cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-[1.25rem] h-[1.25rem]" /> : <Eye className="w-[1.25rem] h-[1.25rem]" />}
                      </button>
                    </div>
                  </div>

                  {/* Remember Me + Forgot Password (14px+, 44px+ hit targets) */}
                  <div className="flex flex-wrap items-center justify-between gap-[0.5rem] text-[0.875rem] -my-[0.25rem]">
                    <label
                      htmlFor="login-remember"
                      className="min-h-[2.75rem] inline-flex items-center gap-[0.625rem] text-slate-700 cursor-pointer select-none group"
                    >
                      <span className="relative inline-flex items-center justify-center w-[1.125rem] h-[1.125rem] shrink-0">
                        <input
                          id="login-remember"
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="peer sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className="w-[1.125rem] h-[1.125rem] rounded-[0.3125rem] border border-slate-300 bg-white transition-all duration-150 group-hover:border-[#6d28d9] peer-checked:bg-[#6d28d9] peer-checked:border-[#6d28d9] peer-focus-visible:ring-4 peer-focus-visible:ring-[#7c3aed]/20"
                        />
                        <Check
                          aria-hidden="true"
                          className="w-[0.75rem] h-[0.75rem] text-white absolute pointer-events-none scale-0 opacity-0 transition-all duration-150 ease-out peer-checked:scale-100 peer-checked:opacity-100"
                          strokeWidth={3}
                        />
                      </span>
                      <span className="font-medium text-slate-700">Remember me</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email.trim());
                        setResetStep('request');
                        setResetToken('');
                        setResetOtp('');
                        setResetNewPass('');
                        setResetConfirmPass('');
                        setResetModalOpen(true);
                      }}
                      className="min-h-[2.75rem] px-[0.25rem] inline-flex items-center text-[#6d28d9] hover:text-[#4c1d95] hover:underline font-semibold cursor-pointer rounded-[0.5rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9]"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {/* Primary Submit Button (56px+ height scaled in rem) */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="bm-login-submit group w-full h-[3.5rem] rounded-[0.75rem] bg-gradient-to-r from-[#6d28d9] to-[#7c3aed] hover:from-[#5b21b6] hover:to-[#6d28d9] text-white text-[1rem] font-bold shadow-[0_8px_22px_rgba(109,40,217,0.28)] hover:-translate-y-0.5 hover:shadow-[0_14px_28px_rgba(109,40,217,0.36)] active:scale-[0.98] active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6d28d9] transition-all duration-200 flex items-center justify-center gap-[0.5rem] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                  >
                    {loading ? (
                      <div
                        className="w-[1.25rem] h-[1.25rem] border-2 border-white/30 border-t-white rounded-full animate-spin"
                        aria-label="Signing in"
                      />
                    ) : (
                      <>
                        <span>Sign In to ByteMed</span>
                        <ArrowRight className="w-[1.25rem] h-[1.25rem] transition-transform duration-200 group-hover:translate-x-1" />
                      </>
                    )}
                  </button>
                </form>

                <GoogleSignInButton
                  mode="signin"
                  size="lg"
                  disabled={loading}
                  onCredential={handleGoogleLogin}
                  onError={(msg) => {
                    setErrorCode('');
                    setError(msg);
                  }}
                />

                {/* Centered Single Account Link Below Button (15px) */}
                <div className="flex flex-wrap items-center justify-center text-[0.9375rem] text-slate-600 -my-[0.25rem]">
                  <span>New to ByteMed?</span>
                  <Link
                    to="/register"
                    className="ml-[0.25rem] min-h-[2.75rem] px-[0.375rem] inline-flex items-center font-semibold text-[#6d28d9] hover:text-[#4c1d95] hover:underline rounded-[0.5rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9]"
                  >
                    Create account
                  </Link>
                </div>

                {/* Compact Soft-Lavender Trust Note Row */}
                <div className="bm-trust-row bg-[#F4F0FF] rounded-[1rem] px-[1rem] py-[0.75rem] flex items-center gap-[0.75rem] border border-purple-200/70 text-left">
                  <div className="w-[2.25rem] h-[2.25rem] rounded-[0.75rem] bg-purple-600/10 flex items-center justify-center shrink-0 text-[#6d28d9]">
                    <ShieldCheck className="w-[1.25rem] h-[1.25rem]" strokeWidth={1.85} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[0.875rem] font-bold text-slate-900 leading-tight">
                      Trusted • Secure • Privacy First
                    </p>
                    <p className="text-[0.875rem] text-slate-700 mt-[0.125rem] leading-snug">
                      Your health information is always protected.
                    </p>
                  </div>
                </div>
              </div>

              {/* Subtle Collapsible Pill Below Card (~12-16px margin-top, clear of footer, demo/dev only) */}
              {DEMO_MODE_ENABLED && DEMO_ACCOUNTS.length > 0 && (
                <details className="bm-dev-quick mt-[0.875rem] mb-[0.25rem] w-fit mx-auto group rounded-full border border-purple-200/80 bg-white/95 backdrop-blur-xs px-[1rem] shadow-xs text-center">
                  <summary className="list-none min-h-[2.75rem] inline-flex items-center justify-center gap-[0.375rem] text-[0.875rem] font-semibold text-slate-700 hover:text-[#6d28d9] cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9] rounded-full">
                    <span>Dev quick login</span>
                    <ChevronDown className="w-[1rem] h-[1rem] transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <div className="pb-[0.75rem] pt-[0.25rem] flex flex-wrap items-center justify-center gap-[0.5rem] max-w-[26rem]">
                    {DEMO_ACCOUNTS.map((acc, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleDemoFill(acc)}
                        className="min-h-[2.75rem] px-[0.875rem] rounded-full bg-white hover:bg-purple-50 border border-purple-300 text-[#6d28d9] text-[0.875rem] font-semibold transition-colors cursor-pointer shadow-2xs inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6d28d9]"
                      >
                        {acc.loginLabel || acc.label}
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>
        </main>

        {/* -----------------------------------------------------------------------
            ROW 3: DEDICATED FOOTER ROW (Left aligns with Col 1, Right aligns with Card)
           ----------------------------------------------------------------------- */}
        <footer className="bm-login-footer relative z-30 min-h-[2.75rem] py-[0.625rem] grid grid-cols-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.75fr)_minmax(0,1.2fr)] gap-x-[clamp(24px,2.5vw,64px)] items-center gap-y-[0.375rem] min-w-0">
          <div className="justify-self-center lg:justify-self-start flex items-center gap-[0.625rem] text-[0.875rem] xl:text-[0.9375rem] text-slate-700 lg:text-white/95">
            <ShieldCheck className="w-[1.125rem] h-[1.125rem] text-[#6d28d9] lg:text-emerald-300 shrink-0" strokeWidth={2} />
            <span className="font-medium">A trusted and secure healthcare community.</span>
          </div>

          <div className="hidden xl:block" aria-hidden="true" />

          <div className="justify-self-center lg:justify-self-end text-center lg:text-right xl:whitespace-nowrap text-[0.875rem] xl:text-[0.9375rem] font-medium text-slate-600">
            © {new Date().getFullYear()} ByteMed Healthcare. Community-first clinical network.
          </div>
        </footer>
      </div>

      {resetModalOpen && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setResetModalOpen(false)}
          title="Reset Your Password"
          subtitle={
            resetStep === 'request'
              ? 'We will send a 6-digit verification code and reset link to your email'
              : resetToken
              ? `Choose a new password for ${resetEmail || 'your ByteMed account'}`
              : `Enter the 6-digit code sent to ${resetEmail}`
          }
        >
          {resetStep === 'request' ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setResetBusy(true);
                try {
                  const { data } = await api.post('/auth/forgot-password', { email: resetEmail.trim() });
                  toast.info(data?.message || 'Reset instructions sent.');
                  setResetToken('');
                  setResetOtp('');
                  setResetStep('confirm');
                } catch (err) {
                  toast.error(err?.response?.data?.message || 'Unable to process reset request.');
                } finally {
                  setResetBusy(false);
                }
              }}
              className="space-y-3 text-xs sm:text-sm text-slate-800"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Registered Email Address</label>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setResetModalOpen(false)}
                  className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  {resetBusy ? 'Sending Email...' : 'Send Reset Code'}
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (resetNewPass !== resetConfirmPass) {
                  toast.error('Passwords do not match.');
                  return;
                }
                setResetBusy(true);
                try {
                  const payload = resetToken
                    ? { token: resetToken, newPassword: resetNewPass }
                    : { email: resetEmail.trim(), otp: resetOtp.trim(), newPassword: resetNewPass };
                  const { data } = await api.post('/auth/reset-password', payload);
                  toast.success(data?.message || 'Password updated! You can sign in now.');
                  setEmail(resetEmail.trim());
                  setPassword('');
                  setError('');
                  setResetModalOpen(false);
                  if (searchParams.has('resetToken')) {
                    setSearchParams({}, { replace: true });
                  }
                } catch (err) {
                  toast.error(err?.response?.data?.message || 'Invalid or expired reset code.');
                } finally {
                  setResetBusy(false);
                }
              }}
              className="space-y-3 text-xs sm:text-sm text-slate-800"
            >
              {resetToken ? (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                  Secure email reset link verified. Set your new password below.
                </div>
              ) : (
                <>
                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-xs text-[#4c1d95]">
                    Check <strong>{resetEmail}</strong> (Inbox or Spam) for your 6-digit password reset code.
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">6-Digit Reset Code</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-center font-mono text-base tracking-[0.35em] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetNewPass}
                  onChange={(e) => setResetNewPass(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetConfirmPass}
                  onChange={(e) => setResetConfirmPass(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                {!resetToken ? (
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={async () => {
                      setResetBusy(true);
                      try {
                        const { data } = await api.post('/auth/forgot-password', { email: resetEmail.trim() });
                        toast.info(data?.message || 'New reset code sent!');
                      } catch {
                        toast.error('Unable to resend reset code.');
                      } finally {
                        setResetBusy(false);
                      }
                    }}
                    className="text-xs font-semibold text-[#5B2BE0] hover:underline cursor-pointer disabled:opacity-50"
                  >
                    Resend code
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setResetToken('');
                      setResetStep('request');
                    }}
                    className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={resetBusy || (!resetToken && resetOtp.length !== 6)}
                    className="min-h-[38px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                  >
                    {resetBusy ? 'Updating...' : 'Set New Password'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </Modal>
      )}

      {verifyOtpModalEmail && (
        <Modal
          variant="light"
          isOpen={true}
          onClose={() => setVerifyOtpModalEmail('')}
          title="Verify Your Email Address"
          subtitle={`Enter the 6-digit OTP sent to ${verifyOtpModalEmail}`}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setVerifyOtpBusy(true);
              try {
                const { data } = await api.post('/auth/verify-email', {
                  email: verifyOtpModalEmail,
                  otp: verifyOtpInput.trim(),
                });
                setVerifyOtpModalEmail('');
                setError('');
                if (data?.token && data?.user) {
                  updateSessionToken(data.token, data.user);
                  toast.success(`Email verified! Welcome to ByteMed, ${data.user.name}!`);
                  navigateByRole(data.user);
                } else {
                  toast.success(data?.message || 'Email verified! You can sign in now.');
                }
              } catch (err) {
                toast.error(err?.response?.data?.message || 'Invalid verification code.');
              } finally {
                setVerifyOtpBusy(false);
              }
            }}
            className="space-y-3 text-xs sm:text-sm text-slate-800"
          >
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">6-Digit OTP</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={verifyOtpInput}
                onChange={(e) => setVerifyOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-center font-mono text-base tracking-[0.35em] font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#5B2BE0]"
              />
            </div>
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const { data } = await api.post('/auth/resend-verification', { email: verifyOtpModalEmail });
                    if (data?.devEmailOtp) setVerifyOtpInput(data.devEmailOtp);
                    toast.info(data?.message || 'Verification OTP resent.');
                  } catch {
                    toast.error('Unable to resend OTP.');
                  }
                }}
                className="text-xs font-semibold text-[#5B2BE0] hover:underline cursor-pointer"
              >
                Resend OTP
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setVerifyOtpModalEmail('')}
                  className="min-h-[38px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={verifyOtpBusy || verifyOtpInput.length !== 6}
                  className="min-h-[38px] px-4 py-2 rounded-xl bg-[#5B2BE0] hover:bg-[#4C1D95] text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  {verifyOtpBusy ? 'Verifying...' : 'Verify Email'}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default Login;
