import { useState, type FormEvent } from 'react';
import type { Credentials } from '../api';

type Mode = 'signIn' | 'signUp';

interface Props {
  onSignIn: (credentials: Credentials) => Promise<void>;
  onSignUp: (credentials: Credentials) => Promise<void>;
}

/** The sign-in screen, which switches to account creation with one click. */
export function AuthForm({ onSignIn, onSignUp }: Props) {
  const [mode, setMode] = useState<Mode>('signIn');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  // Checked by default: most people open their backlog on their own devices.
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const signingUp = mode === 'signUp';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await (signingUp ? onSignUp : onSignIn)({ username, password, remember });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.');
      setSubmitting(false);
    }
  }

  return (
    <form
      className="auth-form"
      onSubmit={handleSubmit}
      aria-label={signingUp ? 'Create account' : 'Sign in'}
    >
      <h2>{signingUp ? 'Create an account' : 'Sign in'}</h2>
      <label>
        Username
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          required
          {...(signingUp && { minLength: 3, maxLength: 32, pattern: '[A-Za-z0-9_.\\-]+' })}
        />
      </label>
      <label>
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={signingUp ? 'new-password' : 'current-password'}
          required
          {...(signingUp && { minLength: 8 })}
        />
      </label>
      {signingUp && (
        <p className="auth-form__hint">
          Usernames use letters, numbers, dots, dashes, or underscores. Passwords need 8 or more
          characters.
        </p>
      )}
      <label className="auth-form__remember">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        Keep me signed in on this device
      </label>
      {error && (
        <p className="auth-form__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={submitting}>
        {signingUp ? 'Create account' : 'Sign in'}
      </button>
      <p className="auth-form__switch">
        {signingUp ? 'Already have an account?' : 'New here?'}{' '}
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setMode(signingUp ? 'signIn' : 'signUp');
            setError('');
          }}
        >
          {signingUp ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </form>
  );
}
