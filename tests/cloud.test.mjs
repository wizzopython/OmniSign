import assert from 'node:assert/strict';
import test from 'node:test';
import { createUploadHandler } from '../api/s3-presign.ts';
import { createWorkspaceHandler } from '../server/workspace.ts';
import { activeSchedule } from '../src/utils/playback.ts';
import { emptyWorkspace, workspaceChanges } from '../src/utils/workspace.ts';

const env = {
  OMNISIGN_ADMIN_EMAIL: 'admin@example.test',
  OMNISIGN_ADMIN_PASSWORD: 'test-only-random-password',
  OMNISIGN_S3_BUCKET: 'test-bucket',
  OMNISIGN_S3_REGION: 'us-east-1',
  OMNISIGN_S3_ACCESS_KEY_ID: 'TESTKEY',
  OMNISIGN_S3_SECRET_ACCESS_KEY: 'test-only-signing-key',
  OMNISIGN_MEDIA_BASE_URL: 'https://media.example.test',
};

function memoryRedis() {
  const data = new Map();
  return async ([command, ...args]) => {
    switch (command) {
      case 'GET': return data.get(args[0]) ?? null;
      case 'MGET': return args.map(key => data.get(key) ?? null);
      case 'DEL': return Number(data.delete(args[0]));
      case 'SET': data.set(args[0], args[1]); return 'OK';
      case 'EVAL': {
        const [script, count, key, ...parameters] = args;
        if (script.includes("'INCR'")) {
          const count = (data.get(key) ?? 0) + 1;
          data.set(key, count);
          return count;
        }
        if (count === 2) {
          const [deviceKey, digest, screenId] = parameters;
          if (data.get(key) !== digest) return 0;
          data.set(deviceKey, screenId);
          data.delete(key);
          return 1;
        }
        const [expected, next] = parameters;
        if ((data.get(key) ?? '') !== expected) return 0;
        data.set(key, next);
        return 1;
      }
      default: throw new Error(`Unexpected test command: ${command}`);
    }
  };
}

const screen = {
  id: 'scr-one',
  name: 'Lobby TV',
  group: 'Lobby',
  tags: ['Reception'],
  assignedLayoutId: 'layout-one',
  playbackMode: 'layout',
  pairingCode: 'legacy-pin',
  ipAddress: '192.0.2.10',
};
const layout = {
  id: 'layout-one',
  name: 'Lobby Info',
  zones: [{ id: 'zone-one', contentId: 'asset-one' }],
};
const asset = { id: 'asset-one', url: 'https://media.example.test/sample.mp4' };

test('admin auth, pairing, separate player updates, revisions, and upload policy', async () => {
  const redis = memoryRedis();
  const app = createWorkspaceHandler(env, redis);
  const presign = createUploadHandler(env, redis);
  const origin = 'https://signage.example.test';
  const request = (action, body, cookie, handler = app, from = origin) => handler(new Request(
    `${origin}/api/omnisign?action=${action}`,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: from, ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(cookie && { cookie }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  ));
  const login = { email: env.OMNISIGN_ADMIN_EMAIL, password: env.OMNISIGN_ADMIN_PASSWORD };

  assert.equal((await request('workspace')).status, 401);
  assert.equal((await request('login', login, null, app, 'https://another.example.test')).status, 403);
  const session = await request('login', login);
  assert.equal(session.status, 200);
  const adminCookie = session.headers.get('set-cookie').split(';')[0];
  assert.match(session.headers.get('set-cookie'), /HttpOnly; SameSite=Strict;.*Secure/);

  const workspace = { ...emptyWorkspace, screens: [screen], assets: [asset], layouts: [layout] };
  const initial = workspaceChanges(emptyWorkspace, workspace);
  assert.equal((await request('save', { changes: initial }, adminCookie)).status, 200);
  assert.equal((await request('save', { changes: initial }, adminCookie)).status, 200);
  assert.equal((await request('player&screen=scr-one', undefined, adminCookie)).status, 401);
  const codeResponse = await request('pair-code', { screenId: screen.id }, adminCookie);
  const { code } = await codeResponse.json();
  const paired = await request('pair', { screenId: screen.id, code });
  assert.equal(paired.status, 200);
  const tvCookie = paired.headers.get('set-cookie').split(';')[0];
  assert.equal((await request('pair', { screenId: screen.id, code })).status, 403);
  assert.equal((await request('workspace', undefined, tvCookie)).status, 401);
  assert.equal((await request('player&screen=scr-other', undefined, tvCookie)).status, 401);

  const first = await (await request('player&screen=scr-one&heartbeat=1', undefined, tvCookie)).json();
  assert.equal(first.manifest.screen.name, screen.name);
  assert.equal(first.manifest.screen.pairingCode, '');
  assert.deepEqual(first.manifest.assets, [asset]);
  assert.ok((await (await request('workspace', undefined, adminCookie)).json()).online[screen.id]);
  const cached = await (await request(`player&screen=scr-one&revision=${first.revision}`, undefined, tvCookie)).json();
  assert.equal(cached.manifest, undefined);

  const updated = { ...workspace, screens: [{ ...screen, playbackMode: 'playlist', playlistClips: [{ id: 'clip-one', assetId: asset.id, durationSec: 10 }] }] };
  assert.equal((await request('save', { changes: workspaceChanges(workspace, updated) }, adminCookie)).status, 200);
  const conflicting = workspaceChanges(workspace, { ...workspace, screens: [{ ...screen, name: 'Outdated edit' }] });
  assert.equal((await request('save', { changes: conflicting }, adminCookie)).status, 409);
  const refreshed = await (await request(`player&screen=scr-one&revision=${first.revision}`, undefined, tvCookie)).json();
  assert.equal(refreshed.manifest.screen.playbackMode, 'playlist');

  const media = { folder: 'media', type: 'video/mp4', size: 4_900_000 };
  assert.equal((await request('s3', media, tvCookie, presign)).status, 401);
  assert.equal((await request('s3', { ...media, size: 50_000_001 }, adminCookie, presign)).status, 400);
  assert.equal((await request('s3', { ...media, type: 'image/svg+xml' }, adminCookie, presign)).status, 400);
  const signed = await (await request('s3', media, adminCookie, presign)).json();
  assert.ok(signed.publicUrl.startsWith('https://media.example.test/omnisign/main/media/'));
  const policyField = Object.keys(signed.fields).find(key => key.toLowerCase() === 'policy');
  const policy = JSON.parse(Buffer.from(signed.fields[policyField], 'base64').toString());
  assert.ok(policy.conditions.some(condition => Array.isArray(condition) &&
    condition[0] === 'content-length-range' && condition[1] === media.size && condition[2] === media.size));
  assert.ok(policy.conditions.some(condition => Array.isArray(condition) &&
    condition[0] === 'eq' && condition[1] === '$Content-Type' && condition[2] === media.type));
  assert.equal(JSON.stringify(signed).includes(env.OMNISIGN_S3_SECRET_ACCESS_KEY), false);

  const removed = { ...updated, screens: [] };
  assert.equal((await request('save', { changes: workspaceChanges(updated, removed) }, adminCookie)).status, 200);
  assert.equal((await request('player&screen=scr-one', undefined, tvCookie)).status, 404);
  assert.equal((await request('logout', {}, adminCookie)).status, 200);
  assert.equal((await request('workspace', undefined, adminCookie)).status, 401);
});

test('schedules honor priority, group targets, and the start day of an overnight slot', () => {
  const monday = new Date(2026, 11, 14, 23, 30);
  const tuesday = new Date(2026, 11, 15, 1, 30);
  const standard = {
    id: 'standard', startDate: '2026-12-14', endDate: '2026-12-14', startTime: '22:00',
    endTime: '02:00', daysOfWeek: [1], priority: 'standard', targetType: 'group', targets: ['Lobby'], isActive: true,
  };
  const high = { ...standard, id: 'high', priority: 'high_yield' };
  assert.equal(activeSchedule(screen, [standard, high], monday).id, high.id);
  assert.equal(activeSchedule(screen, [standard], tuesday).id, standard.id);
  assert.equal(activeSchedule(screen, [standard], new Date(2026, 11, 15, 2, 0)), undefined);
  assert.equal(activeSchedule({ ...screen, group: 'Office' }, [standard], monday), undefined);
});
