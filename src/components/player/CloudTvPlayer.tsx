import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiRequest } from '../../utils/api';
import type { PlayerManifest } from '../../types/signage';
import { StandaloneTvPlayer } from './StandaloneTvPlayer';

export default function CloudTvPlayer({ screenId }: { screenId: string }) {
  const [manifest, setManifest] = useState<PlayerManifest>();
  const [pairRequired, setPairRequired] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [pairingVersion, setPairingVersion] = useState(0);
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState('');
  const revision = useRef('');
  const action = useRef<{ restart?: string; refresh?: string } | undefined>(undefined);

  useEffect(() => {
    let stopped = false;
    let heartbeat = 0;
    let timer: number | undefined;
    let controller: AbortController | undefined;
    const poll = async () => {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller?.abort(), 10_000);
      try {
        const params = new URLSearchParams({ screen: screenId, revision: revision.current });
        if (Date.now() >= heartbeat) params.set('heartbeat', '1');
        const result = await apiRequest<{ revision: string; manifest?: PlayerManifest }>(
          `player&${params}`, undefined, controller.signal,
        );
        if (stopped) return;
        if (params.has('heartbeat')) heartbeat = Date.now() + 15_000;
        revision.current = result.revision;
        setError('');
        if (result.manifest) {
          const { playerRestartId: restart, playerRefreshId: refresh } = result.manifest.screen;
          const reload = action.current && action.current.restart !== restart && restart;
          action.current = { restart, refresh };
          if (reload) {
            window.location.reload();
            return;
          }
          setManifest(result.manifest);
        }
      } catch (error) {
        if (stopped) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
          revision.current = '';
          action.current = undefined;
          setManifest(undefined);
          setPairRequired(error.status === 401);
          setRemoved(error.status === 404);
          return;
        }
        setError('Connection interrupted. Retrying…');
      } finally {
        window.clearTimeout(timeout);
      }
      if (!stopped) timer = window.setTimeout(poll, 5000);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      controller?.abort();
    };
  }, [screenId, pairingVersion]);

  const pair = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get('code');
    setError('');
    setPairing(true);
    try {
      await apiRequest('pair', { screenId, code }, AbortSignal.timeout(12_000));
      setPairRequired(false);
      setPairingVersion(version => version + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Unable to pair this TV.');
    } finally {
      setPairing(false);
    }
  };

  if (manifest) return <StandaloneTvPlayer key={manifest.screen.playerRefreshId || screenId} {...manifest} />;

  return (
    <main className="grid min-h-screen place-items-center bg-slate-950 p-6 text-white">
      {pairRequired ? (
        <form onSubmit={pair} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-6">
          <h1 className="text-2xl font-bold">Pair this TV</h1>
          <p className="text-sm text-slate-300">Open this display in the admin panel and generate a pairing code.</p>
          <label className="block text-sm font-semibold" htmlFor="tv-code">Pairing code</label>
          <input id="tv-code" name="code" placeholder="XXXX-XXXX-XXXX" autoCapitalize="characters" spellCheck={false}
            autoComplete="off" required maxLength={20} className="w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-3 font-mono uppercase" />
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          <button disabled={pairing} className="w-full rounded-lg bg-blue-600 py-2.5 font-bold disabled:opacity-50">
            {pairing ? 'Pairing…' : 'Pair TV'}
          </button>
        </form>
      ) : (
        <p role="status" className="text-slate-300">{removed ? 'This display has been removed.' : error || 'Connecting to OmniSign…'}</p>
      )}
    </main>
  );
}
