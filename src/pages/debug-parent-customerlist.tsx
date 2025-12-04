import React, { useEffect, useState } from 'react';
import { API_BASE } from '../utils/api';

export default function DebugParentCustomerListHyphen() {
  const [loading, setLoading] = useState(false);
  const [lastFetchedAt, setLastFetchedAt] = useState<string | null>(null);
  const [raw, setRaw] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchGet = async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch(`${API_BASE}/get_parent_customerlist`);
      const text = await res.text().catch(()=> '');
      let parsed: any = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      setRaw(parsed);
      setLastFetchedAt(new Date().toISOString());
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setRaw(null);
    } finally { setLoading(false); }
  };

  const fetchPost = async () => {
    setLoading(true); setError(null);
    try {
      const payload = { currentPage: 1, queryPerPage: 200, searchString: '' };
      const res = await fetch(`${API_BASE}/get_parent_customerlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const text = await res.text().catch(()=> '');
      let parsed: any = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
      setRaw(parsed);
      setLastFetchedAt(new Date().toISOString());
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setRaw(null);
    } finally { setLoading(false); }
  };

  const getParentList = (r: any): any[] => {
    if (!r) return [];
    if (Array.isArray(r)) return r;
    if (Array.isArray(r.parent_customer_list)) return r.parent_customer_list;
    if (Array.isArray(r.data)) return r.data;
    if (Array.isArray(r.content)) return r.content;
    if (Array.isArray(r.child_customer_list)) {
      const groups: Record<string, any[]> = {};
      for (const ch of r.child_customer_list) {
        const pid = String(ch.parent_id ?? ch.parentId ?? ch.parent ?? 'unknown');
        groups[pid] = groups[pid] || [];
        groups[pid].push(ch);
      }
      return Object.keys(groups).map(pid => ({ parent_id: pid, child_customer_list: groups[pid] }));
    }
    for (const k of Object.keys(r)) {
      const v = (r as any)[k];
      if (Array.isArray(v)) return v;
      if (v && Array.isArray(v.parent_customer_list)) return v.parent_customer_list;
      if (v && Array.isArray(v.child_customer_list)) {
        const groups: Record<string, any[]> = {};
        for (const ch of v.child_customer_list) {
          const pid = String(ch.parent_id ?? ch.parentId ?? ch.parent ?? 'unknown');
          groups[pid] = groups[pid] || [];
          groups[pid].push(ch);
        }
        return Object.keys(groups).map(pid => ({ parent_id: pid, child_customer_list: groups[pid] }));
      }
    }
    return [];
  };

  useEffect(() => {
    // auto-run POST on mount to mimic normal client behavior
    fetchPost();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parents = getParentList(raw);
  const childCount = parents.reduce((acc, p: any) => acc + (Array.isArray(p.child_customer_list) ? p.child_customer_list.length : 0), 0);

  return (
    <div style={{ padding: 20, fontFamily: 'sans-serif' }}>
      <h2>API Test — /get_parent_customerlist</h2>
      <div style={{ marginBottom: 12 }}>
        <button onClick={fetchGet} disabled={loading} style={{ marginRight: 8 }}>Fetch GET</button>
        <button onClick={fetchPost} disabled={loading}>Fetch POST</button>
        <span style={{ marginLeft: 12 }}>{loading ? 'Loading…' : lastFetchedAt ? `Last: ${lastFetchedAt}` : 'Not fetched'}</span>
      </div>

      {error && <div style={{ color: 'crimson', marginBottom: 12 }}>Error: {error}</div>}

      <div style={{ marginBottom: 12 }}>
        <strong>Summary:</strong>
        <div>Top-level parents found: {parents.length}</div>
        <div>Total child rows found: {childCount}</div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <details style={{ maxWidth: '100%' }}>
          <summary>Show raw response</summary>
          <pre style={{ maxHeight: 400, overflow: 'auto', background: '#f6f6f6', padding: 12 }}>
            {JSON.stringify(raw, null, 2)}
          </pre>
        </details>
      </div>

      <div>
        <details>
          <summary>Parents preview</summary>
          <pre style={{ maxHeight: 400, overflow: 'auto', background: '#fff', padding: 12 }}>
            {JSON.stringify(parents.slice(0,10), null, 2)}
          </pre>
        </details>
      </div>
      <div style={{ marginTop: 16, color: '#666' }}>
        Note: URL is /debug-parent-customerlist — if still inaccessible, restart dev server (npm run dev) and check Next.js console for errors.
      </div>
    </div>
  );
}
