import { useState } from 'react';
import { ArrowLeft, Lock, Mail } from 'lucide-react';
import type { UserProfile } from '../db';
import {
  isSupabaseConfigured,
  pullProfileFromSupabase,
  supabase,
  syncAccountDataBidirectional
} from '../lib/supabase';

interface Props {
  profile: UserProfile;
  onSuccess: () => void;
  onContinueOffline?: () => void;
  onBack?: () => void;
}

export function AuthScreen({ profile, onSuccess, onContinueOffline, onBack }: Props) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!supabase) {
      setError('Cloud sync is not configured in this build. You can continue offline on this device.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error: signUpErr } = await supabase.auth.signUp({ email: email.trim(), password });
        if (signUpErr) {
          setError(signUpErr.message);
        } else if (data.session) {
          await syncAccountDataBidirectional(profile);
          onSuccess();
        } else {
          setNotice('Account created. Confirm the link in your email, then sign in.');
          setMode('login');
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signInErr) {
          setError(signInErr.message);
        } else {
          const pulled = await pullProfileFromSupabase(profile);
          if (!pulled.restored) {
            await syncAccountDataBidirectional(profile);
          }
          onSuccess();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col justify-center px-5 py-8 max-w-md mx-auto">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full surface-card flex items-center justify-center mb-4 tap-scale"
        >
          <ArrowLeft className="w-5 h-5 text-ink" />
        </button>
      )}

      <div className="surface-card rounded-[28px] p-6 space-y-5">
        <div className="text-center space-y-2">
          <img
            src={`${import.meta.env.BASE_URL}illustrations/welcome-botanical.svg`}
            alt="Botanical sprout"
            className="w-28 h-20 mx-auto object-contain handdrawn-img"
          />
          <h1 className="text-3xl font-semibold text-ink">
            {mode === 'login' ? 'Welcome back' : 'Create account'}
          </h1>
          <p className="text-xs text-ink-2">
            {mode === 'login'
              ? 'Sign in to restore and sync your plan and iPhone widget.'
              : 'Back up your quit plan and connect your iPhone widget.'}
          </p>
        </div>

        {/* Mode Switch */}
        <div className="surface-subtle rounded-full p-1 grid grid-cols-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`min-h-[40px] rounded-full transition-colors tap-scale ${
              mode === 'login' ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`min-h-[40px] rounded-full transition-colors tap-scale ${
              mode === 'signup' ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-ink-2'
            }`}
          >
            Sign up
          </button>
        </div>

        {!isSupabaseConfigured && (
          <div className="rounded-2xl surface-subtle border border-hairline px-4 py-3 text-xs text-ink-2 leading-relaxed">
            Cloud sync is not configured in this build. Everything still works offline on your device.
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-clay-soft px-4 py-3 text-xs text-[var(--clay-ink)]">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl bg-sage-soft px-4 py-3 text-xs text-sage">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Email</span>
            <div className="relative flex items-center">
              <Mail className="w-4 h-4 absolute left-3.5 text-ink-3 pointer-events-none" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="field-input pl-10 text-sm"
              />
            </div>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-ink-2">Password</span>
            <div className="relative flex items-center">
              <Lock className="w-4 h-4 absolute left-3.5 text-ink-3 pointer-events-none" />
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="field-input pl-10 text-sm"
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-full btn-primary font-semibold text-sm disabled:opacity-50"
          >
            {loading ? 'Working...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {onContinueOffline && (
          <button
            type="button"
            onClick={onContinueOffline}
            className="w-full min-h-[40px] text-xs font-semibold text-ink-2 tap-scale"
          >
            Continue offline on this device
          </button>
        )}
      </div>
    </div>
  );
}
