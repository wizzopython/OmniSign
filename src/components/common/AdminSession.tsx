import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, apiRequest } from '../../utils/api';
import type { CloudSession } from '../../context/useWorkspace';

export default function AdminSession({ children }: {
  children: (session: CloudSession, signOut: () => void) => ReactNode;
}) {
  const [session, setSession] = useState<CloudSession | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<CloudSession>('workspace', undefined, controller.signal)
      .then(setSession)
      .catch(error => {
        if (!controller.signal.aborted && (!(error instanceof ApiError) || error.status !== 401)) {
          setError(error instanceof Error ? error.message : 'Could not open the workspace.');
        }
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const signal = AbortSignal.timeout(12_000);
      await apiRequest('login', { email: fields.get('email'), password: fields.get('password') }, signal);
      setSession(await apiRequest<CloudSession>('workspace', undefined, signal));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  if (session) return children(session, () => setSession(null));

  return (
    <main className="grid min-h-screen place-items-center bg-stone-100 p-6 text-stone-900">
      <form onSubmit={login} className="w-full max-w-sm space-y-5 rounded-2xl border border-stone-200 bg-white p-7 shadow-sm">
        <h1 className="text-2xl font-black">OmniSign Admin</h1>
        <label className="block space-y-1 text-sm font-medium">
          <span>Email</span>
          <input name="email" type="email" autoComplete="username" required disabled={busy}
            className="block w-full rounded-lg border border-stone-300 px-3 py-2.5" />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Password</span>
          <input name="password" type="password" autoComplete="current-password" required disabled={busy}
            className="block w-full rounded-lg border border-stone-300 px-3 py-2.5" />
        </label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-lg bg-orange-700 px-4 py-2.5 font-semibold text-white disabled:opacity-60">
          {busy ? 'Connecting…' : 'Sign in'}
        </button>
      </form>
    </main>
  );
}
