import React, { useState, useRef, useEffect, useContext, useCallback } from 'react';
import { AuthContext } from '../context/authContextStore';
import { useToast } from '../context/useToast';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import api from '../api';
import { getSocket } from '../socket';
import {
  LogOut, ShieldCheck, User, HeartPulse, Trophy, LayoutDashboard,
  ChevronDown, Stethoscope, UserCheck, Clock,
  Sparkles, ScanLine, History, BookOpen, Bell, Check, ClipboardCheck, Lock
} from 'lucide-react';
import RankBadge from './ui/RankBadge';
import { parseRankLevel } from './ui/rankUtils';
import { DEMO_ACCOUNTS, DEMO_MODE_ENABLED } from '../utils/demoAccounts';
import SecurityAccountModal from './SecurityAccountModal';

const DEMO_ICON_MAP = {
  patient: UserCheck,
  doctor: Stethoscope,
  pending: Clock,
  admin: ShieldCheck,
};

const Navbar = () => {
  const { user, login, logout } = useContext(AuthContext);
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const dropdownRef = useRef(null);
  const notifRef = useRef(null);

  const currentUserId = user?.id || user?._id;

  const fetchNotifications = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const { data } = await api.get(`/notifications/user/${currentUserId}`);
      setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      setUnreadCount(typeof data?.unreadCount === 'number' ? data.unreadCount : 0);
    } catch {
      // Keep quiet on transient background poll
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;

    const loadNotifs = async () => {
      try {
        const { data } = await api.get(`/notifications/user/${currentUserId}`);
        if (!active) return;
        setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
        setUnreadCount(typeof data?.unreadCount === 'number' ? data.unreadCount : 0);
      } catch {
        // Keep quiet on transient background poll
      }
    };

    loadNotifs();
    const timer = setInterval(loadNotifs, 20000);

    const socket = getSocket();
    socket.emit('register-user', { userId: currentUserId, role: user?.role });
    const handleNewNotif = (notif) => {
      if (!notif || (notif.recipientId && notif.recipientId !== currentUserId)) return;
      setNotifications((prev) => [notif, ...prev.filter((item) => item._id !== notif._id)].slice(0, 30));
      setUnreadCount((prev) => prev + 1);
    };
    socket.on('notification:new', handleNewNotif);

    return () => {
      active = false;
      clearInterval(timer);
      socket.off('notification:new', handleNewNotif);
    };
  }, [currentUserId, user?.role]);

  const handleMarkNotificationRead = async (notif) => {
    try {
      if (!notif.isRead) {
        await api.put(`/notifications/${notif._id}/read`);
        setNotifications((prev) =>
          prev.map((item) => (item._id === notif._id ? { ...item, isRead: true } : item))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      setNotifOpen(false);
      if (notif.link) {
        navigate(notif.link);
      }
    } catch {
      setNotifOpen(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (!currentUserId || unreadCount === 0) return;
    try {
      await api.put(`/notifications/user/${currentUserId}/read-all`);
      setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch {
      toast.error('Could not mark notifications as read.');
    }
  };

  // Scroll listener for sticky elevation and backdrop shadow
  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleLogout = () => {
    setMenuOpen(false);
    logout();
    toast.info('Signed out of ByteMed successfully');
    navigate('/login');
  };

  // Close dropdowns on outside click or escape
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setNotifOpen(false);
      }
    };

    if (menuOpen || notifOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen, notifOpen]);

  // One-click demo role switcher
  const handleSwitchAccount = async (account) => {
    if (user?.email === account.email) {
      toast.info(`Already signed in as ${account.name}`);
      return;
    }
    setSwitching(true);
    try {
      const loggedUser = await login(account.email, account.password || 'password123');
      toast.success(`Quick-switched to ${loggedUser.role === 'DOCTOR' ? 'Dr. ' : ''}${loggedUser.name}`);
      setMenuOpen(false);
      if (loggedUser.role === 'ADMIN' || loggedUser.role === 'MODERATOR') {
        navigate('/admin');
      } else {
        navigate(loggedUser.role === 'DOCTOR' ? '/doctor' : '/patient');
      }
    } catch {
      toast.error('Failed to switch accounts');
    } finally {
      setSwitching(false);
    }
  };

  const isLeaderboard = location.pathname === '/leaderboard';
  const isSkinCheck = location.pathname === '/patient/skin-assessment';
  const isReports = location.pathname === '/patient/assessments';
  const isConsultations = location.pathname === '/patient/consultations';
  const isSkinHealth = location.pathname.startsWith('/patient/skin-health');
  const isPortal =
    location.pathname === '/' ||
    location.pathname === '/patient' ||
    location.pathname === '/doctor' ||
    location.pathname === '/admin';
  const isAdmin = user?.role === 'ADMIN' || user?.role === 'MODERATOR';
  const isPatient = location.pathname.startsWith('/patient') || user?.role === 'PATIENT';

  const doctorRankLevel = user?.role === 'DOCTOR' ? parseRankLevel(user?.plusRank) : 1;
  const doctorRankPercent = Math.round((doctorRankLevel / 8) * 100);

  return (
    <header className="sticky top-0 z-40 w-full transition-all duration-200 py-2 sm:py-3 select-none max-w-[1780px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-10">
      {/* Floating Island Container — unified ByteMed Clinical Light + Royal Purple surface across all roles */}
      <div className={`relative rounded-2xl border transition-all duration-300 ${
        isScrolled
          ? 'border-purple-200/90 bg-white/95 backdrop-blur-2xl shadow-lg shadow-purple-900/10 text-slate-800'
          : 'border-purple-100/90 bg-white/90 backdrop-blur-xl shadow-xs text-slate-800'
      }`}>

        {/* Subtle Ambient Underglow */}
        <div className="absolute -inset-0.5 rounded-2xl -z-10 blur-md pointer-events-none opacity-80 bg-gradient-to-r from-purple-500/10 via-indigo-500/10 to-transparent" />

        <div className="px-4 sm:px-6 h-16 flex items-center justify-between">

          {/* Brand & System Health Indicator */}
          <div className="flex items-center space-x-4 sm:space-x-6">
            <Link to="/" className="flex items-center space-x-3 group">
              <div className="w-10 h-10 rounded-xl flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform duration-300 bg-gradient-to-tr from-[#5B2BE0] to-[#7C3AED] shadow-purple-600/20">
                <HeartPulse className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="flex items-center space-x-2">
                  <span className="font-extrabold text-xl tracking-tight text-slate-900">
                    Byte<span className="text-[#5B2BE0]">Med</span>
                  </span>
                  {user?.role === 'DOCTOR' && (
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-[#5B2BE0] text-[10px] font-extrabold uppercase tracking-wider">
                      MD Portal
                    </span>
                  )}
                  {isAdmin && (
                    <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-extrabold uppercase tracking-wider">
                      Admin Ops
                    </span>
                  )}
                </div>
              </div>
            </Link>

            {/* System Health Indicator */}
            <div className="hidden lg:flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] bg-slate-50 border border-slate-200/90 text-slate-600">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="font-medium text-slate-700">ByteMed Network Live</span>
              <span className="text-slate-400 font-mono">v1.0</span>
            </div>

            {/* Navigation Tabs with Active State Indicators */}
            {user && (
              <nav className="flex items-center space-x-1 sm:space-x-1.5 pl-2 sm:pl-4 border-l overflow-x-auto border-slate-200">
                <Link
                  to={isAdmin ? '/admin' : user.role === 'DOCTOR' ? '/doctor' : '/patient'}
                  className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${
                    isPortal && !isLeaderboard
                      ? 'bg-[#EDE9FE] border border-[#C4B5FD] text-[#5B2BE0] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">
                    {isAdmin ? 'Admin Console' : user.role === 'DOCTOR' ? 'Physician Desk' : 'Care Portal'}
                  </span>
                </Link>

                {isPatient && (
                  <>
                    <Link
                      to="/patient/skin-assessment"
                      className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${isSkinCheck
                          ? 'bg-[#EDE9FE] border border-[#C4B5FD] text-[#5B2BE0] shadow-xs'
                          : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-slate-100 border border-transparent'
                        }`}
                    >
                      <ScanLine className="w-3.5 h-3.5 shrink-0" />
                      <span>AI Skin Check</span>
                    </Link>

                    <Link
                      to="/patient/assessments"
                      className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${isReports
                          ? 'bg-[#EDE9FE] border border-[#C4B5FD] text-[#5B2BE0] shadow-xs'
                          : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-slate-100 border border-transparent'
                        }`}
                    >
                      <History className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden md:inline">My Reports</span>
                    </Link>

                    <Link
                      to="/patient/consultations"
                      className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${isConsultations
                          ? 'bg-[#EDE9FE] border border-[#C4B5FD] text-[#5B2BE0] shadow-xs'
                          : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-slate-100 border border-transparent'
                        }`}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden md:inline">Rx History</span>
                    </Link>

                    <Link
                      to="/patient/skin-health"
                      className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${isSkinHealth
                          ? 'bg-[#EDE9FE] border border-[#C4B5FD] text-[#5B2BE0] shadow-xs'
                          : 'text-slate-600 hover:text-[#5B2BE0] hover:bg-slate-100 border border-transparent'
                        }`}
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden xl:inline">Skin Health</span>
                    </Link>
                  </>
                )}

                <Link
                  to="/leaderboard"
                  className={`text-xs font-semibold px-3 py-2 rounded-xl transition-all duration-200 flex items-center space-x-1.5 whitespace-nowrap ${
                    isLeaderboard
                      ? 'bg-amber-50 border border-amber-300 text-amber-800 shadow-xs'
                      : 'text-slate-700 hover:text-[#5B2BE0] hover:bg-slate-100 border border-transparent'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                  <span className="hidden sm:inline">{isPatient ? 'Specialists' : 'Leaderboard'}</span>
                </Link>
              </nav>
            )}
          </div>

          {/* User Controls & Dropdown Menu */}
          {user ? (
            <div className="relative flex items-center space-x-2.5 sm:space-x-3">

              {/* Doctor Rank Quick Pill (Desktop) */}
              {user.role === 'DOCTOR' && (
                <div className="hidden md:flex items-center space-x-2">
                  <RankBadge rank={user.plusRank || 'Plus 1 (+)'} size="xs" patientFriendly={false} />
                </div>
              )}

              {/* Notification Bell & Dropdown */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    setMenuOpen(false);
                    if (next) fetchNotifications();
                  }}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  title="Notifications"
                  className={`relative p-2 rounded-xl border transition-all duration-200 cursor-pointer ${
                    notifOpen
                      ? 'bg-purple-50 border-[#C4B5FD] text-[#5B2BE0]'
                      : 'bg-slate-50 border-slate-200 hover:bg-purple-50/70 text-slate-700 hover:text-[#5B2BE0]'
                  }`}
                >
                  <Bell className="w-4.5 h-4.5" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 top-12 w-80 sm:w-96 rounded-2xl border shadow-2xl p-4 space-y-3 z-50 bg-white border-purple-200/80 shadow-[0_20px_50px_rgba(30,16,80,0.14)] text-slate-800">
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                      <div className="flex items-center space-x-2">
                        <Bell className="w-4 h-4 text-[#5B2BE0]" />
                        <span className="text-sm font-bold">Notifications</span>
                        {unreadCount > 0 && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-[#5B2BE0]">
                            {unreadCount} new
                          </span>
                        )}
                      </div>

                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="text-xs font-semibold flex items-center space-x-1 cursor-pointer text-[#5B2BE0] hover:underline"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Mark all read</span>
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No notifications yet. Doctor replies and clinical updates appear here.
                      </div>
                    ) : (
                      <div className="max-h-80 overflow-y-auto space-y-2 pr-0.5">
                        {notifications.map((n) => (
                          <button
                            key={n._id}
                            type="button"
                            onClick={() => handleMarkNotificationRead(n)}
                            className={`w-full text-left p-3 rounded-xl border transition cursor-pointer space-y-1 ${
                              n.isRead
                                ? 'bg-slate-50/80 border-slate-200/80 text-slate-600 hover:bg-slate-100'
                                : 'bg-purple-50/80 border-purple-200 text-slate-900 hover:bg-purple-100/70'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-bold leading-snug">{n.title}</span>
                              {!n.isRead && (
                                <span className="w-2 h-2 rounded-full shrink-0 mt-1 bg-[#5B2BE0]" />
                              )}
                            </div>
                            <p className="text-xs opacity-85 leading-relaxed line-clamp-2">
                              {n.message}
                            </p>
                            <div className="text-xs opacity-60 tabular-nums">
                              {new Date(n.createdAt).toLocaleString()}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="relative" ref={dropdownRef}>
              {/* User Avatar with Online Dot & Trigger Button */}
              <button
                onClick={() => {
                  setNotifOpen(false);
                  setMenuOpen(!menuOpen);
                }}
                className={`flex items-center space-x-2.5 p-1.5 sm:px-3 sm:py-1.5 rounded-xl border transition-all duration-200 cursor-pointer ${
                  menuOpen
                    ? 'bg-purple-50 border-[#C4B5FD] ring-2 ring-purple-100 text-slate-900'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100 text-slate-800'
                }`}
                title="Account & Quick-Switch Menu"
              >
                {/* Avatar with Online Status Dot */}
                <div className="relative">
                  <div className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shadow-sm bg-gradient-to-br from-[#5B2BE0] to-[#7C3AED] text-white">
                    {user.name ? user.name.charAt(0).toUpperCase() : <User className="w-4 h-4" />}
                  </div>
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white" />
                </div>

                <div className="text-left hidden md:block">
                  <div className="text-xs font-bold max-w-[120px] truncate leading-tight text-slate-900">
                    {user.role === 'DOCTOR' ? `Dr. ${user.name}` : user.name}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {isAdmin ? 'Administrator' : user.role === 'DOCTOR' ? 'Physician' : 'Patient'}
                  </div>
                </div>

                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${menuOpen ? 'rotate-180 text-[#5B2BE0]' : ''}`} />
              </button>

              {/* Enhanced User Profile & Quick-Switch Dropdown */}
              {menuOpen && (
                <div className="absolute right-0 top-14 w-80 rounded-2xl border shadow-2xl p-4 space-y-4 animate-in fade-in zoom-in-95 z-50 bg-white border-purple-200/80 shadow-[0_20px_50px_rgba(30,16,80,0.14)] text-slate-800">

                  {/* Account Header */}
                  <div className="flex items-start space-x-3 pb-3 border-b border-slate-100">
                    <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-sm shadow-md bg-gradient-to-br from-[#5B2BE0] to-[#7C3AED]">
                      {user.name ? user.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center space-x-1.5">
                        <span className="font-bold text-sm truncate text-slate-900">
                          {user.role === 'DOCTOR' ? `Dr. ${user.name}` : user.name}
                        </span>
                        {user.role === 'DOCTOR' && user.status === 'VERIFIED' && (
                          <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                        )}
                      </div>
                      <div className="text-xs truncate text-slate-500">{user.email}</div>

                      {/* Role Pill */}
                      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-md border ${
                          user.role === 'DOCTOR'
                            ? 'bg-purple-50 text-[#5B2BE0] border-purple-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {isAdmin
                            ? 'Trust & Safety Admin'
                            : user.role === 'DOCTOR'
                            ? user.status === 'VERIFIED'
                              ? 'Verified Physician'
                              : 'Physician Review'
                            : 'Active Patient'}
                        </span>

                        {user.role === 'DOCTOR' && (
                          <span className={`text-xs font-mono px-1.5 py-0.5 rounded border ${
                            user.status === 'VERIFIED'
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : 'text-amber-700 bg-amber-50 border-amber-200'
                          }`}>
                            {user.status || 'VERIFIED'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* For Doctors: Live Plus-Rank Progress Percentage */}
                  {user.role === 'DOCTOR' && (
                    <div className="p-3 rounded-xl bg-[#F8F9FE] border border-purple-200/70 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 font-semibold flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                          <span>8-Bit Rank Progress</span>
                        </span>
                        <span className="font-mono font-bold text-[#5B2BE0]">
                          {doctorRankPercent}% (Tier {doctorRankLevel}/8)
                        </span>
                      </div>

                      {/* Mini 8-Segment Progress Track */}
                      <div className="grid grid-cols-8 gap-1 h-2 rounded-full overflow-hidden bg-slate-200 p-0.5">
                        {[1, 2, 3, 4, 5, 6, 7, 8].map(lvl => (
                          <div
                            key={lvl}
                            className={`h-full rounded-sm transition-all ${
                              lvl <= doctorRankLevel
                                ? lvl === 8
                                  ? 'bg-amber-400'
                                  : 'bg-[#5B2BE0]'
                                : 'bg-white'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* One-Click Demo Role Switcher (Dev / explicit demo showcase builds only) */}
                  {DEMO_MODE_ENABLED && DEMO_ACCOUNTS.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-bold uppercase tracking-wider flex items-center justify-between text-slate-500">
                        <span>Quick-Switch Role</span>
                        <span className="text-xs font-medium text-[#5B2BE0]">Demo Sandbox</span>
                      </div>

                      <div className="space-y-1.5">
                        {DEMO_ACCOUNTS.map(acc => {
                          const isCurrent = user.email === acc.email;
                          const Icon = DEMO_ICON_MAP[acc.iconType] || User;

                          return (
                            <button
                              key={acc.email}
                              disabled={switching || isCurrent}
                              onClick={() => handleSwitchAccount(acc)}
                              className={`w-full p-2.5 rounded-xl text-left text-xs flex items-center justify-between transition-all cursor-pointer ${
                                isCurrent
                                  ? 'bg-purple-50 border border-purple-200 text-[#5B2BE0] font-semibold'
                                  : 'bg-slate-50 hover:bg-purple-50/60 border border-slate-200 text-slate-700 hover:border-purple-200'
                              }`}
                            >
                              <div className="flex items-center space-x-2.5 min-w-0">
                                <Icon className={`w-4 h-4 flex-shrink-0 ${
                                  isCurrent ? 'text-[#5B2BE0]' : 'text-slate-500'
                                }`} />
                                <div className="truncate">
                                  <div className="font-semibold truncate">{acc.label}</div>
                                  <div className="text-xs truncate text-slate-500">{acc.desc}</div>
                                </div>
                              </div>

                              {isCurrent ? (
                                <span className="text-xs font-bold px-2 py-0.5 rounded border text-[#5B2BE0] bg-white border-purple-200">
                                  Active
                                </span>
                              ) : (
                                <span className="text-xs font-medium text-slate-500">
                                  Switch
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Account Security & Sign Out */}
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setSecurityModalOpen(true);
                      }}
                      className="w-full py-2 px-3 rounded-xl text-xs font-semibold border border-transparent flex items-center justify-center space-x-1.5 transition cursor-pointer text-slate-700 hover:text-[#5B2BE0] hover:bg-purple-50 hover:border-purple-200"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Password & Sessions</span>
                    </button>
                    <button
                      onClick={handleLogout}
                      className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold border border-transparent flex items-center justify-center space-x-1.5 transition cursor-pointer text-rose-600 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out of ByteMed</span>
                    </button>
                  </div>

                </div>
              )}
              </div>

            </div>
          ) : (
            <div className="flex items-center space-x-3">
              <Link
                to="/login"
                className="text-xs font-medium text-slate-600 hover:text-[#5B2BE0] px-3 py-2 rounded-lg transition"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="text-xs font-semibold bg-gradient-to-r from-[#5B2BE0] to-[#6D28D9] hover:from-[#4C1D95] hover:to-[#5B2BE0] text-white px-4 py-2 rounded-xl shadow-md shadow-purple-600/20 transition-all duration-200"
              >
                Get Started
              </Link>
            </div>
          )}

        </div>
      </div>
      {securityModalOpen && (
        <SecurityAccountModal
          onClose={() => setSecurityModalOpen(false)}
          onSignedOutAll={() => navigate('/login')}
        />
      )}
    </header>
  );
};

export default Navbar;
