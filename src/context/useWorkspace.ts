import { useEffect, useRef, useState, type SetStateAction } from 'react';
import { ApiError, apiRequest } from '../utils/api';
import { applyWorkspaceChanges, canApplyWorkspaceChanges, collections, workspaceChanges, type Workspace } from '../utils/workspace';
import type { UserAccount } from '../types/signage';

export interface CloudSession {
  workspace: Workspace;
  user: UserAccount;
  online: Record<string, string | null>;
}

const legacyKey = (collection: keyof Workspace) => collection === 'auditLogs' ? 'omnisign_audit' : `omnisign_${collection}`;

export function readLegacyWorkspace(defaults: Workspace): Workspace {
  const workspace = { ...defaults };
  for (const collection of collections) {
    try {
      const data = JSON.parse(localStorage.getItem(legacyKey(collection)) || 'null');
      if (Array.isArray(data)) Object.assign(workspace, { [collection]: data });
    } catch {
      // Use the defaults when a locally saved collection is unreadable.
    }
  }
  return workspace;
}

export function useWorkspace(
  initial: Workspace,
  cloudSession?: CloudSession,
  onCloudNotice?: (message: string, unauthorized?: boolean) => void,
) {
  const [workspace, renderWorkspace] = useState(initial);
  const [online, setOnline] = useState(cloudSession?.online ?? {});
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'retrying'>('saved');
  const current = useRef(initial);
  const confirmed = useRef(initial);
  const activeSave = useRef<Promise<void> | null>(null);
  const notice = useRef(onCloudNotice);
  notice.current = onCloudNotice;

  function replace(next: Workspace) {
    current.current = next;
    renderWorkspace(next);
  }

  function update(next: SetStateAction<Workspace>) {
    replace(typeof next === 'function' ? next(current.current) : next);
    if (cloudSession) setSaveStatus('saving');
  }

  function setCollection<K extends keyof Workspace>(collection: K) {
    return (action: SetStateAction<Workspace[K]>) => update(previous => ({
      ...previous,
      [collection]: typeof action === 'function' ? action(previous[collection]) : action,
    }));
  }

  function acceptSnapshot(server: Workspace, changesSinceRequest: ReturnType<typeof workspaceChanges>) {
    const canApply = canApplyWorkspaceChanges(server, changesSinceRequest);
    confirmed.current = server;
    replace(canApply ? applyWorkspaceChanges(server, changesSinceRequest) : server);
    setSaveStatus(canApply && changesSinceRequest.length ? 'saving' : 'saved');
    return canApply;
  }

  async function flush() {
    if (!cloudSession) return;
    if (activeSave.current) await activeSave.current;
    const snapshot = current.current;
    const changes = workspaceChanges(confirmed.current, snapshot);
    if (changes.length === 0) {
      setSaveStatus('saved');
      return;
    }
    setSaveStatus('saving');
    const save = async () => {
      try {
        const result = await apiRequest<{ workspace: Workspace }>('save', { changes }, AbortSignal.timeout(12_000));
        const pending = workspaceChanges(snapshot, current.current);
        if (!acceptSnapshot(result.workspace, pending)) {
          notice.current?.('Another administrator edited the same records. Reapply the latest changes.');
        }
      } catch (error) {
        const apiError = error instanceof ApiError ? error : null;
        if (apiError?.status === 409) {
          try {
            const result = await apiRequest<CloudSession>('workspace', undefined, AbortSignal.timeout(12_000));
            const unsent = workspaceChanges(snapshot, current.current);
            acceptSnapshot(result.workspace, unsent);
            setOnline(result.online);
            notice.current?.('Another administrator edited the same records. The conflicting changes were not applied.');
          } catch {
            setSaveStatus('retrying');
          }
        } else {
          setSaveStatus('retrying');
          if (apiError?.status === 401) notice.current?.(apiError.message, true);
        }
        throw error;
      }
    };
    const pending = save();
    activeSave.current = pending;
    try {
      await pending;
    } finally {
      if (activeSave.current === pending) activeSave.current = null;
    }
  }

  useEffect(() => {
    if (cloudSession) {
      if (saveStatus === 'saved') return;
      const timer = window.setTimeout(() => { void flush().catch(() => {}); }, saveStatus === 'retrying' ? 5000 : 250);
      return () => window.clearTimeout(timer);
    }
    for (const collection of collections) {
      try {
        localStorage.setItem(legacyKey(collection), JSON.stringify(workspace[collection]));
      } catch {
        // The in-browser demo still works if local persistence is unavailable.
      }
    }
  }, [workspace, saveStatus, cloudSession]);

  useEffect(() => {
    if (!cloudSession) {
      const syncStorage = (event: StorageEvent) => {
        const collection = collections.find(name => legacyKey(name) === event.key);
        if (collection && event.newValue) {
          try {
            const value = JSON.parse(event.newValue);
            if (Array.isArray(value)) replace({ ...current.current, [collection]: value });
          } catch {
            // Ignore an unreadable update from another tab.
          }
        }
      };
      window.addEventListener('storage', syncStorage);
      return () => window.removeEventListener('storage', syncStorage);
    }

    let stopped = false;
    let controller: AbortController | undefined;
    const refresh = async () => {
      if (controller || activeSave.current || workspaceChanges(confirmed.current, current.current).length) return;
      controller = new AbortController();
      const baseline = confirmed.current;
      try {
        const result = await apiRequest<CloudSession>('workspace', undefined, controller.signal);
        if (stopped) return;
        setOnline(result.online);
        if (!activeSave.current && confirmed.current === baseline &&
            !workspaceChanges(baseline, current.current).length &&
            workspaceChanges(baseline, result.workspace).length) {
          confirmed.current = result.workspace;
          replace(result.workspace);
        }
      } catch (error) {
        if (!stopped && error instanceof ApiError && error.status === 401) notice.current?.(error.message, true);
      } finally {
        controller = undefined;
      }
    };
    const timer = window.setInterval(refresh, 10_000);
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      if (workspaceChanges(confirmed.current, current.current).length) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener('beforeunload', warnUnsaved);
    return () => {
      stopped = true;
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener('beforeunload', warnUnsaved);
    };
  }, [cloudSession]);

  return { workspace, setCollection, update, flush, online, saveStatus };
}
