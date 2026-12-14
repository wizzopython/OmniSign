import { randomBytes } from 'node:crypto';
import type { DeviceScreen, PlayerManifest } from '../src/types/signage.ts';
import { matchesTarget } from '../src/utils/playback.ts';
import {
  applyWorkspaceChanges, canApplyWorkspaceChanges, collections, emptyWorkspace, type Workspace, type WorkspaceChange,
} from '../src/utils/workspace.ts';
import { createService, digest, HttpError, json, randomToken, respond, type Environment, type Redis } from './service.ts';

const pairSeconds = 10 * 60;
const deviceSeconds = 180 * 24 * 60 * 60;
const heartbeatSeconds = 40;

function validateId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !/^[\w-]{1,100}$/.test(id)) throw new HttpError(400, 'Invalid record ID.');
}

function isChangeList(value: unknown): value is WorkspaceChange[] {
  if (!Array.isArray(value) || value.length > 3000) return false;
  const seen = new Set<string>();
  return value.every(change => {
    if (!change || !collections.includes(change.collection)) return false;
    validateId(change.id);
    const key = `${change.collection}:${change.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return [change.before, change.after].every(record => record === null ||
      (typeof record === 'object' && record !== null && record.id === change.id));
  });
}

function sanitizedScreen(screen: DeviceScreen): DeviceScreen {
  return { ...screen, pairingCode: '', ipAddress: '', macAddress: '', screenshotUrl: '' };
}

export function createWorkspaceHandler(env: Environment, redis?: Redis) {
  const service = createService(env, redis);
  const { command, key } = service;
  const workspaceKey = key('workspace');
  const pairKey = (id: string) => key(`pair:${id}`);
  const heartbeatKey = (id: string) => key(`heartbeat:${id}`);
  const deviceKey = (token: string) => key(`device:${digest(token)}`);
  const deviceCookie = (id: string) => `omnisign_tv_${digest(id).slice(0, 20)}`;

  async function workspaceSnapshot() {
    const raw = await command(['GET', workspaceKey]) as string | null;
    return { raw, workspace: raw ? { ...emptyWorkspace, ...JSON.parse(raw) } as Workspace : emptyWorkspace };
  }

  async function getWorkspace(request: Request) {
    const user = await service.requireAdmin(request);
    const { workspace } = await workspaceSnapshot();
    const beats = workspace.screens.length
      ? await command(['MGET', ...workspace.screens.map(screen => heartbeatKey(screen.id))]) as (string | null)[]
      : [];
    const online = Object.fromEntries(workspace.screens.map((screen, index) => [screen.id, beats[index] || null]));
    return json({ user, workspace, online });
  }

  async function saveWorkspace(request: Request) {
    await service.requireAdmin(request);
    const { changes } = await service.readJson<{ changes: unknown }>(request);
    if (!isChangeList(changes)) throw new HttpError(400, 'Invalid workspace changes.');
    for (let attempt = 0; attempt < 5; attempt++) {
      const { raw, workspace } = await workspaceSnapshot();
      if (!canApplyWorkspaceChanges(workspace, changes)) {
        throw new HttpError(409, 'Another administrator changed the same record.');
      }
      const next = applyWorkspaceChanges(workspace, changes);
      const serialized = JSON.stringify(next);
      if (Buffer.byteLength(serialized) > 3_000_000) throw new HttpError(413, 'The workspace has reached its storage limit.');
      if (serialized === raw || await command(['EVAL', `
        local previous = redis.call('GET', KEYS[1]) or ''
        if previous ~= ARGV[1] then return 0 end
        redis.call('SET', KEYS[1], ARGV[2])
        return 1
      `, 1, workspaceKey, raw ?? '', serialized]) === 1) return json({ workspace: next });
    }
    throw new HttpError(503, 'The workspace is busy. Your changes can be retried.');
  }

  async function issuePairCode(request: Request) {
    await service.requireAdmin(request);
    const { screenId } = await service.readJson<{ screenId?: string }>(request);
    validateId(screenId);
    const { workspace } = await workspaceSnapshot();
    if (!workspace.screens.some(screen => screen.id === screenId)) throw new HttpError(404, 'Save this display before pairing it.');
    const code = randomBytes(6).toString('hex').toUpperCase();
    await command(['SET', pairKey(screenId), digest(code), 'EX', pairSeconds]);
    return json({ code: `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`, expiresIn: pairSeconds });
  }

  async function pair(request: Request) {
    const { screenId, code } = await service.readJson<{ screenId?: string; code?: string }>(request);
    validateId(screenId);
    const normalized = typeof code === 'string' ? code.replace(/[\s-]/g, '').toUpperCase() : '';
    if (!/^[A-F0-9]{12}$/.test(normalized)) throw new HttpError(400, 'Enter the 12-character pairing code.');
    await service.limit(request, 'pair', 30, 5 * 60);
    const { workspace } = await workspaceSnapshot();
    if (!workspace.screens.some(screen => screen.id === screenId)) throw new HttpError(404, 'This display is no longer registered.');
    const token = randomToken();
    const accepted = await command(['EVAL', `
      if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
      redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
      redis.call('DEL', KEYS[1])
      return 1
    `, 2, pairKey(screenId), deviceKey(token), digest(normalized), screenId, deviceSeconds]);
    if (accepted !== 1) throw new HttpError(403, 'Pairing code expired or is incorrect. Create a new code in the admin panel.');
    return json({ ok: true }, 200, { 'Set-Cookie': service.setCookie(request, deviceCookie(screenId), token, deviceSeconds) });
  }

  async function player(request: Request, params: URLSearchParams) {
    const screenId = params.get('screen');
    validateId(screenId);
    const token = service.cookie(request, deviceCookie(screenId));
    if (!token || await command(['GET', deviceKey(token)]) !== screenId) {
      throw new HttpError(401, 'Pair this browser with the TV display.');
    }
    const { workspace } = await workspaceSnapshot();
    const screen = workspace.screens.find(item => item.id === screenId);
    if (!screen) throw new HttpError(404, 'This display has been removed.');

    if (params.get('heartbeat') === '1') {
      await command(['SET', heartbeatKey(screenId), new Date().toISOString(), 'EX', heartbeatSeconds]);
    }
    const schedules = workspace.schedules.filter(schedule => matchesTarget(screen, schedule.targetType, schedule.targets));
    const layoutIds = new Set([screen.assignedLayoutId || workspace.layouts[0]?.id, ...schedules.map(schedule => schedule.layoutId)]);
    const layouts = workspace.layouts.filter(layout => layoutIds.has(layout.id));
    const assetIds = new Set([
      ...(screen.playlistClips || []).map(clip => clip.assetId),
      ...layouts.flatMap(layout => layout.zones.map(zone => zone.contentId)),
    ]);
    const manifest: PlayerManifest = {
      screen: sanitizedScreen(screen), schedules, layouts,
      assets: workspace.assets.filter(asset => assetIds.has(asset.id)),
    };
    const revision = digest(JSON.stringify(manifest));
    return json(params.get('revision') === revision ? { revision } : { revision, manifest });
  }

  return (request: Request) => respond(async () => {
    const params = new URL(request.url).searchParams;
    const action = params.get('action');
    if (request.method === 'GET') {
      if (action === 'workspace') return getWorkspace(request);
      if (action === 'player') return player(request, params);
    }
    if (request.method === 'POST') {
      if (action === 'login') return service.login(request, await service.readJson(request));
      if (action === 'logout') {
        await service.readJson(request);
        return service.logout(request);
      }
      if (action === 'save') return saveWorkspace(request);
      if (action === 'pair-code') return issuePairCode(request);
      if (action === 'pair') return pair(request);
    }
    throw new HttpError(404, 'Unknown OmniSign operation.');
  });
}
