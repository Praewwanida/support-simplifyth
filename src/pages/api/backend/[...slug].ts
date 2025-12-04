import type { NextApiRequest, NextApiResponse } from 'next';

// Minimal proxy handler forwarding method/headers/body to backend and returning response.
// NOTE: keep this file under src/pages/api/backend/[...slug].ts so browser can call /api/backend/<path>
const BACKEND_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://fastapi.simplifyth.com:8083';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const slug = (req.query.slug as string[]) || [];
    const path = slug.join('/');
    // preserve query string if present
    const qs = Object.keys(req.query || {})
      .filter(k => k !== 'slug')
      .map(k => `${encodeURIComponent(k)}=${encodeURIComponent(String((req.query as any)[k]))}`)
      .join('&');
    const targetUrl = `${BACKEND_BASE.replace(/\/$/, '')}/${path}${qs ? `?${qs}` : ''}`;

    // Build headers to forward but avoid Host and some Node/Next internal headers
    const forwardHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (!v) continue;
      const lk = k.toLowerCase();
      if (lk === 'host' || lk === 'connection' || lk.startsWith('x-vercel') || lk.startsWith('x-now') ) continue;
      // If header value is array, join
      forwardHeaders[k] = Array.isArray(v) ? v.join(',') : String(v);
    }

    // Prepare fetch options
    const method = req.method || 'GET';
    const fetchOptions: any = { method, headers: forwardHeaders };

    // Stream body for non-GET/HEAD
    if (method !== 'GET' && method !== 'HEAD') {
      // Next.js may already parsed body; prefer raw body if available
      fetchOptions.body = req.body && typeof req.body !== 'string' ? JSON.stringify(req.body) : req.body;
      // ensure Content-Type is set (if missing)
      if (!fetchOptions.headers['content-type']) fetchOptions.headers['content-type'] = 'application/json';
    }

    const backendRes = await fetch(targetUrl, fetchOptions);

    // stream response back to client
    const buffer = await backendRes.arrayBuffer();
    // copy backend headers except hop-by-hop ones
    backendRes.headers.forEach((val, key) => {
      const lk = key.toLowerCase();
      if (['transfer-encoding', 'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'upgrade'].includes(lk)) return;
      res.setHeader(key, val);
    });

    // allow browser to call this endpoint (same-origin so typically fine, but explicit header safe)
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

    res.status(backendRes.status);
    res.send(Buffer.from(buffer));
  } catch (err: any) {
    console.error('[api/backend proxy] error', err);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(500).json({ error: 'proxy_error', detail: String(err?.message ?? err) });
  }
}
