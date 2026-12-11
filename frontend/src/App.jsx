import React, { useContext, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { AuthContext } from './context/authContextStore';
import { ToastProvider } from './context/ToastContext';
import { LanguageProvider } from './bharatdermai/context/LanguageContext';

import Login from './pages/Login';
import Register from './pages/Register';
import ResetPassword from './pages/ResetPassword';

const PatientDashboard = lazy(() => import('./pages/PatientDashboard'));
const DoctorDashboard = lazy(() => import('./pages/DoctorDashboard'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const VideoRoom = lazy(() => import('./pages/VideoRoom'));
const Leaderboard = lazy(() => import('./pages/Leaderboard'));
const AssessmentPage = lazy(() => import('./bharatdermai/pages/AssessmentPage'));
const AssessmentHistoryPage = lazy(() => import('./bharatdermai/pages/AssessmentHistoryPage'));
const SkinHealthInfoPage = lazy(() => import('./bharatdermai/pages/SkinHealthInfoPage'));
const PatientConsultations = lazy(() => import('./pages/PatientConsultations'));

const LoadingFallback = () => (
  <div className="min-h-screen bg-[#F8F9FE] flex flex-col items-center justify-center gap-3">
    <div className="w-9 h-9 border-2 border-[#5B2BE0]/30 border-t-[#5B2BE0] rounded-full animate-spin" />
    <span className="text-xs font-semibold text-slate-500 tracking-wide uppercase">
      Initializing ByteMed...
    </span>
  </div>
);

const PrivateRoute = ({ children, role, roles }) => {
  const { user, loading } = useContext(AuthContext);
  if (loading) return <LoadingFallback />;
  if (!user) return <Navigate to="/login" />;
  if (role && user.role !== role) return <Navigate to="/" />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" />;
  return children;
};

const DefaultRoute = () => {
  const { user, loading } = useContext(AuthContext);
  if (loading) return <LoadingFallback />;
  if (!user) return <Navigate to="/login" />;
  if (user.role === 'ADMIN' || user.role === 'MODERATOR') return <Navigate to="/admin" />;
  return user.role === 'DOCTOR' ? <Navigate to="/doctor" /> : <Navigate to="/patient" />;
};

function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <LanguageProvider>
          <Router>
            <div className="min-h-screen bg-[#F8F9FE] text-slate-800 flex flex-col selection:bg-[#5B2BE0]/15 selection:text-[#5B2BE0]">
              <Suspense fallback={<LoadingFallback />}>
                <Routes>
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Register />} />
                  <Route path="/reset-password" element={<ResetPassword />} />
                  <Route
                    path="/patient"
                    element={
                      <PrivateRoute role="PATIENT">
                        <PatientDashboard />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/patient/skin-assessment"
                    element={
                      <PrivateRoute role="PATIENT">
                        <AssessmentPage />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/patient/assessments"
                    element={
                      <PrivateRoute role="PATIENT">
                        <AssessmentHistoryPage />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/patient/consultations"
                    element={
                      <PrivateRoute role="PATIENT">
                        <PatientConsultations />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/patient/skin-health"
                    element={
                      <PrivateRoute role="PATIENT">
                        <SkinHealthInfoPage />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/patient/skin-health/:slug"
                    element={
                      <PrivateRoute role="PATIENT">
                        <SkinHealthInfoPage />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/doctor"
                    element={
                      <PrivateRoute role="DOCTOR">
                        <DoctorDashboard />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <PrivateRoute roles={['ADMIN', 'MODERATOR']}>
                        <AdminDashboard />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/room/:id"
                    element={
                      <PrivateRoute>
                        <VideoRoom />
                      </PrivateRoute>
                    }
                  />
                  <Route
                    path="/leaderboard"
                    element={
                      <PrivateRoute>
                        <Leaderboard />
                      </PrivateRoute>
                    }
                  />
                  <Route path="/" element={<DefaultRoute />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </div>
          </Router>
        </LanguageProvider>
      </ToastProvider>
    </AuthProvider>
  );
}

export default App;
