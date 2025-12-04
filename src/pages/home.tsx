import React, { useEffect, useState, useRef, useMemo } from 'react';
import withAuth from '../components/withAuth';
import styles from '../styles/home.module.css';
import Navbar from '../components/navbar';
import { Chart, registerables } from 'chart.js';
import { useRouter } from 'next/router';

const API_BASE = 'https://fastapi.simplifyth.com:8083';

async function apiGetJson(path: string) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json().catch(() => null);
}
async function apiPostJson(path: string, body: any) {
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`POST ${path} failed: ${res.status} ${txt}`);
  }
  return res.json().catch(() => null);
}

let __apiModuleCache: any = null;
const loadApiModule = async () => {
  if (__apiModuleCache !== null) return __apiModuleCache;
  try {
    __apiModuleCache = await import('../utils/api').catch(() => null);
  } catch {
    __apiModuleCache = null;
  }
  return __apiModuleCache;
};

async function callApiDirect(name: string, args: any[] = [], fallbackFn?: (...a: any[]) => Promise<any>) {
  const mod = await loadApiModule();
  try {
    if (mod && typeof mod[name] === 'function') {
      const callArgs = args.length ? args : [{}];
      return await mod[name](...callArgs);
    }
  } catch (e) {
    console.warn(`[callApiDirect] api.${name} threw, falling back:`, e);
  }
  if (typeof fallbackFn === 'function') {
    try {
      return await fallbackFn(...args);
    } catch (e) {
      console.warn(`[callApiDirect] fallback for ${name} failed:`, e);
      return null;
    }
  }
  return null;
}

const Home: React.FC = () => {
  const router = useRouter();
  const chartRef = useRef<Chart | null>(null);
  const secondChartRef = useRef<Chart | null>(null);

  const [caseData, setCaseData] = useState<any[]>([]);
  const [customerList, setCustomerList] = useState<any[]>([]);
  const [ownerList, setOwnerList] = useState<any[]>([]);
  const [statusList, setStatusList] = useState<any[]>([]);
  const [typeList, setTypeList] = useState<any[]>([]);
  const [engineerList, setEngineerList] = useState<any[]>([]);
  const [loadingCases, setLoadingCases] = useState(false);
  const [caseError, setCaseError] = useState<string | null>(null);
  const [selectedCompany, setSelectedCompany] = useState<string>('');
  const [selectedTypeCase, setSelectedTypeCase] = useState<string>('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('');
  const [selectedOwner, setSelectedOwner] = useState<string>('');

  useEffect(() => {
    try { Chart.register(...registerables); } catch (e) {}
  }, []);

  // ---- HELPERS: define BEFORE fetchCases to avoid "used before initialization" issues ----
  const formatDate = (v: any) => {
    if (!v) return 'N/A';
    try {
      const d = new Date(v);
      if (isNaN(d.getTime())) return String(v);
      // use English (US) date format MM/DD/YYYY
      return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
    } catch { return String(v); }
  };

  const displayOrDash = (v: any) => {
    if (v === undefined || v === null) return 'N/A';
    const s = String(v).trim();
    if (!s || s.toLowerCase() === 'n/a') return 'N/A';
    return s;
  };

  // pick first non-empty string
  const pickFirst = (...vals: any[]) => {
    for (const v of vals) {
      if (v === null || v === undefined) continue;
      const s = String(v).trim();
      if (s) return s;
    }
    return '';
  };
  
  // normalize many possible status fields into canonical tokens (closed|open|pending|reopen|approving)
  const getStatusText = (item: any): string => {
    const raw = pickFirst(
      item?.status,
      item?.case_status,
      item?.state,
      item?.approval_status,
      item?.status_name,
      item?.statusName,
      item?.current_status,
      item?.currentStatus,
      item?.caseStatus,
      item?.ticket_status,
      item?.workflow_status,
      item?.stage,
      item?.status?.name,
      item?.status?.value,
      item?.statusCode,
      item?.code
    );
    if (!raw) return '';
    let s = String(raw).trim();
    // map numeric codes or short codes to your canonical catalog
    const map: Record<string, string> = {
      '0': 'open',
      '1': 'pending',
      '2': 'approving',
      '3': 'reopen',
      '4': 'closed',
      '5': 'closed'
    };
    const lower = s.toLowerCase();
    let normalized = map[lower] || map[s] || lower;
    // normalize common variants into the canonical catalog
    if (normalized === 'close') normalized = 'closed';
    if (normalized === 'approval') normalized = 'approving';
    if (normalized === 'approv') normalized = 'approving';
    return normalized;
  };

  const unifyStatus = (s: any) => {
    if (s === null || s === undefined) return '';
    try {
      const v = String(s).trim().toLowerCase();
      if (!v) return '';
      if (v.includes('reopen') || v.includes('re-open') || v.includes('reopened')) return 'reopen';
      if (v.includes('close') || v.includes('closed')) return 'closed';
      if (v.includes('pending')) return 'pending';
      // map any approval-like to 'approving' (exact catalog token)
      if (v.includes('approval') || v.includes('approv') || v === 'approving') return 'approving';
      if (v === 'open' || v === '0' || v === 'opened') return 'open';
      return v;
    } catch { return String(s); }
  };

  // deep search for a status-like primitive anywhere inside an object (shallow recursion, limited depth)
  const extractStatusFromItem = (obj: any, depth = 4): string => {
    if (!obj || depth <= 0) return '';
    // primitives
    if (typeof obj === 'string' || typeof obj === 'number' || typeof obj === 'boolean') {
      const v = String(obj).trim();
      if (!v) return '';
      const token = unifyStatus(v) || (['0','1','2','3','4','5'].includes(v) ? getStatusText({ status: v }) : '');
      if (token) return token;
      // try numeric-coded statuses
      const mapped = getStatusText({ status: v });
      if (mapped) return mapped;
      return '';
    }
    // arrays: try elements
    if (Array.isArray(obj)) {
      for (const el of obj) {
        const found = extractStatusFromItem(el, depth - 1);
        if (found) return found;
      }
      return '';
    }
    // objects: check common keys first
    const keysToTry = ['status','case_status','statusName','status_name','caseStatus','state','approval_status','ticket_status','workflow_status','stage','statusText','status_text','statusCode'];
    for (const k of keysToTry) {
      if (k in obj) {
        const cand = extractStatusFromItem(obj[k], depth - 1);
        if (cand) return cand;
      }
    }
    // then shallow-scan properties
    for (const k of Object.keys(obj)) {
      try {
        const found = extractStatusFromItem(obj[k], depth - 1);
        if (found) return found;
      } catch {}
    }
    return '';
  };

  // canonical status catalog required by backend/ui
  const STATUS_CATALOG = ['closed', 'open', 'pending', 'reopen', 'approving'];
  
  // try to produce one of STATUS_CATALOG tokens from any raw input
  const canonicalizeStatus = (raw: any): string => {
    if (raw === null || raw === undefined) return '';
    try {
      // if raw is an object/array, try deep extraction first
      let candidate = '';
      if (typeof raw === 'object') {
        candidate = extractStatusFromItem(raw) || '';
      }
      // fallback to string form
      const s = String(raw).trim();
      if (!candidate && !s) return '';
      const fromText = candidate || getStatusText({ status: s }) || s;
      const unified = unifyStatus(fromText || '');
       if (STATUS_CATALOG.includes(unified)) return unified;
       // fallback heuristics for common variants
      const lower = String(unified || s).toLowerCase();
      if (lower.includes('reopen') || lower.includes('re-open')) return 'reopen';
      if (lower.includes('close')) return 'closed';
      if (lower.includes('pending')) return 'pending';
      if (lower.includes('approv') || lower.includes('approval')) return 'approving';
      if (lower === 'open' || lower === 'opened' || lower === '0') return 'open';
      // try numeric mapping via getStatusText once more
      const numericMap = getStatusText({ status: s });
      if (numericMap && STATUS_CATALOG.includes(unifyStatus(numericMap))) return unifyStatus(numericMap);
    } catch {}
    return '';
  };

  // helper: find first array anywhere in nested response (robust, shallow recursion)
function findFirstArray(obj: any, depth = 6): any[] | null {
  if (!obj || depth <= 0) return null;
  if (Array.isArray(obj)) return obj;
  if (typeof obj !== 'object') return null;

  const candidates = ['case_list','data','content','cases','rows','result','items','caseList'];

  // 1) Prefer common candidate keys (works for many API shapes)
  for (const k of candidates) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      try {
        const v = (obj as any)[k];
        if (Array.isArray(v)) return v;
        const res = findFirstArray(v, depth - 1);
        if (Array.isArray(res)) return res;
      } catch { /* ignore and continue */ }
    }
  }

  // 2) Shallow scan properties — return the first array found
  for (const k of Object.keys(obj)) {
    try {
      const v = (obj as any)[k];
      if (Array.isArray(v)) return v;
      const res = findFirstArray(v, depth - 1);
      if (Array.isArray(res)) return res;
    } catch { /* ignore and continue */ }
  }

  // 3) As a last-resort: if object looks like an indexed map (numeric keys), return its values as array
  const keys = Object.keys(obj);
  if (keys.length > 0 && keys.every(k => /^\d+$/.test(k))) {
    try {
      const vals = Object.values(obj);
      if (Array.isArray(vals) && vals.length > 0) return vals;
    } catch {}
  }

  return null;
}

  // NOTE: In this app we treat "reopen" as the canonical token for cases that were rejected by approver and reopened.
  // The reject reason (if any) can be present on server fields (reject_reason/rejected_reason/updated_remark/remark)
  // or be temporarily stored in localStorage under `rejected_{caseId}` by the approve/reopen flow.
  
  // small SID extractor (same idea as in my_case.tsx)
  const extractSid = (val: any): string => {
    if (val == null) return '';
    try {
      if (typeof val === 'string') {
        const s = val.trim();
        const sidMatch = s.match(/S-1-5-21(?:-[0-9]+)+/i);
        if (sidMatch) return sidMatch[0].toLowerCase();
        return s.replace(/^["'<\s]+|["'>\s]+$/g, '').toLowerCase();
      }
      if (typeof val === 'number') return String(val);
      if (Array.isArray(val) && val.length > 0) return extractSid(val[0]);
      if (typeof val === 'object') {
        if (val.object_sid) return extractSid(val.object_sid);
        if (val.sid) return extractSid(val.sid);
        if (val.case_owner_sid) return extractSid(val.case_owner_sid);
        if (val.assigned_engineer_sid) return extractSid(val.assigned_engineer_sid);
        if (val._id) return extractSid(val._id);
        if (val.id) return extractSid(val.id);
        try { const s = String(val); if (s && !s.includes('[object')) return extractSid(s); } catch {}
      }
    } catch {}
    return '';
  };

  // read session sid robustly (simple version)
  const getSessionSidRaw = (): any => {
    if (typeof window === 'undefined') return null;
    const keys = ['sid','object_sid','objectSid','user','user_info','auth_user','loginUser','login_data','userData'];
    for (const k of keys) {
      const raw = sessionStorage.getItem(k) ?? localStorage.getItem(k);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const f of ['sid','object_sid','objectSid','user_sid','case_owner_sid','id','_id']) {
            if (parsed[f]) return parsed[f];
          }
        }
      } catch {
        return raw;
      }
    }
    return sessionStorage.getItem('sid') ?? localStorage.getItem('sid') ?? null;
  };

  // compute normalized session sid once per render (used to mark ownership)
  const sessionSidRaw = getSessionSidRaw();
  const sessionSid = extractSid(sessionSidRaw);
  // ---- END HELPERS ----

  useEffect(() => {
    (async () => {
      try {
        // only fetch parents/support (do not call non-existent status/type endpoints)
        // Try multiple endpoint names because backend may expose different routes/variants
        const parentEndpoints = [
          '/get_parent_customer_list',
          '/get_parent_customerlist',
          '/get_parent_customer',
          '/get_customer_list',
          '/parent_customers'
        ];
        let parentsResp: any = null;
        for (const ep of parentEndpoints) {
          try {
            parentsResp = await callApiDirect('fetchParentCustomerList', [ep], async (p: any) => apiGetJson(ep)).catch(() => null);
            if (parentsResp) break;
          } catch { /* try next */ }
        }
        // robust support team fetch (unchanged)
        const support = await callApiDirect('fetchSupportTeam', [], () => apiGetJson('/get_support_team_info')).catch(() => []);

        // normalize parentsResp into an array of customer objects
        let rawList: any[] = [];
        if (Array.isArray(parentsResp)) rawList = parentsResp;
        else if (Array.isArray((parentsResp ?? {}).parent_customer_list)) rawList = parentsResp.parent_customer_list;
        else if (Array.isArray((parentsResp ?? {}).data?.parent_customer_list)) rawList = parentsResp.data.parent_customer_list;
        else if (Array.isArray((parentsResp ?? {}).customers)) rawList = parentsResp.customers;
        else if (Array.isArray((parentsResp ?? {}).data?.customers)) rawList = parentsResp.data.customers;
        else {
          const found = findFirstArray(parentsResp, 6);
          rawList = Array.isArray(found) ? found : [];
        }

        // map/normalize to stable shape: { id, name, label, raw }
        const normalizedCustomers = rawList.map((c: any) => {
          const id = c._id ?? c.id ?? c.customer_id ?? c.customerId ?? c.code ?? c.value ?? null;
          const name = c.customer_name ?? c.name ?? c.company ?? c.companyName ?? c.label ?? c.title ?? '';
          return { id: id ?? String(name || '').slice(0, 36), name: String(name || '').trim(), label: String(name || '').trim(), raw: c };
        });

        setCustomerList(Array.isArray(normalizedCustomers) ? normalizedCustomers : []);
        setOwnerList(Array.isArray(support) ? support : []);
      } catch (e) {}
    })();
  }, []);

  const fetchCases = async (filters: any = {}) => {
    setLoadingCases(true);
    setCaseError(null);
    try {
      const payload: any = { currentPage: 1, queryPerPage: 100, ...filters };
      const raw = await callApiDirect('getCaseList', [payload], (p: any) => apiPostJson('/get_case_list', p));
      // debug: log raw response from getCaseList to inspect where status lives
      console.debug('[Home] raw getCaseList response', raw);
      let list: any[] = [];
      if (Array.isArray(raw)) list = raw;
      else if (Array.isArray((raw as any).case_list)) list = (raw as any).case_list;
      else if (Array.isArray((raw as any).data?.case_list)) list = (raw as any).data.case_list;
      else if (Array.isArray((raw as any).cases)) list = (raw as any).cases;
      else {
        const keys = raw && typeof raw === 'object' ? Object.keys(raw) : [];
        for (const k of keys) {
          if (Array.isArray((raw as any)[k])) { list = (raw as any)[k]; break; }
        }
      }
      list = Array.isArray(list) ? list : [];

      const processed = list.map((item: any, idx: number) => {
        const id = item._id ?? item.case_id ?? item.id ?? item.caseId ?? `local-${idx}`;
        const company = item.customer_name ?? item.companyName ?? item.company ?? item.customer ?? item.parent_company ?? item.customer_name_th;
        const subject = item.subject ?? item.issue ?? item.description ?? item.title ?? item.request ?? '-';
        const typeCase = item.case_type ?? item.type ?? item.typeCase ?? item.type_case ?? item.typecase ?? 'N/A';
        const openDateRaw = item.open_day ?? item.openDate ?? item.created_at ?? item.opened_date ?? item.createdAt ?? '';
        const daysVal = item.days ?? item.days_open ?? item.open_day ?? item.open_days ?? '';
        const owner = item.case_owner_name ?? item.case_owner ?? item.assigned_engineer_name ?? item.engineer_name ?? item.owner_name ?? 'Unassigned';
 
        const ownerSidRaw = item.assigned_engineer_sid ?? item.case_owner_sid ?? item.object_sid ?? item.object_id ?? item.assigned_engineer ?? item.case_owner ?? null;
        const ownerSid = extractSid(ownerSidRaw);
        const isOwner = !!(ownerSid && sessionSid && ownerSid === sessionSid);
 
        // robust status detection: prefer deep extraction first, then shallow heuristics
        const deep = extractStatusFromItem(item) || '';
        const shallow = getStatusText(item) || '';
        // fallback raw text from common fields (used for display when canonical token not found)
        const fallbackRaw = pickFirst(
          item.status, item.case_status, item.statusName, item.status_name, item.state,
          item.approval_status, item.stage, item.status?.name, item.status?.value, item.statusCode, item.code
        );
        const rawStatus = deep || shallow || fallbackRaw || '';
        // try to get canonical token
        const statusToken = canonicalizeStatus(rawStatus); // '' if couldn't canonicalize
        // display: prefer canonical (Capitalized), otherwise show the raw fallback text (clean) or '-' when totally absent
        let statusLabel = '-';
        if (statusToken) {
          statusLabel = statusToken.charAt(0).toUpperCase() + statusToken.slice(1);
        } else if (fallbackRaw) {
          // show readable fallback (preserve original casing trimmed)
          statusLabel = String(fallbackRaw).trim();
        }
        if (!statusToken) {
          console.debug('[Home] unresolved status for case (showing raw)', { id, rawStatus, fallbackRaw, itemSnippet: { status: item.status, case_status: item.case_status } });
        }
 
         return {
          _id: id,
          case_id: id,
          customer_name: displayOrDash(company),
          case_owner_name: displayOrDash(owner),
          issue: displayOrDash(subject),
          open_day: openDateRaw ? formatDate(openDateRaw) : '-',
          open_days: displayOrDash(daysVal),
          note: item.note || '',
          case_type: displayOrDash(typeCase),
          // show canonical label when available, otherwise raw status text (so table is not all '-')
          status: statusLabel,
          _statusToken: statusToken, // may be '' if unresolved
          _ownerSid: ownerSid,
          _isOwner: isOwner,
        };
      });
      // debug: show a sample of processed data
      console.debug('[Home] processed cases sample', processed.slice(0,3));
      setCaseData(processed);
    } catch (err: any) {
      console.error('fetchCases unexpected error:', err);
      setCaseError(String(err?.message || err));
      setCaseData([]);
    } finally {
      setLoadingCases(false);
    }
  };

  useEffect(() => { fetchCases(); }, []);

  const countCasesByStatus = () => {
    const counts: Record<string, number> = {};
    caseData.forEach(c => {
      // prefer stored canonical token, otherwise canonicalize the display/status field
      const token = (c._statusToken && String(c._statusToken)) || canonicalizeStatus(c.status || '') || 'unknown';
      counts[token] = (counts[token] || 0) + 1;
    });
    return counts;
  };

  // derive dropdown options from available data
  const companyOptions = useMemo(() => {
    const out = [{ value: '', label: 'All Companies' }];
    for (const c of customerList || []) out.push({ value: String(c.id ?? c.name ?? c.label ?? c.name), label: String(c.name || c.label || c.company || c.id) });
    return out;
  }, [customerList]);

  // Normalize + dedupe type-case values (case-insensitive), map common variants to canonical labels
  const typeOptions = useMemo(() => {
    // fixed allowed types for the dropdown — only these four should appear
    const allowed = ['HWC', 'RR', 'RCA', 'Implement'];
    return [{ value: '', label: 'All Types' }, ...allowed.map(s => ({ value: s, label: s }))];
  }, [caseData]);
 
  // Deduplicate statuses case-insensitively and provide tidy labels
  const statusOptions = useMemo(() => {
    // fixed canonical status options required by UI/backend
    const catalog = [
      { value: '', label: 'All Statuses' },
      { value: 'closed', label: 'Closed' },
      { value: 'open', label: 'Open' },
      { value: 'pending', label: 'Pending' },
      { value: 'reopen', label: 'Reopen' },
      { value: 'approving', label: 'Approving' },
    ];
    return catalog;
  }, [/* no deps needed; keep signature stable */]);
 
  const ownerOptions = useMemo(() => {
    const set = new Set<string>();
    // prefer ownerList if available (may contain objects)
    if (Array.isArray(ownerList) && ownerList.length) {
      ownerList.forEach(o => {
        const name = (typeof o === 'string') ? o : (o.name || o.label || o.fullname || o.displayName || o.engineer_id || o.id);
        if (name) set.add(String(name));
      });
    }
    for (const it of caseData || []) {
      if (it.case_owner_name) set.add(String(it.case_owner_name));
    }
    return [{ value: '', label: 'All Owners' }, ...Array.from(set).map(s => ({ value: s, label: s }))];
  }, [ownerList, caseData]);

  // filtered cases for the table (client-side)
  const filteredCases = useMemo(() => {
    return (caseData || []).filter((it: any) => {
      if (selectedCompany) {
        // match on customer_name OR any id-ish stored in object
        if (!String(it.customer_name || '').toLowerCase().includes(String(selectedCompany).toLowerCase()) &&
            !String(it.customer_name || '').toLowerCase().includes(String(companyOptions.find(c=>c.value===selectedCompany)?.label||'').toLowerCase())) {
          return false;
        }
      }
      if (selectedTypeCase && selectedTypeCase !== '') {
        if (!String(it.case_type || '').toLowerCase().includes(String(selectedTypeCase).toLowerCase())) return false;
      }
      if (selectedStatusFilter && selectedStatusFilter !== '') {
        if (!String(it.status || '').toLowerCase().includes(String(selectedStatusFilter).toLowerCase())) return false;
      }
      if (selectedOwner && selectedOwner !== '') {
        if (!String(it.case_owner_name || '').toLowerCase().includes(String(selectedOwner).toLowerCase())) return false;
      }
      return true;
    });
  }, [caseData, selectedCompany, selectedTypeCase, selectedStatusFilter, selectedOwner, companyOptions]);

  // reset filters
  const resetFilters = () => {
    setSelectedCompany('');
    setSelectedTypeCase('');
    setSelectedStatusFilter('');
    setSelectedOwner('');
  };

  return (
    <>
      <Navbar />
      <div className={styles.container}>
        <div className={styles.main}>
          <h1>Home Dashboard</h1>

          <div className={styles.cardContainer}>
            <div className={`${styles.card} ${styles.cardOpen}`}>
              <div className={styles.cardValue}>{countCasesByStatus()['open'] || 0}</div>
              <div className={styles.cardLabel}>Open Cases</div>
            </div>
            <div className={`${styles.card} ${styles.cardReopen}`}>
              <div className={styles.cardValue}>{countCasesByStatus()['pending'] || 0}</div>
              <div className={styles.cardLabel}>Pending Cases</div>
            </div>
            <div className={`${styles.card} ${styles.cardClosed}`}>
              <div className={styles.cardValue}>{countCasesByStatus()['closed'] || 0}</div>
              <div className={styles.cardLabel}>Closed Cases</div>
            </div>
            <div className={`${styles.card} ${styles.cardTotal}`}>
              <div className={styles.cardValue}>{caseData.length}</div>
              <div className={styles.cardLabel}>Total Cases</div>
            </div>
          </div>
 
          <div className={styles.section}>
             <h2>Cases</h2>
             {caseError && <div className={styles.errorText}>{caseError}</div>}

             {/* FILTER ROW */}
             <div className={styles.filtersContainer} role="region" aria-label="Case filters">
               <div className={styles.filterGroup}>
                 <label htmlFor="filter-company" className={styles.filterLabel}>Company</label>
                 <select id="filter-company" aria-label="Filter by company" className={styles.filterSelect} value={selectedCompany} onChange={e => setSelectedCompany(e.target.value)}>
                   {companyOptions.map((o, i) => <option key={i} value={o.value}>{o.label}</option>)}
                 </select>
               </div>

               <div className={styles.filterGroup}>
                 <label htmlFor="filter-type" className={styles.filterLabel}>Type Case</label>
                 <select id="filter-type" aria-label="Filter by case type" className={styles.filterSelect} value={selectedTypeCase} onChange={e => setSelectedTypeCase(e.target.value)}>
                  {typeOptions.map((o, i) => <option key={i} value={o.value}>{o.label}</option>)}
                 </select>
               </div>

               <div className={styles.filterGroup}>
                 <label htmlFor="filter-status" className={styles.filterLabel}>Status</label>
                 <select id="filter-status" aria-label="Filter by status" className={styles.filterSelect} value={selectedStatusFilter} onChange={e => setSelectedStatusFilter(e.target.value)}>
                   {statusOptions.map((o, i) => <option key={i} value={o.value}>{o.label}</option>)}
                 </select>
               </div>

               <div className={styles.filterGroup}>
                 <label htmlFor="filter-owner" className={styles.filterLabel}>Owner</label>
                 <select id="filter-owner" aria-label="Filter by owner" className={styles.filterSelect} value={selectedOwner} onChange={e => setSelectedOwner(e.target.value)}>
                   {ownerOptions.map((o, i) => <option key={i} value={o.value}>{o.label}</option>)}
                 </select>
               </div>

               <div className={styles.filterActions}>
                 <button className={styles.filterButton} type="button" onClick={resetFilters}>Reset</button>
               </div>
             </div>

            <div className={styles.tableContainer}>
              <table>
               <thead>
                 <tr>
                  <th>CASE ID</th>
                  <th>COMPANY</th>
                  <th>SUBJECT</th>
                  <th>TYPE CASE</th>
                  <th>STATUS</th>
                  <th>OPEN DATE</th>
                  <th>DAYS</th>
                  <th>OWNER</th>
                 </tr>
               </thead>
               <tbody>
                 {loadingCases ? (
                  <tr><td colSpan={8}>Loading cases...</td></tr>
                ) : filteredCases.length === 0 ? (
                  <tr><td colSpan={8}>No cases found</td></tr>
                 ) : (
                   filteredCases.map((it, idx) => (
                     <tr
                       key={it._id || idx}
                      onClick={() => router.push(`/case-details/${encodeURIComponent(String(it.case_id))}`)}
                      title={it._isOwner ? 'You are the owner — you may edit inside case details' : 'Read-only (you are not the owner)'}
                      className={styles.rowClickable}
                     >
                      <td>{it.case_id}</td>
                      <td>{it.customer_name}</td>
                      <td>{it.issue}</td>
                      <td>{it.case_type}</td>
                      <td>{it.status}</td>
                      <td>{it.open_day}</td>
                      <td>{it.open_days}</td>
                      <td>{it.case_owner_name}{!it._isOwner ? ' 🔒' : ''}</td>
                     </tr>
                   ))
                 )}
               </tbody>
              </table>
            </div>
          </div>
         </div>
       </div>
     </>
   );
};

export default withAuth(Home);

