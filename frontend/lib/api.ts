export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  const response = await fetch('/api/' + path, { ...options, headers, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new ApiError(data.error || 'The service request failed.', response.status);
  return data as T;
}

export const post = <T>(path: string, data: object, options: RequestInit = {}) =>
  api<T>(path, { ...options, method: 'POST', body: JSON.stringify(data) });

export const message = (error: unknown) =>
  error instanceof Error ? error.message : 'The request could not be completed.';

export function trackingOptions(token?: string): RequestInit {
  return token ? { headers: { Authorization: 'Bearer ' + token }, credentials: 'omit' } : {};
}

// Demo-only proof source. A Midnight client adapter will supply the live proof package.
export const mockProof = () => 'mock:' + crypto.randomUUID();
