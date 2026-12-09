import React, { createContext, useState, useEffect } from 'react';
import api from '../api';
import { refreshSocketAuth } from '../socket';

export const AuthContext = createContext();

function readStoredSession() {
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
  return { token: null, userStr: null, fromSession: false };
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
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { token, userStr, fromSession } = readStoredSession();
    if (userStr && token) {
      if (!fromSession) {
        // Lock initial tab snapshot into sessionStorage so logging in on a second tab won't overwrite this tab
        sessionStorage.setItem('token', token);
        sessionStorage.setItem('user', userStr);
      }
      setUser(JSON.parse(userStr));
      // Refresh current user data from backend to ensure status is up to date
      api.get('/auth/me')
        .then(({ data }) => {
          if (data && data.user) {
            persistUserInCurrentTab(data.user);
            setUser(data.user);
          }
        })
        .catch(() => {
          // Token may be invalid or server offline; keep stored user or handle cleanly
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, []);

  const updateUser = (updatedData) => {
    setUser(prev => {
      const newUser = { ...prev, ...updatedData };
      persistUserInCurrentTab(newUser);
      return newUser;
    });
  };

  const login = async (email, password, role) => {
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
  };

  const register = async (userData) => {
    await api.post('/auth/register', userData);
  };

  const logout = () => {
    const tabToken = sessionStorage.getItem('token');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    if (!tabToken || localStorage.getItem('token') === tabToken) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
    refreshSocketAuth();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, updateUser, login, register, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
