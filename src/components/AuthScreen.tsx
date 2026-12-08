import { useState } from 'react';
import { ArrowLeft, Lock, Mail } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface Props {
  onSuccess: () => void;
  onContinueOffline?: () => void;
  onBack?: () => void;
}

export function AuthScreen({ onSuccess, onContinueOffline, onBack }: Props) {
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
      setError('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env to enable cloud accounts.');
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
          onSuccess();
        } else {
          setNotice('Account created. Check your email to confirm, then sign in.');
          setMode('login');
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (signInErr) {
          setError(signInErr.message);
        } else {
          onSuccess();
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh calm-gradient flex flex-col justify-center px-5 py-8 max-w-md mx-auto">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="w-11 h-11 rounded-full organic-card flex items-center justify-center mb-4 tap-scale"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
      )}

      <div className="organic-card rounded-[32px] p-6 space-y-5">
        <div className="text-center space-y-2">
          <img
            src={`${import.meta.env.BASE_URL}illustrations/welcome-botanical.svg`}
            alt="Botanical illustration"
            className="w-32 h-24 mx-auto object-contain handdrawn-img"
          />
          <h1 className="text-3xl font-semibold">{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
          <p className="text-xs text-[#5d7366] dark:text-[#9cb2a6]">
            {mode === 'login'
              ? 'Sign in to sync your quit plan across devices.'
              : 'Save your progress securely with Supabase.'}
          </p>
        </div>

        {/* Mode Switch */}
        <div className="rounded-full bg-[#f0e9dc] dark:bg-[#141b16] p-1 grid grid-cols-2 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`py-2.5 rounded-full transition-colors ${
              mode === 'login' ? 'bg-[#446353] text-[#fdfaf4]' : 'text-[#5d7366] dark:text-[#9cb2a6]'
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
            className={`py-2.5 rounded-full transition-colors ${
              mode === 'signup' ? 'bg-[#446353] text-[#fdfaf4]' : 'text-[#5d7366] dark:text-[#9cb2a6]'
            }`}
          >
            Sign up
          </button>
        </div>

        {!isSupabaseConfigured && (
          <div className="rounded-2xl bg-[#f1e8dc] dark:bg-[#27221c] px-4 py-3 text-xs text-[#665643] dark:text-[#d8cab8]">
            Supabase env vars not set yet. Copy <code>.env.example</code> to <code>.env</code> and add your project URL and anon key.
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-rose-100 dark:bg-rose-950/60 px-4 py-3 text-xs text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl bg-[#e3eee6] dark:bg-[#203227] px-4 py-3 text-xs text-[#365344] dark:text-[#b4d6c2]">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <label className="block">
            <span className="text-xs font-semibold text-[#5d7366] dark:text-[#9cb2a6]">Email</span>
            <div className="mt-1.5 relative flex items-center">
              <Mail className="w-4 h-4 absolute left-3.5 text-[#7b8d82]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl bg-[#f3ede2] dark:bg-[#141b16] pl-10 pr-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#446353]"
              />
            </div>
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-[#5d7366] dark:text-[#9cb2a6]">Password</span>
            <div className="mt-1.5 relative flex items-center">
              <Lock className="w-4 h-4 absolute left-3.5 text-[#7b8d82]" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-2xl bg-[#f3ede2] dark:bg-[#141b16] pl-10 pr-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#446353]"
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-[#446353] hover:bg-[#3a5547] text-[#fdfaf4] font-semibold py-3.5 text-sm disabled:opacity-50 tap-scale"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {onContinueOffline && (
          <button
            type="button"
            onClick={onContinueOffline}
            className="w-full text-xs font-semibold text-[#667a6f] dark:text-[#98aba0] py-2 tap-scale"
          >
            Continue offline on this device
          </button>
        )}
      </div>
    </div>
  );
}
