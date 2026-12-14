export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function apiRequest<T>(operation: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  const endpoint = operation === 'presign' ? '/api/s3-presign' : `/api/omnisign?action=${operation}`;
  const response = await fetch(endpoint, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    ...(data === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw new ApiError(response.status, result?.error || 'The OmniSign service could not complete the request.');
  }
  return result as T;
}

export const demoMode = import.meta.env.DEV && import.meta.env.VITE_OMNISIGN_DEMO === 'true';
