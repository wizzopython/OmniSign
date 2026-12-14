import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export type Environment = Record<string, string | undefined>;
export type Redis = (command: (string | number)[]) => Promise<unknown>;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export const digest = (input: string) => createHash('sha256').update(input).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
export const secureEqual = (left: string, right: string) =>
  timingSafeEqual(Buffer.from(digest(left), 'hex'), Buffer.from(digest(right), 'hex'));

export function createService(env: Environment, redis?: Redis) {
  const command: Redis = redis ?? (async args => {
    const url = env.UPSTASH_REDIS_REST_URL;
    const token = env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) throw new HttpError(503, 'Cloud storage for workspace data is not configured.');
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new HttpError(503, 'Workspace data is temporarily unavailable.');
    const result = await response.json();
    if (result.error) throw new HttpError(503, 'Workspace data is temporarily unavailable.');
    return result.result;
  });

  const key = (name: string) => `omnisign:${env.OMNISIGN_WORKSPACE_KEY || 'main'}:${name}`;
  const adminCookie = 'omnisign_admin';
  const adminSessionSeconds = 12 * 60 * 60;

  function cookie(request: Request, name: string) {
    const match = request.headers.get('cookie')?.split(';').map(part => part.trim())
      .find(part => part.startsWith(`${name}=`));
    const value = match?.slice(name.length + 1);
    return value && /^[\w-]{43}$/.test(value) ? value : null;
  }

  function setCookie(request: Request, name: string, value: string, seconds: number) {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname);
    const secure = local && new URL(request.url).protocol === 'http:' ? '' : '; Secure';
    return `${name}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure}`;
  }

  function requireAdminConfig() {
    if (!env.OMNISIGN_ADMIN_EMAIL || !env.OMNISIGN_ADMIN_PASSWORD || env.OMNISIGN_ADMIN_PASSWORD.length < 16) {
      throw new HttpError(503, 'Configure the OmniSign admin email and a password of at least 16 characters.');
    }
    return {
      id: 'cloud-admin',
      name: env.OMNISIGN_ADMIN_NAME || 'OmniSign Admin',
      email: env.OMNISIGN_ADMIN_EMAIL,
      role: 'super_admin' as const,
      department: 'Administration',
      avatar: '',
    };
  }

  const adminKey = (token: string) => key(`admin:${digest(token)}`);

  async function requireAdmin(request: Request) {
    const admin = requireAdminConfig();
    const token = cookie(request, adminCookie);
    const session = token ? await command(['GET', adminKey(token)]) : null;
    const credential = digest(`${admin.email.toLowerCase()}\n${env.OMNISIGN_ADMIN_PASSWORD}`);
    if (typeof session !== 'string' || !secureEqual(session, credential)) {
      throw new HttpError(401, 'Sign in as the workspace administrator.');
    }
    return admin;
  }

  async function limit(request: Request, group: string, max: number, seconds: number) {
    const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0].trim() || 'local';
    const count = await command(['EVAL', `
      local count = redis.call('INCR', KEYS[1])
      if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
      return count
    `, 1, key(`limit:${group}:${digest(ip)}`), seconds]);
    if (Number(count) > max) throw new HttpError(429, 'Too many attempts. Try again later.');
  }

  async function login(request: Request, data: { email?: string; password?: string }) {
    const admin = requireAdminConfig();
    await limit(request, 'login', 10, 15 * 60);
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    const credential = digest(`${admin.email.toLowerCase()}\n${env.OMNISIGN_ADMIN_PASSWORD}`);
    if (!secureEqual(digest(`${email}\n${password}`), credential)) {
      throw new HttpError(401, 'Email or password is incorrect.');
    }
    const old = cookie(request, adminCookie);
    if (old) await command(['DEL', adminKey(old)]);
    const token = randomToken();
    await command(['SET', adminKey(token), credential, 'EX', adminSessionSeconds]);
    return json({ user: admin }, 200, { 'Set-Cookie': setCookie(request, adminCookie, token, adminSessionSeconds) });
  }

  async function logout(request: Request) {
    const token = cookie(request, adminCookie);
    if (token) await command(['DEL', adminKey(token)]);
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie(request, adminCookie, '', 0) });
  }

  async function readJson<T>(request: Request): Promise<T> {
    if (request.method !== 'POST') throw new HttpError(405, 'Use POST for this operation.');
    const origin = env.OMNISIGN_ORIGIN || new URL(request.url).origin;
    if (request.headers.get('origin') !== origin ||
      request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      throw new HttpError(403, 'Send this request from the OmniSign app.');
    }
    const body = await request.text();
    if (Buffer.byteLength(body) > 3_000_000) throw new HttpError(413, 'This change is too large to save at once.');
    try {
      const data = JSON.parse(body);
      if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error();
      return data;
    } catch {
      throw new HttpError(400, 'The request contains invalid data.');
    }
  }

  return { command, key, cookie, setCookie, requireAdmin, login, logout, limit, readJson };
}

export async function respond(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('OmniSign request failed', error instanceof Error ? error.name : 'Unknown error');
    return json({ error: 'The OmniSign service could not complete the request.' }, 503);
  }
}
