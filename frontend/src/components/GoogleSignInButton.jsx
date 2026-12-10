import React, { useEffect, useRef, useState } from 'react';
import api from '../api';

const EXPLICIT_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
let cachedOAuthConfigPromise = null;
let googleScriptPromise = null;

function fetchGoogleClientId() {
  if (EXPLICIT_CLIENT_ID) {
    return Promise.resolve(EXPLICIT_CLIENT_ID);
  }
  if (!cachedOAuthConfigPromise) {
    cachedOAuthConfigPromise = api
      .get('/auth/oauth-config', { timeout: 3000 })
      .then(({ data }) => (data?.googleEnabled && data?.googleClientId ? String(data.googleClientId) : ''))
      .catch(() => '');
  }
  return cachedOAuthConfigPromise;
}

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);
  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve) => {
      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(Boolean(window.google?.accounts?.id)));
        existing.addEventListener('error', () => resolve(false));
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve(Boolean(window.google?.accounts?.id));
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }
  return googleScriptPromise;
}

/**
 * Official Google Identity Services button ("Continue with Google") for real-world OAuth 2.0 Sign-In.
 */
const GoogleSignInButton = ({ mode = 'signin', disabled = false, onCredential, onUnconfiguredClick }) => {
  const [clientId, setClientId] = useState(EXPLICIT_CLIENT_ID);
  const [gsiReady, setGsiReady] = useState(false);
  const containerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let active = true;
    fetchGoogleClientId().then((resolvedId) => {
      if (!active || !resolvedId) return;
      setClientId(resolvedId);
      loadGoogleIdentityScript().then((loaded) => {
        if (!active || !loaded || !containerRef.current || !window.google?.accounts?.id) return;
        window.google.accounts.id.initialize({
          client_id: resolvedId,
          callback: (resp) => {
            if (resp?.credential && onCredentialRef.current) {
              onCredentialRef.current(resp.credential);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        containerRef.current.innerHTML = '';
        const buttonWidth = Math.min(380, Math.max(240, containerRef.current.clientWidth || 320));
        window.google.accounts.id.renderButton(containerRef.current, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: mode === 'register' ? 'signup_with' : 'continue_with',
          width: buttonWidth,
          logo_alignment: 'left',
        });
        setGsiReady(true);
      });
    });

    return () => {
      active = false;
    };
  }, [mode]);

  if (!clientId && !import.meta.env.DEV) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="relative flex items-center justify-center">
        <div className="w-full border-t border-slate-200" />
        <span className="bg-white px-3 text-xs font-medium text-slate-400">or</span>
      </div>

      {clientId ? (
        <div
          className={`flex justify-center transition-opacity ${
            disabled ? 'opacity-50 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div ref={containerRef} className="min-h-[42px] flex items-center justify-center w-full" />
          {!gsiReady && (
            <span className="text-xs text-slate-400">Loading Google Sign-In...</span>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={onUnconfiguredClick}
          className="w-full h-11 rounded-[0.75rem] border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2.5 transition cursor-pointer shadow-2xs"
        >
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.08.72-2.47 1.15-4.225 1.15-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.04 21.14 7.19 24 12 24Z" />
            <path fill="#FBBC05" d="M5.03 14c-.25-.72-.39-1.49-.39-2.29s.14-1.57.39-2.29V6.28H1.03A11.98 11.98 0 0 0 0 11.71c0 1.93.46 3.76 1.03 5.43l4-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.29 0 12 0 7.19 0 3.04 2.86 1.03 7.01l4 3.14c.98-2.95 3.73-5.4 6.97-5.4Z" />
          </svg>
          <span>Continue with Google (Add GOOGLE_CLIENT_ID to enable)</span>
        </button>
      )}
    </div>
  );
};

export default GoogleSignInButton;
