import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Lock, Mail, Send, User } from 'lucide-react';
import { NexoraLogo, NEXORA_TAGLINE } from '../components/Brand';
import { api, setAuthToken, type ApiUser } from '../api/client';
import { toastText } from '../components/ui';
import type { Notify } from './types';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: Record<string, unknown>) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
          prompt: () => void;
        };
      };
    };
  }
}

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '';

export function LoginPage({ notify, onAuthed }: { notify: Notify; onAuthed: (user: ApiUser) => void }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [mail, setMail] = useState<{ smtp_configured: boolean; resend_configured: boolean; brevo_configured: boolean; preferred?: string | null } | null>(null);
  const [googleReady, setGoogleReady] = useState(false);
  const googleHostRef = useRef<HTMLDivElement | null>(null);

  const finish = (token: string, user: ApiUser, created?: boolean) => {
    setAuthToken(token);
    onAuthed(user);
    notify(created ? `Account created for ${user.username} — welcome to NEXORA.` : `Welcome back, ${user.display_name || user.username}.`);
    navigate('/');
  };

  useEffect(() => {
    void api.mailStatus().then(setMail).catch(() => setMail(null));
  }, []);

  const loginPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await api.login({ username: username.trim(), password });
      finish(r.token, r.user);
    } catch (err) { setError(toastText(err)); } finally { setBusy(false); }
  };

  const requestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.includes('@')) { setError('Enter a valid email address.'); return; }
    setBusy(true);
    try {
      const r = await api.otpRequest(email.trim());
      setStep('code');
      notify(`Code sent via ${r.via || 'email'} — check your inbox (10 min).`);
    } catch (err) { setError(toastText(err)); } finally { setBusy(false); }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const r = await api.otpVerify(email.trim(), code);
      finish(r.token, r.user, r.created_account);
    } catch (err) { setError(toastText(err)); } finally { setBusy(false); }
  };

  const handleGoogleCredential = useCallback(async (resp: { credential?: string }) => {
    if (!resp?.credential) return;
    setError(''); setBusy(true);
    try {
      const r = await api.googleLogin(resp.credential);
      finish(r.token, r.user, r.created_account);
    } catch (err) { setError(toastText(err)); } finally { setBusy(false); }
  }, []);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;
    const init = () => {
      const g = window.google;
      const host = googleHostRef.current;
      if (!g || !host || cancelled) return;
      try {
        g.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredential,
          auto_select: false,
        });
        host.innerHTML = '';
        g.accounts.id.renderButton(host, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', width: 320 });
        setGoogleReady(true);
      } catch { /* Google button unavailable (offline/blocked) */ }
    };
    if (window.google) { init(); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = init;
    document.head.appendChild(script);
    return () => { cancelled = true; };
  }, [handleGoogleCredential]);

  return (
    <div className="login-shell">
      <div className="login-card">
        <div className="login-brand">
          <NexoraLogo size={52} />
          <h1>NEXORA</h1>
          <p>{NEXORA_TAGLINE}</p>
        </div>

        {error && <div className="form-notice" role="alert">{error}</div>}

        <div className="login-tabs" role="tablist" aria-label="Sign-in method">
          <button type="button" role="tab" aria-selected={mode === 'password'} className={mode === 'password' ? 'active' : ''} onClick={() => { setMode('password'); setError(''); }}>
            <Lock size={14} /> Password
          </button>
          <button type="button" role="tab" aria-selected={mode === 'otp'} className={mode === 'otp' ? 'active' : ''} onClick={() => { setMode('otp'); setError(''); }}>
            <Mail size={14} /> Email OTP
          </button>
        </div>

        {mode === 'password' ? (
          <form className="login-form" onSubmit={loginPassword}>
            <label>
              <span>Username</span>
              <span className="login-field"><User size={15} /><input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="owner" autoComplete="username" required /></span>
            </label>
            <label>
              <span>Password</span>
              <span className="login-field"><Lock size={15} /><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" required /></span>
            </label>
            <button type="submit" className="btn primary login-submit" disabled={busy || !username.trim() || !password}>
              {busy ? <Loader2 size={15} className="spin" /> : null} Sign in
            </button>
          </form>
        ) : step === 'email' ? (
          <form className="login-form" onSubmit={requestOtp}>
            <label>
              <span>Email address</span>
              <span className="login-field"><Mail size={15} /><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" autoComplete="email" required /></span>
            </label>
            <button type="submit" className="btn primary login-submit" disabled={busy || !email.includes('@')}>
              {busy ? <Loader2 size={15} className="spin" /> : <Send size={14} />} Send code
            </button>
<p className="muted small-note">
              {!mail
                ? 'Checking mail configuration…'
                : (mail.brevo_configured || mail.smtp_configured || mail.resend_configured)
                  ? 'A login code will be emailed to you. First sign-in creates your account.'
                  : 'Email sign-in is being configured — please use password or Google for now.'}
            </p>
          </form>
        ) : (
          <form className="login-form" onSubmit={verifyOtp}>
            <label>
              <span>Enter the 6-digit code sent to {email}</span>
              <span className="login-field"><input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" inputMode="numeric" autoComplete="one-time-code" required /></span>
            </label>
            <button type="submit" className="btn primary login-submit" disabled={busy || code.length !== 6}>
              {busy ? <Loader2 size={15} className="spin" /> : null} Verify & sign in
            </button>
            <button type="button" className="btn secondary login-submit" onClick={() => { setStep('email'); setCode(''); setError(''); }}>
              Use a different email
            </button>
          </form>
        )}

        <div className="login-divider"><span>or continue with</span></div>
        {GOOGLE_CLIENT_ID ? (
          <div ref={googleHostRef} className="google-btn-host" aria-label="Sign in with Google" />
        ) : (
          <p className="muted small-note" style={{ textAlign: 'center' }}>
            Google sign-in is not configured yet (configured by the administrator).
          </p>
        )}
        {GOOGLE_CLIENT_ID && !googleReady && <p className="muted small-note" style={{ textAlign: 'center' }}>Loading Google button…</p>}

        <p className="muted small-note login-foot">
          New here? Pick **Email OTP** above — your account is created automatically on first sign-in.
          Protected accounts (password login) stay available for existing users.
        </p>
      </div>
    </div>
  );
}
