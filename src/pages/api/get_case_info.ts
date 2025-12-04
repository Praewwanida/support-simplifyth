import type { NextApiRequest, NextApiResponse } from 'next';

// Server-side proxy to backend /get_case_info to avoid browser CORS.
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const API_BASE = process.env.API_BASE || 'https://fastapi.simplifyth.com:8083';
  try {
    const backendRes = await fetch(`${API_BASE}/get_case_info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body ?? {}),
    });
    const status = backendRes.status;
    const contentType = backendRes.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await backendRes.json().catch(() => null);
      return res.status(status).json(data);
    } else {
      const text = await backendRes.text().catch(() => '');
      res.status(status).setHeader('Content-Type', 'text/plain');
      return res.send(text);
    }
  } catch (err: any) {
    return res.status(500).json({ error: String(err?.message || err) });
  }
}
