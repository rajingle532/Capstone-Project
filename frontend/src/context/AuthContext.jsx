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
      .catch(() => {
        // Token may be invalid or server offline; keep stored user cleanly
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateUser = useCallback((updatedData) => {
    setUser((prev) => {
      const newUser = { ...prev, ...updatedData };
      persistUserInCurrentTab(newUser);
      return newUser;
    });
  }, []);

  const login = useCallback(async (email, password, role) => {
    const payload = role ? { email, password, role } : { email, password };
    const { data } = await api.post('/auth/login', payload);
    const serialized = JSON.stringify(data.user);
    sessionStorage.setItem('token', data.token);
    sessionStorage.setItem('user', serialized);
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', serialized);
    refreshSocketAuth();
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (userData) => {
    await api.post('/auth/register', userData);
  }, []);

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

  const value = useMemo(
    () => ({ user, setUser, updateUser, login, register, logout, loading }),
    [user, updateUser, login, register, logout, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
