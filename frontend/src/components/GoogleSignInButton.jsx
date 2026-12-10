import React, { useEffect, useRef, useState } from 'react';
import api from '../api';

const EXPLICIT_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
let cachedClientId = EXPLICIT_CLIENT_ID;
let cachedOAuthConfigPromise = null;
let googleScriptPromise = null;

function fetchGoogleClientId() {
  if (cachedClientId) {
    return Promise.resolve(cachedClientId);
  }
  if (!cachedOAuthConfigPromise) {
    cachedOAuthConfigPromise = api
      .get('/auth/oauth-config', { timeout: 4000 })
      .then(({ data }) => {
        const resolved =
          data?.googleEnabled && data?.googleClientId ? String(data.googleClientId).trim() : '';
        if (resolved) cachedClientId = resolved;
        return resolved;
      })
      .catch(() => '');
  }
  return cachedOAuthConfigPromise;
}

function loadGoogleIdentityScript(timeoutMs = 7000) {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.oauth2) return Promise.resolve(true);

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timerId);
        resolve(ok);
      };

      const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      const script = existing || document.createElement('script');
      if (!existing) {
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
      }

      const handleLoad = () => {
        if (window.google?.accounts?.oauth2) {
          done(true);
          return;
        }
        setTimeout(() => done(Boolean(window.google?.accounts?.oauth2)), 150);
      };

      const handleError = () => {
        googleScriptPromise = null;
        done(false);
      };

      script.addEventListener('load', handleLoad, { once: true });
      script.addEventListener('error', handleError, { once: true });

      const timerId = setTimeout(() => {
        if (window.google?.accounts?.oauth2) {
          done(true);
        } else {
          googleScriptPromise = null;
          done(false);
        }
      }, timeoutMs);

      if (!existing) {
        document.head.appendChild(script);
      } else if (window.google?.accounts?.oauth2) {
        done(true);
      }
    });
  }
  return googleScriptPromise;
}

const SIZE_CLASSES = {
  md: 'h-12 text-sm sm:text-[0.9375rem]',
  lg: 'h-[3.5rem] text-[0.95rem]',
};

/**
 * Industry-standard full-width custom Google Sign-In button backed by Google OAuth 2.0 Token Client
 * + server-side OpenID tokeninfo audience verification. Matches ByteMed primary button geometry cleanly.
 */
const GoogleSignInButton = ({
  mode = 'signin',
  size = 'lg',
  disabled = false,
  onCredential,
  onError,
}) => {
  const [clientId, setClientId] = useState(cachedClientId);
  const [authorizing, setAuthorizing] = useState(false);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;
  }, [onCredential, onError]);

  useEffect(() => {
    let active = true;
    fetchGoogleClientId().then((resolvedId) => {
      if (active && resolvedId) {
        setClientId(resolvedId);
        // Pre-warm Google GSI client script in background without blocking UI render
        loadGoogleIdentityScript().catch(() => {});
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleClick = async () => {
    if (disabled || authorizing) return;
    setAuthorizing(true);
    try {
      const resolvedId = clientId || (await fetchGoogleClientId());
      const loaded = await loadGoogleIdentityScript();
      if (!resolvedId || !loaded || !window.google?.accounts?.oauth2) {
        setAuthorizing(false);
        onErrorRef.current?.('Google Sign-In could not load. Please check your internet connection or ad-blocker.');
        return;
      }

      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: resolvedId,
        scope: 'openid email profile',
        prompt: 'select_account',
        callback: async (tokenResponse) => {
          if (tokenResponse?.error || !tokenResponse?.access_token) {
            setAuthorizing(false);
            if (tokenResponse?.error && tokenResponse.error !== 'access_denied') {
              onErrorRef.current?.('Google authentication could not complete. Please try again.');
            }
            return;
          }
          try {
            await onCredentialRef.current?.({ accessToken: tokenResponse.access_token });
          } finally {
            setAuthorizing(false);
          }
        },
        error_callback: (err) => {
          setAuthorizing(false);
          if (err?.type === 'popup_failed_to_open') {
            onErrorRef.current?.('Browser blocked the Google Sign-In popup. Please allow popups for this site.');
          }
        },
      });

      tokenClient.requestAccessToken();
    } catch {
      setAuthorizing(false);
      onErrorRef.current?.('Unable to start Google Sign-In right now.');
    }
  };

  if (!clientId) {
    return null;
  }

  const label = mode === 'register' ? 'Sign up with Google' : 'Continue with Google';
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.lg;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3">
        <div className="flex-1 h-px bg-slate-200" />
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400 select-none">
          or
        </span>
        <div className="flex-1 h-px bg-slate-200" />
      </div>

      <button
        type="button"
        onClick={handleClick}
        disabled={disabled || authorizing}
        aria-label={label}
        className={`w-full ${sizeClass} rounded-[0.75rem] border border-slate-300 bg-white hover:bg-[#F8F9FE] hover:border-purple-300 text-slate-800 font-semibold shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:shadow-sm active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#6d28d9] transition-all duration-150 flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed`}
      >
        {authorizing ? (
          <>
            <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-[#6d28d9] animate-spin shrink-0" />
            <span>Connecting to Google...</span>
          </>
        ) : (
          <>
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.08.72-2.47 1.15-4.225 1.15-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.04 21.14 7.19 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.03 14c-.25-.72-.39-1.49-.39-2.29s.14-1.57.39-2.29V6.28H1.03A11.98 11.98 0 0 0 0 11.71c0 1.93.46 3.76 1.03 5.43l4-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.29 0 12 0 7.19 0 3.04 2.86 1.03 7.01l4 3.14c.98-2.95 3.73-5.4 6.97-5.4Z"
              />
            </svg>
            <span>{label}</span>
          </>
        )}
      </button>
    </div>
  );
};

export default GoogleSignInButton;
