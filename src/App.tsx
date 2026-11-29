import { useEffect, useState } from 'react';
import { httpApi, type BacklogApi, type Credentials, type User } from './api';
import { Backlog } from './Backlog';
import { AuthForm } from './components/AuthForm';

interface Props {
  api?: BacklogApi;
  clock?: () => Date;
}

const systemClock = () => new Date();

type Session = { state: 'checking' } | { state: 'signedOut' } | { state: 'signedIn'; user: User };

export default function App({ api = httpApi, clock = systemClock }: Props) {
  const [session, setSession] = useState<Session>({ state: 'checking' });

  // A remembered session cookie signs the user in without showing the form.
  useEffect(() => {
    let cancelled = false;
    api
      .currentUser()
      .catch(() => null)
      .then((user) => {
        if (!cancelled) setSession(user ? { state: 'signedIn', user } : { state: 'signedOut' });
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function signIn(credentials: Credentials) {
    setSession({ state: 'signedIn', user: await api.signIn(credentials) });
  }

  async function signUp(credentials: Credentials) {
    setSession({ state: 'signedIn', user: await api.signUp(credentials) });
  }

  async function signOut() {
    await api.signOut().catch(() => undefined);
    setSession({ state: 'signedOut' });
  }

  return (
    <main className="app">
      <header className="header">
        <h1>My Backlog</h1>
        {session.state === 'signedIn' && (
          <p className="header__account">
            Signed in as <strong>{session.user.username}</strong>{' '}
            <button type="button" className="button--quiet" onClick={signOut}>
              Sign out
            </button>
          </p>
        )}
      </header>

      {session.state === 'checking' && <p className="empty">Loading…</p>}
      {session.state === 'signedOut' && <AuthForm onSignIn={signIn} onSignUp={signUp} />}
      {session.state === 'signedIn' && (
        // Keyed by user so nothing from one account's view survives into the next.
        <Backlog
          key={session.user.id}
          api={api}
          clock={clock}
          onSessionEnded={() => setSession({ state: 'signedOut' })}
        />
      )}
    </main>
  );
}
