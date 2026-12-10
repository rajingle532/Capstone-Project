import React, { useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api';
import { refreshSocketAuth } from '../socket';
import { AuthContext } from './authContextStore';

function readStoredSession() {
  try {
    const sToken = sessionStorage.getItem('token');
    const sUser = sessionStorage.getItem('user');
    if (sToken && sUser) {
      return { token: sToken, userStr: sUser, fromSession: true };
    }
    const lToken = localStorage.getItem('token');
    const lUser = localStorage.getItem('user');
    if (lToken && lUser) {
      return { token: lToken, userStr: lUser, fromSession: false };
    }
  } catch {
    // Ignore storage parse/access errors
  }
  return { token: null, userStr: null, fromSession: false };
}

function parseInitialUser() {
  const { token, userStr } = readStoredSession();
  if (!token || !userStr) return null;
  try {
    return JSON.parse(userStr);
  } catch {
    return null;
  }
}

function persistUserInCurrentTab(userObj) {
  const serialized = JSON.stringify(userObj);
  const tabToken = sessionStorage.getItem('token');
  sessionStorage.setItem('user', serialized);
  if (!tabToken || localStorage.getItem('token') === tabToken) {
    localStorage.setItem('user', serialized);
  }
}

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(parseInitialUser);
  const [loading, setLoading] = useState(() => Boolean(readStoredSession().token));

  const logout = useCallback(() => {
    const tabToken = sessionStorage.getItem('token');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    if (!tabToken || localStorage.getItem('token') === tabToken) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
    refreshSocketAuth();
    setUser(null);
  }, []);

  useEffect(() => {
    const onRevoked = () => {
      refreshSocketAuth();
      setUser(null);
    };
    window.addEventListener('bytemed:auth-revoked', onRevoked);
    return () => window.removeEventListener('bytemed:auth-revoked', onRevoked);
  }, []);

  useEffect(() => {
    const { token, userStr, fromSession } = readStoredSession();
    if (!userStr || !token) return;

    let active = true;
    if (!fromSession) {
      // Lock initial tab snapshot into sessionStorage so logging in on a second tab won't overwrite this tab
      sessionStorage.setItem('token', token);
      sessionStorage.setItem('user', userStr);
    }

    api
      .get('/auth/me')
      .then(({ data }) => {
        if (active && data?.user) {
          persistUserInCurrentTab(data.user);
          setUser(data.user);
        }
      })
      .catch((err) => {
        const status = err?.response?.status;
        if (active && (status === 401 || status === 403 || status === 404)) {
          logout();
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [logout]);

  const updateUser = useCallback((updatedData) => {
    setUser((prev) => {
      const newUser = { ...prev, ...updatedData };
      persistUserInCurrentTab(newUser);
      return newUser;
    });
  }, []);

  const updateSessionToken = useCallback((token, userData) => {
    if (token) {
      sessionStorage.setItem('token', token);
      localStorage.setItem('token', token);
    }
    if (userData) {
      const serialized = JSON.stringify(userData);
      sessionStorage.setItem('user', serialized);
      localStorage.setItem('user', serialized);
      setUser(userData);
    }
    refreshSocketAuth();
  }, []);

  const login = useCallback(async (email, password, role) => {
    const payload = role ? { email, password, role } : { email, password };
    const { data } = await api.post('/auth/login', payload);
    updateSessionToken(data.token, data.user);
    return data.user;
  }, [updateSessionToken]);

  const loginWithGoogle = useCallback(async (credentialOrPayload, role, extra = {}) => {
    const body =
      credentialOrPayload && typeof credentialOrPayload === 'object'
        ? { ...credentialOrPayload, role, ...extra }
        : { credential: credentialOrPayload, role, ...extra };
    const { data } = await api.post('/auth/google', body);
    updateSessionToken(data.token, data.user);
    return data;
  }, [updateSessionToken]);

  const register = useCallback(async (userData) => {
    const { data } = await api.post('/auth/register', userData);
    return data;
  }, []);

  const value = useMemo(
    () => ({ user, setUser, updateUser, updateSessionToken, login, loginWithGoogle, register, logout, loading }),
    [user, updateUser, updateSessionToken, login, loginWithGoogle, register, logout, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
