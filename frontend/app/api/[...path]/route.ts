import { handleMockRequest } from '../../../mock/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function proxyToBackend(request: Request, backendBase: string): Promise<Response> {
  const url = new URL(request.url);
  const targetUrl = `${backendBase.replace(/\/$/, '')}${url.pathname}${url.search}`;

  const headers = new Headers();
  const forwardHeaders = [
    'accept',
    'authorization',
    'content-type',
    'cookie',
    'idempotency-key',
    'origin',
    'sec-fetch-site',
  ];
  const anonymousIntake = ['/api/threats/submit', '/api/midnight/membership'].includes(url.pathname);
  for (const name of forwardHeaders) {
    if (anonymousIntake && (name === 'cookie' || name === 'authorization')) continue;
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const host = request.headers.get('host');
  if (host) {
    headers.set('x-forwarded-host', host);
  }
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const upstream = await fetch(targetUrl, {
    method: request.method,
    headers,
    body: body && body.byteLength > 0 ? body : undefined,
    cache: 'no-store',
  });

  const responseHeaders = new Headers();
  const contentType = upstream.headers.get('content-type');
  if (contentType) responseHeaders.set('content-type', contentType);
  responseHeaders.set('cache-control', 'no-store');

  const setCookies =
    typeof upstream.headers.getSetCookie === 'function'
      ? upstream.headers.getSetCookie()
      : [];
  for (const cookie of setCookies) {
    responseHeaders.append('set-cookie', cookie);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

async function routeHandler(request: Request): Promise<Response> {
  const backendUrl = process.env.BACKEND_URL?.trim();
  if (backendUrl) {
    try {
      return await proxyToBackend(request, backendUrl);
    } catch {
      return Response.json({ error: 'CyberShield backend is temporarily unavailable.' }, { status: 502 });
    }
  }
  return handleMockRequest(request);
}

export const GET = routeHandler;
export const POST = routeHandler;
export const PATCH = routeHandler;
