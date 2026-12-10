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
      .get('/auth/oauth-config', { timeout: 4000 })
      .then(({ data }) => (data?.googleEnabled && data?.googleClientId ? String(data.googleClientId) : ''))
      .catch(() => '');
  }
  return cachedOAuthConfigPromise;
}

function loadGoogleIdentityScript(timeoutMs = 7000) {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);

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
        if (window.google?.accounts?.id) {
          done(true);
          return;
        }
        // In rare cases GSI populates one microtask/tick after the script load event
        setTimeout(() => done(Boolean(window.google?.accounts?.id)), 150);
      };

      const handleError = () => {
        googleScriptPromise = null;
        done(false);
      };

      script.addEventListener('load', handleLoad, { once: true });
      script.addEventListener('error', handleError, { once: true });

      const timerId = setTimeout(() => {
        if (window.google?.accounts?.id) {
          done(true);
        } else {
          googleScriptPromise = null;
          done(false);
        }
      }, timeoutMs);

      if (!existing) {
        document.head.appendChild(script);
      } else if (window.google?.accounts?.id) {
        done(true);
      }
    });
  }
  return googleScriptPromise;
}

/**
 * Official Google Identity Services button ("Continue with Google") for real-world OAuth 2.0 Sign-In.
 */
const GoogleSignInButton = ({ mode = 'signin', disabled = false, onCredential }) => {
  const [clientId, setClientId] = useState(EXPLICIT_CLIENT_ID);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiFailed, setGsiFailed] = useState(false);
  const containerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);

  useEffect(() => {
    onCredentialRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let active = true;
    fetchGoogleClientId().then((resolvedId) => {
      if (active && resolvedId) {
        setClientId(resolvedId);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!clientId) return undefined;
    let active = true;

    loadGoogleIdentityScript().then((loaded) => {
      if (!active) return;
      if (!loaded || !containerRef.current || !window.google?.accounts?.id) {
        setGsiFailed(true);
        return;
      }

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (resp) => {
          if (resp?.credential && onCredentialRef.current) {
            onCredentialRef.current(resp.credential);
          }
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });

      const renderSizedButton = () => {
        if (!active || !containerRef.current || !window.google?.accounts?.id) return;
        containerRef.current.innerHTML = '';
        const measuredWidth =
          containerRef.current.parentElement?.getBoundingClientRect().width ||
          containerRef.current.clientWidth ||
          340;
        const buttonWidth = Math.min(400, Math.max(240, Math.floor(measuredWidth)));
        window.google.accounts.id.renderButton(containerRef.current, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: mode === 'register' ? 'signup_with' : 'continue_with',
          width: buttonWidth,
          logo_alignment: 'center',
        });
        setGsiFailed(false);
        setGsiReady(true);
      };

      requestAnimationFrame(renderSizedButton);
    });

    return () => {
      active = false;
    };
  }, [clientId, mode]);

  if (!clientId || gsiFailed) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 my-1">
        <div className="flex-1 h-px bg-slate-200" />
        <span className="text-xs font-medium uppercase tracking-wider text-slate-400">or</span>
        <div className="flex-1 h-px bg-slate-200" />
      </div>

      <div
        className={`relative w-full max-w-[400px] mx-auto transition-opacity ${
          disabled ? 'opacity-50 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div
          ref={containerRef}
          className={`w-full min-h-[44px] flex items-center justify-center transition-opacity ${
            gsiReady ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />
        {!gsiReady && (
          <div
            aria-hidden="true"
            className="absolute inset-0 h-[44px] rounded-md border border-slate-200 bg-slate-50 animate-pulse flex items-center justify-center gap-2 text-xs font-medium text-slate-400"
          >
            <span className="w-3.5 h-3.5 rounded-full border-2 border-slate-300 border-t-slate-500 animate-spin" />
            <span>Preparing Google Sign-In</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default GoogleSignInButton;
