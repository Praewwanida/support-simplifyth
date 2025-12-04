import { Contact, Customer, Employee } from '../types/customer';
import React from 'react';

// small runtime switch to control verbose API debug logging
const API_DEBUG = typeof process !== 'undefined' && (process.env.NEXT_PUBLIC_API_DEBUG === '1' || process.env.NEXT_PUBLIC_API_DEBUG === 'true');
// track network-failed URLs so we only warn once per URL
const _reportedNetworkFailures = new Set<string>()

// helpers
export function normalizeSid(raw: any): string {
  try {
    if (raw === null || raw === undefined) return '';
    return String(raw).trim();
  } catch {
    return '';
  }
}

// New helper: read first non-empty value from object using a list of possible keys
function pickField(obj: any, keys: string[]): string {
  if (!obj || typeof obj !== 'object') return '';
  for (const k of keys) {
    try {
      if (k in obj) {
        const v = obj[k];
        if (v !== null && v !== undefined) {
          const s = String(v).trim();
          if (s !== '') return s;
        }
      }
    } catch {
      // ignore and continue
    }
  }
  return '';
}

export function normalizeContactList(rawList: any[]): Employee[] {
  if (!Array.isArray(rawList)) return [];
  const map = new Map<string, any>();

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] || {};
    const contactId = String(item.contact_id ?? item.id ?? item._id ?? item.contactId ?? '').trim();
    // prefer explicit name/fullname/displayName — do NOT copy/append surname into the name field
    const name = String(item.name ?? item.fullname ?? item.displayName ?? item.contactName ?? '').trim();
    const surname = String(item.surname ?? item.lastName ?? item.family ?? '').trim();
    const position = String(item.position ?? item.job ?? item.title ?? '').trim();
    const isTopDefault = !!(item.default ?? item.is_default ?? item.isDefault);

    // IMPORTANT: keep surname available in the returned object (v.surname) but do NOT append it to v.name
    if (Array.isArray(item.contacts) && item.contacts.length) {
      const normalizedContacts = item.contacts.map((c: any, idx: number) => ({
        contactType: (String(c.contactType ?? c.type ?? c.contact_type ?? '').trim() || (String(c.contactValue ?? c.value ?? '').includes('@') ? 'email' : 'telephone')).toLowerCase(),
        contactValue: String(c.contactValue ?? c.value ?? c.contact_value ?? c.content ?? '').trim(),
        isDefault: !!(c.isDefault ?? c.default ?? c.is_full) || false,
      })).filter((c: any) => c.contactValue !== '');

      // promote top-level default onto first contact if none set
      if (isTopDefault && !normalizedContacts.some((c:any)=>c.isDefault) && normalizedContacts.length > 0) {
        normalizedContacts[0].isDefault = true;
      }

      const key = contactId || name || `idx:${i}`;
      map.set(key, {
        contact_id: contactId || key,
        name: name || (item.contact_name ?? ''),
        surname: surname || undefined,
        position: position || '',
        email: (normalizedContacts.find((c:any)=>String(c.contactType).toLowerCase().includes('email'))?.contactValue) || item.email || item.contact_email || item.email_address || '',
        tel: (normalizedContacts.find((c:any)=>/tel|phone|telephone/i.test(String(c.contactType||'')))?.contactValue) || item.tel || item.phone || item.telephone || '',
        contacts: normalizedContacts,
        default: isTopDefault,
        _raw: item,
      });
      continue;
    }

    const key = contactId || name || `row-${i}`;
    const existing = map.get(key) || { contact_id: contactId || key, name: name || '', position: position || '', email: '', tel: '', contacts: [], default: false, _raw: [] };
    const email = item.email ?? item.email_address ?? item.contact_email ?? item.contactEmail ?? '';
    const tel = item.tel ?? item.phone ?? item.telephone ?? item.contact_tel ?? item.contactTel ?? '';
    if (email && !existing.email) existing.email = String(email);
    if (tel && !existing.tel) existing.tel = String(tel);
    if (!existing.name && name) existing.name = name;
    if (!existing.position && position) existing.position = position;
    existing.default = existing.default || isTopDefault;
    existing._raw = Array.isArray(existing._raw) ? existing._raw.concat(item) : [existing._raw, item].flat().filter(Boolean);

    if (email && !existing.contacts.find((c:any)=>String(c.contactValue) === String(email))) {
      existing.contacts.push({ contactType: 'email', contactValue: String(email), isDefault: false });
    }
    if (tel && !existing.contacts.find((c:any)=>String(c.contactValue) === String(tel))) {
      existing.contacts.push({ contactType: 'telephone', contactValue: String(tel), isDefault: false });
    }

    // apply top-level default if none inside contacts
    if (existing.default && !existing.contacts.some((c:any)=>c.isDefault) && existing.contacts.length > 0) {
      existing.contacts[0].isDefault = true;
    }

    map.set(key, existing);
  }

  const result = Array.from(map.values()).map((v: any): Employee => {
    let contacts: any[] = Array.isArray(v.contacts) ? v.contacts.slice() : [];
    if ((!contacts || contacts.length === 0) && (v.email || v.tel)) {
      contacts = [];
      if (v.email) contacts.push({ contactType: 'email', contactValue: String(v.email), isDefault: false });
      if (v.tel) contacts.push({ contactType: 'telephone', contactValue: String(v.tel), isDefault: false });
    }

    contacts = contacts.map((c: any) => ({
      contactType: (String(c.contactType ?? c.type ?? c.contact_type ?? '').trim() || (String(c.contactValue ?? c.value ?? '').includes('@') ? 'email' : 'telephone')).toLowerCase(),
      contactValue: String(c.contactValue ?? c.value ?? c.contact_value ?? c.content ?? '').trim(),
      isDefault: !!(c.isDefault ?? c.default ?? c.is_full),
    })).filter((c: any) => c.contactValue !== '');

    if (contacts.length > 0) {
      const defIdx = contacts.findIndex((c:any) => !!c.isDefault);
      if (defIdx === -1 && v.default) {
        contacts[0].isDefault = true;
      } else if (defIdx >= 0) {
        contacts = contacts.map((c:any,i:number)=>({...c,isDefault:i===defIdx}));
      }
    }

    const emp: Employee = {
      contact_id: String(v.contact_id ?? '') || '',
      name: String(v.name ?? '') || '',
      ...(v.surname ? { surname: String(v.surname) } : {}),
      position: String(v.position ?? ''),
      email: String(v.email ?? ''),
      tel: String(v.tel ?? v.phone ?? ''),
      contacts: contacts as Contact[],
      ...(v.default ? { default: true } : {}),
      ...((v._raw !== undefined) ? { _raw: v._raw } : {}),
    } as Employee;

    return emp;
  });

  return result;
}

export function reorderEmployees(input: any[] | Employee[] | undefined): Employee[] {
  if (!Array.isArray(input)) return [];
  return normalizeContactList(Array.isArray(input) ? input as any[] : []);
}

// API base
const PROD_API = 'https://fastapi.simplifyth.com:8083';
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE || PROD_API;

// robust fetch helper (single declaration)
export const apiFetch = async (url: string, options: RequestInit = {}, maxRetries = 2, retryDelayMs = 500) => {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (API_DEBUG) console.log(`[apiFetch] Attempt ${attempt + 1}/${maxRetries + 1} - Fetching: ${url}`, options);
      const response = await fetch(url, options);
      const rawText = await response.text().catch(()=>'');

      if (!response.ok) {
        const shortBody = rawText && rawText.length > 300 ? rawText.slice(0,300) + '…' : rawText;
        if (!_reportedNetworkFailures.has(url)) {
          console.warn(`[apiFetch] Non-OK ${response.status} for ${url} - response (truncated):`, shortBody);
          _reportedNetworkFailures.add(url);
        }
        if (rawText && (rawText.trim().startsWith('{') || rawText.trim().startsWith('['))) {
          try { return JSON.parse(rawText); } catch {}
        }
        if (response.status >= 500 && attempt < maxRetries) {
          await new Promise(r => setTimeout(r, retryDelayMs * (attempt + 1)));
          continue;
        }
        return null;
      }

      const contentType = (response.headers.get('Content-Type') || '').toLowerCase();
      if (contentType.includes('application/json')) {
        try { return JSON.parse(rawText || '{}'); } catch {}
      }
      if (rawText && (rawText.trim().startsWith('{') || rawText.trim().startsWith('['))) {
        try { return JSON.parse(rawText); } catch {}
      }
      return rawText;
    } catch (err: any) {
      const isNetworkError = err && (err.name === 'TypeError' || String(err).toLowerCase().includes('failed to fetch') || String(err).toLowerCase().includes('networkerror'));
      if (isNetworkError) {
        if (!_reportedNetworkFailures.has(url)) {
          console.warn(`[apiFetch] Network/Fetch failed for ${url}:`, err && err.message ? err.message : err);
          _reportedNetworkFailures.add(url);
        }
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, retryDelayMs * (attempt + 1)));
          continue;
        }
        return null;
      }
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, retryDelayMs * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
};

// --- Minimal endpoints used by pages (single definitions) ---

export const getImages = async (caseId: string): Promise<any> => {
  if (!caseId) return { content: [] };
  const res: any = await apiFetch(`${API_BASE}/get_image/${encodeURIComponent(caseId)}`, { method: 'GET' }).catch(()=> null);
  if (!res) return { content: [] };
  if (Array.isArray(res)) return { content: res };
  if (Array.isArray(res.content)) return { content: res.content };
  if (Array.isArray(res.data?.content)) return { content: res.data.content };
  return { content: [] };
};

export const getImage = async (imageId: string): Promise<any | null> => {
  if (!imageId) return null;
  // Return the raw response (or the content array) so callers keep metadata like image_for, description, mime, etc.
  // Many backends return: [{ content: "...base64...", image_for: "cause", ... }, ...] or { content: [...] }
  const res: any = await apiFetch(`${API_BASE}/get_image/${encodeURIComponent(imageId)}`, { method: 'GET' }).catch(() => null);
  if (!res) return null;
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.content)) return res.content;
  if (Array.isArray(res.data?.content)) return res.data.content;
  // If server returned a single object with a content field, return the object (UI will handle)
  if (res && typeof res === 'object' && ('content' in res || 'case_id' in res || 'image_for' in res)) return res;
  // fallback: return raw value
  return res;
};

export const fetchSupportTeam = async () => {
  const res: any = await apiFetch(`${API_BASE}/get_support_team_info`, { method: 'GET' }).catch(()=> null);
  if (!res) return [];
  let arr: any[] = [];
  if (Array.isArray(res)) arr = res;
  else if (Array.isArray(res.data)) arr = res.data;
  else if (Array.isArray(res.content)) arr = res.content;
  else {
    for (const k of Object.keys(res)) if (Array.isArray((res as any)[k])) { arr = (res as any)[k]; break; }
  }
  return Array.isArray(arr) ? arr.map((e:any)=> {
    const rawObjectSid = normalizeSid(e.object_sid ?? e.objectSid ?? '');
    const rawSid = normalizeSid(e.sid ?? '');
    const rawObjectId = normalizeSid(e.object_id ?? e.objectId ?? e.id ?? '');
    const object_sid = rawObjectSid || rawSid || rawObjectId || '';        // ensure populated
    const sid = rawSid || rawObjectSid || object_sid;
    const object_id = rawObjectId;
    const id = normalizeSid(e.id ?? object_id);
    const name = String(e.name ?? e.fullname ?? e.displayName ?? e.label ?? '').trim();
    const engineer_id = object_sid || sid || object_id || id;              // canonical for dropdown value if needed
    return { ...e, object_sid, sid, object_id, id, engineer_id, name };
  }) : [];
};

export const fetchSupportTeamV2 = async () => {
  const res: any = await apiFetch(`${API_BASE}/get_support_team_info_v2`, { method: 'GET' }).catch(()=> null);
  if (!res) return [];
  let arr: any[] = [];
  if (Array.isArray(res)) arr = res;
  else if (Array.isArray(res.data)) arr = res.data;
  else if (Array.isArray(res.content)) arr = res.content;
  else {
    for (const k of Object.keys(res)) if (Array.isArray((res as any)[k])) { arr = (res as any)[k]; break; }
  }
  return Array.isArray(arr) ? arr.map((e:any)=> ({ ...e, object_sid: normalizeSid(e.object_sid ?? e.sid ?? ''), sid: normalizeSid(e.sid ?? e.object_sid ?? ''), name: String(e.name ?? e.fullname ?? '') })) : [];
};

export const getSupportTeam = async (): Promise<any[]> => {
  const endpoints = [
    `${API_BASE}/get_support_team`,
    `${API_BASE}/get_support_team_info_v2`,
    `${API_BASE}/get_support_team_info`,
  ];
  let rawArr: any[] = [];
  for (const ep of endpoints) {
    const res: any = await apiFetch(ep, { method: 'GET' }).catch(() => null);
    if (!res) continue;
    if (Array.isArray(res)) { rawArr = res; break; }
    if (Array.isArray(res.data)) { rawArr = res.data; break; }
    if (Array.isArray(res.content)) { rawArr = res.content; break; }
    for (const k of Object.keys(res)) {
      if (Array.isArray((res as any)[k])) { rawArr = (res as any)[k]; break; }
    }
    if (rawArr.length) break;
  }
  if (!Array.isArray(rawArr)) rawArr = [];
  return rawArr.map((e: any, idx: number) => {
    const object_sid = normalizeSid(e.object_sid ?? e.objectSid ?? e.sid);
    const sid = normalizeSid(e.sid ?? object_sid);
    const object_id = String(e.object_id ?? e.objectId ?? e.id ?? e.employee_id ?? '').trim();
    const id = String(e.id ?? object_id).trim();
    const name = String(e.name ?? e.fullname ?? e.displayName ?? e.label ?? '').trim();
    const primary_id = object_sid || sid || object_id || id || `idx_${idx}`;
    return { ...e, object_sid, sid, object_id, id, name, primary_id };
  });
};

export const fetchContactListRaw = async (customerId: string): Promise<any[] | null> => {
  if (!customerId) return null;

  // Build candidate requests (tries several common shapes)
  const idEnc = encodeURIComponent(customerId);
  const now = Date.now();
  const candidateRequests: { url: string; options?: RequestInit }[] = [
    // common: GET /get_contact_list/:id  (removed cache-buster param)
    { url: `${API_BASE}/get_contact_list/${idEnc}`, options: { method: 'GET', headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' } } },
    // GET with query param variants (optional cache-buster removed)
    { url: `${API_BASE}/get_contact_list?id=${idEnc}`, options: { method: 'GET', headers: { 'Cache-Control': 'no-cache' } } },
    { url: `${API_BASE}/get_contact_list?customer_id=${idEnc}`, options: { method: 'GET' } },
    { url: `${API_BASE}/get_contact_list?child_id=${idEnc}`, options: { method: 'GET' } },
    // alternate endpoints
    { url: `${API_BASE}/get_contacts/${idEnc}`, options: { method: 'GET' } },
    { url: `${API_BASE}/contacts/${idEnc}`, options: { method: 'GET' } },
    { url: `${API_BASE}/get_contact_list_v2/${idEnc}`, options: { method: 'GET' } },
    // POST variants (some backends expect POST body)
    { url: `${API_BASE}/get_contact_list`, options: { method: 'POST', headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' }, body: JSON.stringify({ id: customerId }) } },
    { url: `${API_BASE}/get_contact_list`, options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: customerId }) } },
    { url: `${API_BASE}/get_contact_list`, options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ child_id: customerId }) } },
  ];

  let res: any = null;
  // try each candidate until one returns something truthy
  for (const req of candidateRequests) {
    try {
      res = await apiFetch(req.url, req.options || { method: 'GET' }).catch(() => null);
      if (res) break;
    } catch {
      // ignore and try next
      res = null;
    }
  }

  if (!res) return null;

  // If response already array, return it
  if (Array.isArray(res)) return res;

  // normalize many shapes into an array of entries
  // 1) common nested arrays
  if (Array.isArray(res.contact_list)) return res.contact_list;
  if (res.contact_list && Array.isArray(res.contact_list.contact_list)) return res.contact_list.contact_list;
  if (Array.isArray(res.contacts)) return res.contacts;
  if (Array.isArray(res.data)) return res.data;
  if (Array.isArray(res.data?.contact_list)) return res.data.contact_list;
  if (Array.isArray(res.content)) return res.content;

  // 2) object map shapes: { contact_list: { "id": {...}, ... } } or top-level keyed objects
  if (res && typeof res === 'object') {
    if (res.contact_list && !Array.isArray(res.contact_list) && typeof res.contact_list === 'object') {
      return Object.values(res.contact_list);
    }
    if (res.data && res.data.contact_list && !Array.isArray(res.data.contact_list) && typeof res.data.contact_list === 'object') {
      return Object.values(res.data.contact_list);
    }
    if (res.result && res.result.contact_list && !Array.isArray(res.result.contact_list) && typeof res.result.contact_list === 'object') {
      return Object.values(res.result.contact_list);
    }
    if (res.contacts && !Array.isArray(res.contacts) && typeof res.contacts === 'object') {
      return Object.values(res.contacts);
    }
    // top-level object that looks like map of contact entries (also support numeric keys '0','1', etc.)
    const topValues: any[] = Object.keys(res || {}).length > 0 ? Object.values(res || {}) : [];
    // if keys are numeric strings mapping to objects, treat as list
    const hasNumericKeys = Object.keys(res || {}).every(k => /^\d+$/.test(k));
    if (topValues.length > 0 && (hasNumericKeys || topValues.every((v: any) => v && typeof v === 'object' && (v.contact_id || v.id || v.name || v.email || v.tel)))) {
      return topValues;
    }
  }

  // 3) fallback: if single object with contact fields, wrap into array
  if (typeof res === 'object') return [res];

  return [];
};

export const fetchContactListByChildId = async (childId: string): Promise<Employee[]> => {
  if (!childId) return [];
  const raw = await fetchContactListRaw(childId).catch(()=> null);
  if (!raw) return [];
  return normalizeContactList(Array.isArray(raw) ? raw : []);
};

export const fetchContactListWithRetry = async (childId: string, maxRetries = 4, delayMs = 300): Promise<Employee[]> => {
  if (!childId) return [];
  for (let i = 0; i < Math.max(1, maxRetries); i++) {
    const res = await fetchContactListByChildId(childId).catch(()=> []);
    if (Array.isArray(res) && res.length > 0) return res;
    await new Promise(r => setTimeout(r, delayMs));
  }
  return [];
};

export const fetchParentCustomerList = async (params: { currentPage?: number; queryPerPage?: number; searchString?: string; }): Promise<any> => {
  const payload = { currentPage: params.currentPage ?? 1, queryPerPage: params.queryPerPage ?? 10, searchString: params.searchString ?? '' };

  // 1) primary attempt: POST
  let data: any = await apiFetch(`${API_BASE}/get_parent_customerlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => null);

  // 2) if POST returned nothing, try a set of GET fallback endpoints (common variants)
  if (!data) {
    const fallbackUrls = [
      `${API_BASE}/get_parent_customerlist`,
      `${API_BASE}/get_parent_customer_list`,
      `${API_BASE}/get_parent_customerlist_v2`,
      `${API_BASE}/get_parent_customer_list_v2`,
      `${API_BASE}/get_parentcustomers`,
      `${API_BASE}/get_customers`,
      `${API_BASE}/customers`,
    ];
    for (const url of fallbackUrls) {
      try {
        const res = await apiFetch(url, { method: 'GET' }).catch(() => null);
        if (res) {
          data = res;
          console.debug(`[fetchParentCustomerList] fallback GET succeeded: ${url}`);
          break;
        }
      } catch (e) {
        /* ignore and try next */
      }
    }
  }

  // 3) If still no data, warn and return empty array (avoid returning null)
  if (!data) {
    console.warn('[fetchParentCustomerList] no data returned from get_parent_customerlist (POST) and fallback GET endpoints. Returning []. Verify backend endpoints and payload requirements.');
    return [];
  }

  // NEW: handle backend shape where response directly contains "child_customer_list" (no parent wrapper)
  // Example:
  // { "child_customer_list": [ { "parent_id": "...", "customer_id": "...", "customer_name": "...", ... }, ... ] }
  try {
    const extractChildList = (obj: any): any[] | null => {
      if (!obj) return null;
      if (Array.isArray(obj.child_customer_list)) return obj.child_customer_list;
      // sometimes nested under content/data
      if (obj.content && Array.isArray(obj.content.child_customer_list)) return obj.content.child_customer_list;
      if (obj.data && Array.isArray(obj.data.child_customer_list)) return obj.data.child_customer_list;
      // or object that contains child_customer_list as a property somewhere
      for (const k of Object.keys(obj)) {
        try {
          const v = obj[k];
          if (v && typeof v === 'object' && Array.isArray(v.child_customer_list)) return v.child_customer_list;
        } catch {}
      }
      return null;
    };

    const topChildList = Array.isArray(data.child_customer_list) ? data.child_customer_list : extractChildList(data);
    if (Array.isArray(topChildList) && topChildList.length > 0) {
      // group children by parent_id
      const groups: Record<string, any[]> = {};
      for (const ch of topChildList) {
        const pid = String(ch.parent_id ?? ch.parentId ?? ch.parent ?? '').trim() || 'unknown_parent';
        groups[pid] = groups[pid] || [];
        groups[pid].push(ch);
      }

      // build parent objects with child_customer_list
      const parents = Object.keys(groups).map(pid => {
        const children = (groups[pid] || []).map((c: any) => ({
          customer_id: String(c.customer_id ?? c.customerId ?? c.id ?? ''),
          customer_name: String(c.customer_name ?? c.customerName ?? c.name ?? ''),
          detail: c.detail ?? c.description ?? null,
          tax_id: c.tax_id ?? c.taxId ?? null,
          addr: c.address ?? c.addr ?? null,
          postcode: c.postcode ?? c.post_code ?? null,
          enable: c.enable ?? c.enabled ?? true,
          // keep raw for debugging if needed
          _raw: c,
        }));
        // choose a parent/company name if present (try to find in child row), otherwise fallback to pid
        const sample = groups[pid][0] || {};
        const parentName = String(sample.parent_name ?? sample.company ?? sample.parent_company ?? '').trim() || `company-${pid}`;
        return {
          parent_id: pid,
          customer_name: parentName,
          // keep other parent-level placeholders minimal so frontend shows something
          detail: sample.parent_detail ?? null,
          tax_id: sample.parent_tax_id ?? null,
          addr: sample.parent_addr ?? null,
          postcode: sample.parent_postcode ?? null,
          child_customer_list: children,
        };
      });

      console.debug(`[fetchParentCustomerList] normalized ${topChildList.length} child rows into ${parents.length} parent(s)`);
      return parents;
    }
  } catch (e) {
    // fall through to existing tolerant parsing
    console.warn('[fetchParentCustomerList] error while normalizing child_customer_list shape', e);
  }

  // 4) existing tolerant parsing of shapes (unchanged)
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.parent_customer_list)) return data.parent_customer_list;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.content)) return data.content;
  for (const k of Object.keys(data)) if (Array.isArray((data as any)[k])) return (data as any)[k];
  if (typeof data === 'object') return [data];
  return [];
};

export const fetchCustomers = async (setCustomers?: React.Dispatch<React.SetStateAction<Customer[]>> | ((c:Customer[])=>void), setCompanies?: React.Dispatch<React.SetStateAction<string[]>> | ((s:string[])=>void), setContactPointsMap?: React.Dispatch<React.SetStateAction<Record<string, any[]>>> | ((m:Record<string,any[]>)=>void)): Promise<Customer[]> => {
  const raw: any = await fetchParentCustomerList({ currentPage: 1, queryPerPage: 200, searchString: '' }).catch(()=> null);
  let customersArr: any[] = [];
  if (Array.isArray(raw) && raw.length) customersArr = raw;
  else if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.parent_customer_list)) customersArr = raw.parent_customer_list;
    else if (Array.isArray(raw.data)) customersArr = raw.data;
    else if (Array.isArray(raw.content)) customersArr = raw.content;
    else for (const k of Object.keys(raw)) if (Array.isArray((raw as any)[k])) { customersArr = (raw as any)[k]; break; }
  }
  if ((!Array.isArray(customersArr) || customersArr.length === 0)) {
    const legacy = await apiFetch(`${API_BASE}/get_customers`, { method: 'GET' }).catch(()=> null);
    customersArr = Array.isArray(legacy?.content) ? legacy.content : (Array.isArray(legacy) ? legacy : []);
  }

  const normalizedCustomers: Customer[] = [];
  const parentFromRaw = (p:any): Customer => {
    const parentId = p?.parent_id ?? p?.parentId ?? p?.id ?? '';
    const companyName = pickField(p, ['customer_name', 'company', 'name', 'parent_company']) || `company-${parentId}`;
    const childrenCandidates = p?.child_customer_list ?? p?.child_list ?? p?.children ?? p?.subCompanies ?? [];
    const subCompanies: Customer[] = Array.isArray(childrenCandidates) ? childrenCandidates.map((c:any)=>{
      const childId = String(c?.customer_id ?? c?.child_id ?? c?.id ?? '');
      const cname = pickField(c, ['customer_name','name','child_name']) || companyName;
      const detail = pickField(c, ['detail','description','info','remark']) || '';
      const tax = pickField(c, ['tax_id','taxId','vat','tax_no']) || '';
      const addr = pickField(c, ['addr','address','address_line','address1','adderss','addres','location']) || '';
      const postcode = pickField(c, ['postcode','post_code','postal_code','zip','pcode']) || '';
      return { id: childId, company: companyName, name: cname, detail, addr, postcode, tax_id: tax, employees: Array.isArray(c?.employees)?c.employees:[], subCompanies: [] } as Customer;
    }) : [];
    const parentDetail = pickField(p, ['detail','description','info']) || '';
    const parentAddr = pickField(p, ['addr','address','address_line','address1','adderss','addres','location']) || '';
    const parentPostcode = pickField(p, ['postcode','post_code','postal_code','zip']) || '';
    const parentTax = pickField(p, ['tax_id','taxId','vat','tax_no']) || '';
    return { id: String(parentId ?? ''), company: companyName, name: companyName, detail: parentDetail, addr: parentAddr, postcode: parentPostcode, tax_id: parentTax, employees: Array.isArray(p?.employees) ? p.employees : [], subCompanies } as Customer;
  };

  if (Array.isArray(customersArr) && customersArr.length > 0 && (customersArr[0].parent_id || customersArr[0].customer_name || customersArr[0].parentId)) {
    for (const p of customersArr) normalizedCustomers.push(parentFromRaw(p));
  } else {
    const map: Record<string, Customer> = {};
    for (const item of (customersArr || [])) {
      const companyKey = String(item?.company ?? item?.customer_name ?? item?.company_name ?? '').trim() || `company-${String(item?.id ?? Math.random())}`;
      const t = item?.type ?? (item?.is_parent ? 'parent' : undefined);
      if (t === 'parent' || item?.hasChildren || Array.isArray(item?.subCompanies)) {
        if (!map[companyKey]) map[companyKey] = parentFromRaw(item);
        else {
          const childrenCandidates = item?.child_customer_list ?? item?.child_list ?? item?.subCompanies ?? [];
          if (Array.isArray(childrenCandidates) && childrenCandidates.length > 0) {
            const entry = map[companyKey]!;
            const mappedChildren: Customer[] = childrenCandidates.map((c:any)=>({ id: String(c?.customer_id ?? c?.child_id ?? c?.id ?? ''), company: companyKey, name: String(c?.customer_name ?? c?.name ?? ''), detail: String(c?.detail ?? '')||'', addr: String(c?.addr ?? '')||'', postcode: String(c?.postcode ?? '')||'', tax_id: String(c?.tax_id ?? '')||'', employees: Array.isArray(c?.employees)?c.employees:[], subCompanies: [] }));
            entry.subCompanies = (Array.isArray(entry.subCompanies) ? entry.subCompanies : []).concat(mappedChildren);
            map[companyKey] = entry;
          }
        }
      } else {
        const childObj: Customer = { id: String(item?.customer_id ?? item?.child_id ?? item?.id ?? ''), company: companyKey, name: pickField(item, ['customer_name','name']) || `child-${String(item?.id ?? '')}`, detail: pickField(item, ['detail','description']) || '', addr: pickField(item, ['addr','address','adderss','location']) || '', postcode: pickField(item, ['postcode','post_code','postal_code','zip']) || '', tax_id: pickField(item, ['tax_id','taxId','vat']) || '', employees: Array.isArray(item?.employees)?item.employees:[], subCompanies: [] };
        if (!map[companyKey]) map[companyKey] = { id: '', company: companyKey, name: companyKey, detail: '', addr: '', postcode: '', tax_id: '', employees: [], subCompanies: [childObj] } as Customer;
        else { const entry = map[companyKey]!; entry.subCompanies = Array.isArray(entry.subCompanies)?entry.subCompanies:[]; entry.subCompanies.push(childObj); map[companyKey] = entry; }
      }
    }
    for (const k of Object.keys(map)) normalizedCustomers.push(map[k]);
  }

  const companyNames = Array.from(new Set(normalizedCustomers.map(c => String(c.company || c.name || '').trim()).filter(Boolean)));
  if (typeof setCustomers === 'function') setCustomers(normalizedCustomers);
  if (typeof setCompanies === 'function') setCompanies(companyNames);
  if (typeof setContactPointsMap === 'function') setContactPointsMap({});
  return normalizedCustomers;
};

// --- ADD: robust helper for creating Parent/Child customer and expose as globals ---
export const createParentCustomer = async (companyName: string): Promise<string> => {
  if (!companyName || !String(companyName).trim()) throw new Error('missing company name');
  const data: any = await apiFetch(`${API_BASE}/create_parent_customer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company: String(companyName).trim() }),
  }).catch(() => null);
  const parentId = data?.parent_id || data?.parentId || data?.message || data?.id;
  if (!parentId) throw new Error('API did not return parent_id');
  return String(parentId);
};

export const createChildCustomer = async (child: {
  parent_id: string;
  name: string;
  detail?: string;
  tax_id?: string;
  addr?: string;
  postcode?: string;
}): Promise<string> => {
  const payload = {
    parent_id: String(child.parent_id || '').trim(),
    name: String(child.name || '').trim(),
    detail: String(child.detail || ''),
    tax_id: String(child.tax_id || ''),
    addr: String(child.addr || ''),
    postcode: String(child.postcode || ''),
  };
  if (!payload.parent_id || !payload.name) throw new Error('missing parent_id or name');
  const data: any = await apiFetch(`${API_BASE}/create_child_customer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => null);
  const childId = data?.child_id || data?.childId || data?.message || data?.id;
  if (!childId) throw new Error('API did not return child_id');
  return String(childId);
};

// ADD: create child then add contact points (convenience wrapper matching your Postman flow)
export const createChildWithContacts = async (opts: {
  child: { parent_id: string; name: string; detail?: string; tax_id?: string; addr?: string; postcode?: string };
  // contacts array matching your screenshot: [{ contactType, contactValue, isDefault }, ...]
  contacts: { contactType: string; contactValue: string; isDefault?: boolean }[];
  // optional display name/position for the contact point (if contacts belong to a single contact point)
  contactPointName?: string;
  contactPointPosition?: string;
  // optional setter to update UI map after creation
  setMap?: React.Dispatch<React.SetStateAction<Record<string, any[]>>> | ((m: Record<string, any[]>) => void);
}): Promise<{ childId?: string; addResult?: any; error?: string }> => {
  try {
    if (!opts || !opts.child) throw new Error('missing child payload');
    // 1) create child
    const childId = await createChildCustomer({
      parent_id: String(opts.child.parent_id || '').trim(),
      name: String(opts.child.name || '').trim(),
      detail: String(opts.child.detail || ''),
      tax_id: String(opts.child.tax_id || ''),
      addr: String(opts.child.addr || ''),
      postcode: String(opts.child.postcode || ''),
    });

    // 2) prepare contacts payload exactly like your screenshot (id=childId)
    const contactsNormalized = Array.isArray(opts.contacts)
      ? opts.contacts
          .map((c) => {
            const raw = c?.contactValue;
            // use null/undefined check to avoid TS comparing string vs number
            const str = raw != null ? String(raw).trim() : '';
            return { raw, str, contactType: c?.contactType, isDefault: !!c?.isDefault };
          })
          .filter(x => x && x.str.length > 0)
          .map((x, i) => ({
            contactType: String(x.contactType || (/@/.test(String(x.raw || '')) ? 'Email' : 'Telephone')).trim(),
            contactValue: x.str,
            isDefault: !!x.isDefault || i === 0,
          }))
      : [];

    // if user provided a single contact point name/position, call addContactPoint with that name + contacts
    const nameForContactPoint = opts.contactPointName ?? opts.child.name ?? '';
    const positionForContactPoint = opts.contactPointPosition ?? '';

    // 3) call addContactPoint (will itself fetch authoritative contact list and update setMap if provided)
    const addResult = await addContactPoint(childId, nameForContactPoint, positionForContactPoint, contactsNormalized, opts.setMap);

    return { childId, addResult };
  } catch (err: any) {
    return { error: String(err?.message ?? err) };
  }
};

// TS global declarations so customer.tsx can reference names without import
declare global {
  // eslint-disable-next-line no-var
  var localCreateParentCustomer: (companyName: string) => Promise<string>;
  // eslint-disable-next-line no-var
  var localCreateChildCustomer: (child: { parent_id: string; name: string; detail?: string; tax_id?: string; addr?: string; postcode?: string; }) => Promise<string>;
}
// bind to globalThis at runtime
try {
  (globalThis as any).localCreateParentCustomer = createParentCustomer;
  (globalThis as any).localCreateChildCustomer = createChildCustomer;
} catch { /* noop */ }
// --- END add ---

export async function addContactPoint(
  arg1: Record<string, any> | string,
  name?: string,
  position?: string,
  contacts?: Contact[],
  setMap?: React.Dispatch<React.SetStateAction<Record<string, Employee[]>>> | ((m: Record<string, Employee[]>) => void),
): Promise<{ success: boolean; contact_id?: string; contactList?: Employee[]; raw?: any; message?: string }> {
  const rawPayload = typeof arg1 === 'string'
    ? { id: arg1, name, position, contacts: Array.isArray(contacts) ? contacts : [] }
    : arg1;

  const safePayload = {
    id: String(rawPayload.id ?? '').trim(),
    name: String(rawPayload.name ?? '').trim(),
    position: String(rawPayload.position ?? '').trim(),
    contacts: Array.isArray(rawPayload.contacts)
      ? rawPayload.contacts
          .filter(c => c && String(c.contactValue || '').trim() !== '')
          .map((c: Contact, i: number): Contact => ({
            contactType: String(c.contactType || (String(c.contactValue).includes('@') ? 'email' : 'telephone')).trim(),
            contactValue: String(c.contactValue).trim(),
            isDefault: !!c.isDefault || i === 0,
          }))
      : [],
  };

  if (!safePayload.id || safePayload.contacts.length === 0) {
    return { success: false, message: 'missing id or contacts', raw: null };
  }

  let res: any = null;
  try {
    res = await apiFetch(`${API_BASE}/add_contactpoint`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(safePayload),
    });
  } catch (err) {
    if (API_DEBUG) console.warn('[addContactPoint] network error', err);
    res = null;
  }

  const success = !!(res && (res.success === true || res.message === 'Success'));
  const contact_id = res?.contact_id ?? res?.contactId ?? res?.id;

  let contactList: Employee[] | undefined;
  try {
    contactList = await fetchContactListByChildId(safePayload.id).catch(() => []);
    if (typeof setMap === 'function' && Array.isArray(contactList)) {
      // Prefer React.Dispatch<SetStateAction<...>> form to preserve previous state
      try {
        (setMap as React.Dispatch<React.SetStateAction<Record<string, Employee[]>>>)(prev => ({
          ...(prev || {}),
          [safePayload.id]: contactList!,
        }));
      } catch {
        // Fallback for plain setter signature: (map) => void
        try {
          (setMap as (m: Record<string, Employee[]>) => void)({
            [safePayload.id]: contactList!,
          });
        } catch { /* no-op */ }
      }
    }
  } catch {
    contactList = [];
  }

  return {
    success,
    contact_id,
    contactList,
    raw: res,
    message: res?.message || (success ? 'Success' : 'Failed'),
  };
}

// helper: fetch authoritative contact list (thin wrapper)
const fetchContactsAuthoritative = async (childId: string): Promise<Employee[]> => {
  if (!childId) return [];
  try {
    const list = await fetchContactListByChildId(childId).catch(() => []);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

// basic endpoints used by pages (single clean implementations)
export const delContact = async (
  contactId: string,
  childId?: string
): Promise<{ success: boolean; contactList?: Employee[]; raw?: any; message?: string } | null> => {
  if (!contactId) return { success: false, message: 'missing contactId' };

  const raw = await apiFetch(`${API_BASE}/del_contact/${encodeURIComponent(contactId)}`, { method: 'GET' }).catch(() => null);
  const success = !!(raw && (raw.success === true || raw.message === 'Success'));

  let contactList: Employee[] | undefined = undefined;
  if (childId) {
    contactList = await fetchContactsAuthoritative(String(childId));
  }

  return { success, contactList, raw, message: raw?.message };
};
export const delCustomer = async (customerId: string): Promise<any | null> => {
  if (!customerId) return null;
  return await apiFetch(`${API_BASE}/del_customer/${encodeURIComponent(customerId)}`, { method: 'GET' }).catch(()=> null);
};

export const transferCase = async (params: { case_id: string; object_id: string; name?: string; transfer_reason?: string; meta?: any }): Promise<{ success: boolean; message?: string; raw: any }> => {
  if (!params?.case_id || !params?.object_id) throw new Error('missing case_id or object_id');
  const payload: any = {
    case_id: params.case_id,
    object_id: params.object_id,
    ...(params.transfer_reason ? { transfer_reason: String(params.transfer_reason) } : {}),
  };
  try {
    try {
      localStorage.setItem(
        `transferred_${String(params.case_id)}`,
        JSON.stringify({ sid: params.object_id, name: params.name || '', ts: Date.now() })
      );
    } catch {}
    const raw = await apiFetch(`${API_BASE}/transfer_case`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);
    const success = !!raw && (raw.message === 'Success' || raw.success === true);
    return { success, message: raw?.message, raw };
  } catch (e) {
    return { success: false, message: 'error', raw: null };
  }
};
// ADD: record local ownership (case appears under engineer SID immediately)
export const recordLocalCaseOwnership = (sid: string, caseId: string) => {
  if (!sid || !caseId) return;
  try {
    const key = 'local_case_ownership';
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    const arr: string[] = Array.isArray(data[sid]) ? data[sid] : [];
    if (!arr.includes(caseId)) arr.unshift(caseId);
    data[sid] = arr.slice(0, 500);
    localStorage.setItem(key, JSON.stringify(data));
    window.dispatchEvent(new CustomEvent('myCaseUpdated', { detail: { sid, caseId } }));
  } catch {}
};

export const pendingCase = async (caseId: string): Promise<any | null> => {
  if (!caseId) return null;
  return await apiFetch(`${API_BASE}/pending_case/${encodeURIComponent(caseId)}`, { method: 'GET' }).catch(()=> null);
};
export const reopenCase = async (caseId: string): Promise<any | null> => {
  if (!caseId) return null;
  return await apiFetch(`${API_BASE}/reopen_case/${encodeURIComponent(caseId)}`, { method: 'GET' }).catch(()=> null);
};
export const closeCase = async (caseId: string): Promise<any | null> => {
  if (!caseId) return null;
  return await apiFetch(`${API_BASE}/close_case/${encodeURIComponent(caseId)}`, { method: 'GET' }).catch(()=> null);
};

export const updateHwcCase = async (payload: Record<string, any>): Promise<any> => {
  return await apiFetch(`${API_BASE}/update_hwc_case`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(()=> null);
};
export const updateRrCase = async (payload: Record<string, any>): Promise<any> => {
  return await apiFetch(`${API_BASE}/update_rr_case`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(()=> null);
};
export const updateRcaCase = async (payload: Record<string, any>): Promise<any> => {
  return await apiFetch(`${API_BASE}/update_rca_case`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(()=> null);
};
export const updateImplementCase = async (payload: Record<string, any>): Promise<any> => {
  return await apiFetch(`${API_BASE}/update_implement_case`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(()=> null);
};

export const requestForApproveCase = async (caseId: string): Promise<any | null> => {
  if (!caseId) return null;
  return await apiFetch(`${API_BASE}/request_for_approve_case/${encodeURIComponent(caseId)}`, { method: 'GET' }).catch(()=> null);
};

export const rejectCase = async (payload: { case_id: string; rejected_reason: string } | string, maybeReason?: string): Promise<any | null> => {
  try {
    // treat base as any to allow safe access to different possible keys without TS errors
    const base: any = (typeof payload === 'string') ? { case_id: payload, rejected_reason: String(maybeReason ?? '') } : { ...(payload || {}) } as any;

    // Try a few common variants so we match different backend expectations
    const variants: any[] = [
      base,
      { case_id: base.case_id, reject_reason: base.rejected_reason ?? base.reject_reason ?? base.reason ?? '' },
      { case_id: base.case_id, reason: base.rejected_reason ?? base.reject_reason ?? base.reason ?? '' },
      { case_id: base.case_id, rejected_reason: base.rejected_reason ?? base.reject_reason ?? base.reason ?? '' },
    ];

    for (const body of variants) {
      try {
        const res = await apiFetch(`${API_BASE}/reject`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(body),
        }).catch(() => null);
        if (res) return res;
      } catch {}
    }

    // Last-resort: try a GET-style fallback endpoint if server exposes it (some backends do)
    try {
      const getRes = await apiFetch(`${API_BASE}/reject/${encodeURIComponent(String(base.case_id || ''))}`, { method: 'GET' }).catch(() => null);
      if (getRes) return getRes;
    } catch {}

    return null;
  } catch {
    return null;
  }
};

export const setDefaultContact = async (
  contactId: string,
  childId?: string
): Promise<{ success: boolean; contactList?: Employee[]; raw?: any; message?: string }> => {
  if (!contactId) return { success: false, message: 'missing contactId' };

  const path = `${API_BASE}/set_default_contact/${encodeURIComponent(contactId)}`;
  let setRes: any = await apiFetch(path, { method: 'GET' }).catch(() => null);
  if (!setRes || (setRes && String(setRes.detail || '').toLowerCase().includes('method not allowed'))) {
    setRes = await apiFetch(path, { method: 'POST' }).catch(() => null);
  }

  const enableRes = await apiFetch(`${API_BASE}/enable_contact/${encodeURIComponent(contactId)}`, { method: 'GET' }).catch(() => null);

  // best-effort: fetch updated list when childId is provided
  let contactList: Employee[] | undefined = undefined;
  if (childId) {
    contactList = await fetchContactsAuthoritative(String(childId));
  }

  return {
    success: !!(setRes || enableRes),
    contactList,
    raw: { setDefaultRes: setRes, enableRes },
    message: (setRes && setRes.message) || (enableRes && enableRes.message),
  };
};

// alias expected by pages
export const setDefaultContactEndpoint = setDefaultContact;

export const deleteSubCompany = async (id: string): Promise<any | null> => {
  if (!id) return null;
  const childId = String(id);
  try {
    const contacts: any[] = Array.isArray(await fetchContactListByChildId(childId).catch(()=>[])) ? await fetchContactListByChildId(childId).catch(()=>[]) : [];
    if (Array.isArray(contacts) && contacts.length) {
      for (const c of contacts) {
        const cid = String(c?.contact_id ?? c?.id ?? c?.contactId ?? '').trim();
        if (cid) await delContact(cid, childId).catch(()=> null); // pass childId to refresh list
      }
    }
  } catch (e) { if (API_DEBUG) console.warn('[deleteSubCompany] cleanup error', e); }
  return await delCustomer(childId).catch(()=> null);
};

export const deleteContactById = async (contactId: string): Promise<boolean> => {
  if (!contactId) return false;
  const raw: any = await apiFetch(`${API_BASE}/del_contact/${encodeURIComponent(contactId)}`, { method: 'GET' }).catch(()=> null);
  return !!(raw && (raw.success === true || raw.message === 'Success'));
};

export const editCustomerInfo = async (payload: {
  id: string;
  parent_id?: string;
  name?: string;
  detail?: string;
  tax_id?: string;
  addr?: string;
  postcode?: string;
}): Promise<any> => {
  // Build exact payload shape required by backend
  const body = {
    id: String(payload.id || '').trim(),
    detail: String(payload.detail ?? '').trim(),
    tax_id: String(payload.tax_id ?? '').trim(),
    addr: String(payload.addr ?? '').trim(),
    postcode: String(payload.postcode ?? '').trim(),
  };

  if (API_DEBUG) console.debug('[editCustomerInfo] sending payload', body);

  const raw = await apiFetch(`${API_BASE}/edit_customer_info`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);

  // Normalize common response shapes into a predictable object used by UI
  if (!raw) {
    return { success: false, id: body.id, detail: body.detail, tax_id: body.tax_id, addr: body.addr, postcode: body.postcode, raw: null };
  }

  // Prefer server-returned fields when available, otherwise fall back to our sent values
  const normalized = {
    success: !!(raw && (raw.success === true || String(raw.message || '').toLowerCase().includes('success'))),
    id: String(raw?.id ?? raw?.customer_id ?? raw?.child_id ?? body.id),
    detail: raw?.detail ?? raw?.data?.detail ?? raw?.result?.detail ?? body.detail,
    tax_id: raw?.tax_id ?? raw?.taxId ?? raw?.data?.tax_id ?? body.tax_id,
    addr: (raw?.addr ?? raw?.address ?? raw?.data?.addr ?? raw?.data?.address ?? body.addr) ?? '',
    postcode: raw?.postcode ?? raw?.post_code ?? raw?.data?.postcode ?? body.postcode,
    raw,
  };

  return normalized;
};

export const editContactPointInfo = async (payload: {
  id: string;
  child_id?: string; // <-- accept child_id alias too
  contact_id?: string;
  name?: string;
  position?: string;
  contacts?: Contact[];
}): Promise<{ success: boolean; raw?: any; contactList?: Employee[]; childId?: string; contactId?: string; message?: string }> => {

  // Build contacts array tolerant to backend key naming (produce camelCase + snake_case aliases)
  const contacts = Array.isArray(payload.contacts)
    ? payload.contacts
        .filter(c => {
          const val = String((c as any).contactValue ?? (c as any).value ?? (c as any).contact_value ?? '').trim();
          return !!val;
        })
        .map((c: Contact) => {
          const cc: any = c as any;
          const val = String(cc.contactValue ?? cc.value ?? cc.contact_value ?? '').trim();
          const rawType = String(cc.contactType ?? cc.type ?? cc.contact_type ?? '').trim();
          const isEmail = /email/i.test(rawType) || /\@/.test(val);
          const contactType = isEmail ? 'Email' : 'Telephone';
          const isDefault = !!(cc.isDefault ?? cc.default ?? cc.is_full);
          return {
            // canonical (camelCase)
            contactType,
            contactValue: val,
            isDefault,
            // common snake_case alternatives for backend compatibility
            contact_type: contactType,
            contact_value: val,
            is_default: isDefault,
          };
        })
    : [];

  // build robust name / surname variants to satisfy backends that split name fields
  const rawName = String(payload.name ?? '').trim();
  const fullNameAlias = rawName; // also send as fullname/displayName
  let firstName = rawName;
  let lastName = '';
  if (rawName) {
    const parts = rawName.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      lastName = parts.slice(-1).join(' ');
      firstName = parts.slice(0, -1).join(' ');
    } else {
      firstName = parts[0] || '';
      lastName = '';
    }
  }

  // build position aliases
  const rawPosition = String(payload.position ?? '').trim();

  const body: any = {
    id: String(payload.id || '').trim(),
    // canonical fields
    name: rawName,
    // also send common fullname/displayName aliases (some backends read fullname/displayName)
    fullname: fullNameAlias,
    displayName: fullNameAlias,
    position: rawPosition,
    contacts,
    // name aliases (cover many possible backend expectations)
    contact_name: rawName,
    firstname: firstName,
    firstname_trimmed: firstName,
    lastname: lastName,
    surname: lastName,
    // also include first_name / last_name common snake_case variants
    first_name: firstName,
    last_name: lastName,
    // position aliases
    contact_position: rawPosition,
    job: rawPosition,
    role: rawPosition,
    // include contact_id and a contactId alias when provided so backend can identify the specific contact point to edit
    ...(payload.contact_id ? { contact_id: String(payload.contact_id).trim(), contactId: String(payload.contact_id).trim() } : {}),
  };

  // Send the minimal payload the backend expects:
  // { id, name, position, contacts: [{ contactType: "Email"|"Telephone", contactValue }, ...] }
  // Declare raw with explicit any so TS knows its type for later normalization
  let raw: any = null;
  try {
    // prefer payload aliases: id || child_id || customer_id/customerId || fallback to body.id
    const customerIdForApi = String(
      payload.id ??
      (payload as any).child_id ??
      (payload as any).customer_id ??
      (payload as any).customerId ??
      body.id ??
      ''
    ).trim();

    // IMPORTANT: Some backends expect `id` to be the contact_id (the Contact Point id).
    // If caller provided payload.contact_id, use it as the primary `id` field and
    // include the child/customer identifier under `child_id` so both pieces are available.
    const primaryIdForApi = payload.contact_id ? String(payload.contact_id).trim() : customerIdForApi;
    const childIdForApi = payload.contact_id ? customerIdForApi : undefined;

    const contactsForApi = Array.isArray(contacts)
      ? contacts
          .map((c:any) => {
            const val = String(c.contactValue ?? c.contact_value ?? c.value ?? '').trim();
            if (!val) return null;
            const rawCt = String(c.contactType ?? c.contact_type ?? c.type ?? '').trim();
            const isEmail = /email/i.test(rawCt) || /\@/.test(val);
            return {
              contactType: isEmail ? 'Email' : 'Telephone',
              contactValue: val,
            };
          })
          .filter(Boolean)
      : [];

    // include contact_id/contactId when provided so backend can identify existing contact point to update
    const apiBody: any = {
      // primary id: prefer contact_id when provided (many backends use id for contact_id)
      id: primaryIdForApi,
      // still include explicit contact_id aliases if present
      ...(payload.contact_id ? { contact_id: String(payload.contact_id).trim(), contactId: String(payload.contact_id).trim() } : {}),
      // if we used contact_id as primary id, also provide child_id so backend knows which customer/child this contact belongs to
      ...(childIdForApi ? { child_id: childIdForApi, customer_id: childIdForApi } : {}),
      name: String(rawName || firstName || '').trim(),
      position: String(rawPosition || '').trim(),
      contacts: contactsForApi,
    };

    try { if (API_DEBUG) console.debug('[api.editContactPointInfo] sending minimal apiBody', apiBody); } catch {}

    // FIRST: Try exact JSON shape (matching your Postman screenshot) as the primary request.
    try {
      const exactBody = {
        id: primaryIdForApi,
        ...(payload.contact_id ? { contact_id: String(payload.contact_id).trim(), contactId: String(payload.contact_id).trim() } : {}),
        ...(childIdForApi ? { child_id: childIdForApi, customer_id: childIdForApi } : {}),
        name: String(rawName || firstName || '').trim(),
        position: String(rawPosition || '').trim(),
        contacts: (contactsForApi || []).map((c:any) => ({
          contactType: String(c.contactType || c.contact_type || c.type || (/@/.test(String(c.contactValue || '')) ? 'Email' : 'Telephone')).trim(),
          contactValue: String(c.contactValue || c.contact_value || c.value || '').trim(),
        })),
      };

      if (API_DEBUG) console.debug('[api.editContactPointInfo] trying exact JSON payload', exactBody);
      raw = await apiFetch(`${API_BASE}/edit_contactpoint_info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(exactBody),
      }).catch(() => null);
      if (raw && API_DEBUG) console.debug('[api.editContactPointInfo] exact JSON response', raw);
    } catch (e) {
      if (API_DEBUG) console.warn('[api.editContactPointInfo] exact JSON attempt failed', e);
      raw = null;
    }

    // If exact JSON succeeded, skip the fallback variants and continue normalization below
    if (!raw) {
      // Existing fallback variants (camelCase / snake_case / lowercase / GET fallback)
      const tryBodies: { desc: string; body: any }[] = [];
      // 1) canonical camelCase (Email/Telephone) - as already prepared
      tryBodies.push({ desc: 'camelCase', body: apiBody });

      // 2) snake_case wrapper for contacts (contact_type/contact_value/is_default)
      const snakeContacts = (contactsForApi || []).map((c:any, i:number) => ({
        contact_type: String((c.contactType ?? c.contact_type ?? c.type ?? '')).trim() || (/@/.test(String(c.contactValue ?? '')) ? 'Email' : 'Telephone'),
        contact_value: String(c.contactValue ?? '').trim(),
        is_default: !!(c.isDefault ?? c.is_default ?? false) || i === 0,
      }));
      const snakeBody = {
        id: primaryIdForApi,
        ...(payload.contact_id ? { contact_id: String(payload.contact_id).trim() } : {}),
        ...(childIdForApi ? { child_id: childIdForApi, customer_id: childIdForApi } : {}),
        name: String(rawName || firstName || '').trim(),
        position: String(rawPosition || '').trim(),
        contact_list: snakeContacts,
        contacts: snakeContacts,
      };
      tryBodies.push({ desc: 'snake_case', body: snakeBody });

      // 3) lowercase contactType (email/telephone) variant
      const lowerContacts = (contactsForApi || []).map((c:any, i:number) => ({ contactType: String(c.contactType || '').toLowerCase(), contactValue: String(c.contactValue || ''), isDefault: !!c.isDefault || i===0 }));
      const lowerBody = { ...apiBody, contacts: lowerContacts };
      tryBodies.push({ desc: 'lowercaseTypes', body: lowerBody });

      // Attempt sending each body variant via POST; if none respond, try GET fallback
      raw = null;
      for (const attempt of tryBodies) {
        try {
          if (API_DEBUG) console.debug('[api.editContactPointInfo] trying variant', attempt.desc, attempt.body);
          const r = await apiFetch(`${API_BASE}/edit_contactpoint_info`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify(attempt.body),
          }).catch(() => null);
          if (r) { raw = r; if (API_DEBUG) console.debug('[api.editContactPointInfo] got response for', attempt.desc, raw); break; }
        } catch (e) {
          if (API_DEBUG) console.warn('[api.editContactPointInfo] post variant error', attempt.desc, e);
        }
      }

      // If still no raw, try GET fallback (some backends accept query params)
      if (!raw) {
        try {
          const q: Record<string,string> = {};
          if (payload.contact_id) q.contact_id = String(payload.contact_id);
          if (customerIdForApi) q.id = String(customerIdForApi);
          if (rawName) q.name = rawName;
          if (rawPosition) q.position = rawPosition;
          if (Array.isArray(contactsForApi) && contactsForApi.length) q.contacts = JSON.stringify(contactsForApi);
          const qs = Object.keys(q).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(q[k])}`).join('&');
          const url = `${API_BASE}/edit_contactpoint_info${qs ? `?${qs}&_=${Date.now()}` : `?_=${Date.now()}`}`;
          if (API_DEBUG) console.debug('[api.editContactPointInfo] trying GET fallback', url);
          raw = await apiFetch(url, { method: 'GET', headers: { 'Cache-Control': 'no-cache' } }).catch(() => null);
          if (API_DEBUG) console.debug('[api.editContactPointInfo] GET fallback response', raw);
        } catch (e) {
          if (API_DEBUG) console.warn('[api.editContactPointInfo] GET fallback failed', e);
        }
      }
    } // end if (!raw)
  } catch (err) {
    raw = null;
    if (API_DEBUG) console.warn('[api.editContactPointInfo] request failed', err);
  }

  // Normalize many possible response shapes into contactList + childId
  let contactList: Employee[] | undefined;
  let childId: string = String(body.id || '');

  try {
    if (raw) {
      if (raw.contact_list && Array.isArray(raw.contact_list.contact_list)) {
        contactList = normalizeContactList(raw.contact_list.contact_list);
      } else if (raw.contact_list && Array.isArray(raw.contact_list)) {
        contactList = normalizeContactList(raw.contact_list);
      } else if (Array.isArray(raw)) {
        contactList = normalizeContactList(raw);
      } else if (Array.isArray(raw.contacts)) {
        contactList = normalizeContactList(raw.contacts);
      } else if (Array.isArray(raw.data?.contact_list)) {
        contactList = normalizeContactList(raw.data.contact_list);
      } else if (Array.isArray(raw.data)) {
        contactList = normalizeContactList(raw.data);
      } else if (raw && typeof raw === 'object' && (raw.contact_id || raw.contactId || raw.name || raw.contacts)) {
        contactList = normalizeContactList([raw]);
      }

      // If raw contains a child/customer id field, use it (some backends return customer_id)
      const candidateChild = String(raw.customer_id ?? raw.customerId ?? raw.child_id ?? raw.childId ?? raw.id ?? '').trim();
      if (candidateChild) childId = candidateChild;

      // If nested 'contact_list' object exists that wraps an inner array under the same key (common shape)
      if (!contactList && raw.contact_list && typeof raw.contact_list === 'object') {
        for (const k of Object.keys(raw.contact_list)) {
          const v = (raw.contact_list as any)[k];
          if (Array.isArray(v) && v.length) { contactList = normalizeContactList(v); break; }
        }
      }
    }
  } catch (err) {
    console.warn('[api.editContactPointInfo] normalize failed', err);
    contactList = undefined;
  }

  // If server response didn't include an authoritative contact_list, try to fetch it (with retries).
  try {
    const shouldTryFetch = (!Array.isArray(contactList) || contactList.length === 0) && childId;
    if (shouldTryFetch) {
      // use exponential backoff polling helper
      const fetched = await fetchContactListWithExponentialBackoff(String(childId), 8, 300).catch(() => []);
      if (Array.isArray(fetched) && fetched.length > 0) {
        contactList = fetched;
      }
    }
  } catch (e) {
    if (API_DEBUG) console.warn('[api.editContactPointInfo] post-edit fetch failed', e);
  }

  const success = !!(raw && (raw.success === true || raw.message === 'Success'));
  // if backend didn't explicitly report success but we can see updated list, treat as success
  const finalSuccess = success || (Array.isArray(contactList) && contactList.length > 0);
  const contactId = String(raw?.contact_id ?? raw?.contactId ?? raw?.id ?? payload.contact_id ?? '').trim() || undefined;

  return { success: finalSuccess, raw, contactList, childId, contactId, message: raw?.message || (finalSuccess ? 'Success' : undefined) };
};

// NEW: explicit wrapper matching required JSON format
export const updateContactPoint = async (payload: {
  id: string;
  contact_id?: string; // <-- accept optional contact_id
  name: string;
  position?: string;
  contacts: { contactType: string; contactValue: string; isDefault?: boolean }[];
}): Promise<{ success: boolean; raw: any; message?: string }> => {
  const body: any = {
    id: String(payload.id || '').trim(),
    name: String(payload.name || '').trim(),
    position: String(payload.position || '').trim(),
    // include contact_id and alias when present so backend can edit the specific contact point
    ...(payload.contact_id ? { contact_id: String(payload.contact_id).trim(), contactId: String(payload.contact_id).trim() } : {}),
    contacts: Array.isArray(payload.contacts)
      ? payload.contacts
          .filter(c => c && String(c.contactValue || '').trim() !== '')
          .map((c, i) => {
            const val = String(c.contactValue || '').trim();
            const ctRaw = String(c.contactType || '').toLowerCase();
            const isEmail = /@/.test(val) || /email/i.test(ctRaw);
            const contactType = isEmail ? 'Email' : 'Telephone';
            const isDefault = !!c.isDefault || i === 0;
            return {
              // canonical (camelCase)
              contactType,
              contactValue: val,
              isDefault,
              // snake_case aliases
              contact_type: contactType,
              contact_value: val,
              is_default: isDefault,
            };
          })
      : [],
  };

  try { if (API_DEBUG) console.debug('[api.updateContactPoint] sending', body); } catch {}
  const raw = await apiFetch(`${API_BASE}/edit_contactpoint_info`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
  try { if (API_DEBUG) console.debug('[api.updateContactPoint] response', raw); } catch {}

  return { success: !!(raw && (raw.success === true || raw.message === 'Success')), raw, message: raw?.message };
};

// Get case list (tolerant to multiple backend shapes)
export const getCaseList = async (payload: {
  customerPage?: number;
  queryPerPage?: number;
  status?: string;
  searchString?: string;
} = {}): Promise<any[]> => {
  const body = {
    customerPage: payload.customerPage ?? 1,
    queryPerPage: payload.queryPerPage ?? 50,
    status: payload.status ?? 'open',
    searchString: payload.searchString ?? '',
  };

  // primary attempt (POST)
  let res: any = await apiFetch(`${API_BASE}/get_case_list`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);

  // fallbacks
  if (!res) res = await apiFetch(`${API_BASE}/get_case_list`, { method: 'GET' }).catch(() => null);
  if (!res) res = await apiFetch(`${API_BASE}/get_cases`, { method: 'GET' }).catch(() => null);

  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.case_list)) return res.case_list;
  if (Array.isArray(res.data?.case_list)) return res.data.case_list;
  return [];
};

// Get single case info by id (tolerant to paths/shapes)
export const getCaseInfo = async (caseId: string): Promise<any | null> => {
  if (!caseId) return null;
  const paths = [
    `${API_BASE}/get_case_info/${encodeURIComponent(caseId)}`,
    `${API_BASE}/case_info/${encodeURIComponent(caseId)}`,
    `${API_BASE}/get_case/${encodeURIComponent(caseId)}`,
    `${API_BASE}/case_details/${encodeURIComponent(caseId)}`,
  ];
  for (const url of paths) {
    const res: any = await apiFetch(url, { method: 'GET' }).catch(() => null);
    if (res) return res;
  }
  return null;
};

// Backward-compatible alias expected by the page
export const getContactList = async (childId: string) => {
  return await fetchContactListByChildId(childId);
};

// Create case wrapper (so the page can import from utils/api)
export const createCase = async (payload: any): Promise<any> => {
 
  const body: any = { ...payload };
  if (!('status' in body) && !('case_status' in body)) {
    body.status = 'open';
    body.case_status = 'open';
  }
  return await apiFetch(`${API_BASE}/create_case`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);
};

// Add: authenticate against SIMAD and persist roles + sid to storage
export const authenticateSimad = async (username: string, password: string, persist: boolean = true): Promise<{ raw: any; roles: string[]; sid: string | null }> => {
  if (!username || !password) throw new Error('missing credentials');
  const body = { username: String(username || ''), password: String(password || '') };
  const res: any = await apiFetch(`${API_BASE}/simad_auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);

  // tolerant parsing: support { role: [...], sid: '...' } or { roles: ..., sid: ... }
  const raw = res || {};
  let roles: string[] = [];
  if (Array.isArray(raw.role)) roles = raw.role.map((r:any)=>String(r).trim()).filter(Boolean);
  else if (Array.isArray(raw.roles)) roles = raw.roles.map((r:any)=>String(r).trim()).filter(Boolean);
  else if (typeof raw.role === 'string') roles = raw.role.split(',').map((s:string)=>s.trim()).filter(Boolean);
  else if (typeof raw.roles === 'string') roles = raw.roles.split(',').map((s:string)=>s.trim()).filter(Boolean);

  const sid = (raw.sid ?? raw.object_sid ?? raw.objectId ?? raw.objectId ?? null) ? String(raw.sid ?? raw.object_sid ?? raw.objectId ?? '').trim() : null;

  if (persist && typeof window !== 'undefined') {
    try {
      if (roles && roles.length) localStorage.setItem('roles', JSON.stringify(roles));
      if (sid) {
        sessionStorage.setItem('sid', sid);
        localStorage.setItem('sid', sid);
      }
      // keep isAuthenticated flag if backend logic depends on it
      if (raw.message && String(raw.message).toLowerCase().includes('success')) {
        localStorage.setItem('isAuthenticated', 'true');
      }
    } catch (e) { /* ignore storage errors */ }
  }

  return { raw, roles, sid };
};

// NEW: exponential backoff polling helper to fetch contact list until non-empty
export const fetchContactListWithExponentialBackoff = async (childId: string, maxAttempts = 8, initialDelayMs = 300, maxDelayMs = 3000): Promise<Employee[]> => {
	// defensive
	if (!childId) return [];
	for (let attempt = 1; attempt <= Math.max(1, maxAttempts); attempt++) {
		try {
			if (API_DEBUG) console.debug(`[api.fetchContactListWithExponentialBackoff] attempt ${attempt}/${maxAttempts} for childId=${childId}`);
			const res = await fetchContactListRaw(childId).catch(() => null);
			const arr = Array.isArray(res) ? res : [];
			if (arr && arr.length > 0) {
				// normalize into Employee[] before returning
				const normalized = normalizeContactList(arr);
				if (API_DEBUG) console.debug('[api.fetchContactListWithExponentialBackoff] got non-empty result', { childId, length: normalized.length });
				return normalized;
			}
		} catch (e) {
			if (API_DEBUG) console.warn('[api.fetchContactListWithExponentialBackoff] error', e);
		}
		// exponential backoff + jitter
		const baseDelay = Math.min(maxDelayMs, initialDelayMs * Math.pow(2, attempt - 1));
		const jitter = Math.floor(Math.random() * Math.min(200, Math.floor(baseDelay * 0.25)));
		const delay = baseDelay + jitter;
		await new Promise(r => setTimeout(r, delay));
	}
	return [];
};

// { changed code }
// add to default export list
export default {
  API_BASE,
  apiFetch,
  normalizeContactList,
  normalizeSid,
  reorderEmployees,
  getImages,
  getImage,
  fetchSupportTeam,
  fetchSupportTeamV2,
  getSupportTeam, // NEW
  fetchContactListRaw,
  fetchContactListByChildId,
  fetchContactListWithRetry,
  fetchParentCustomerList,
  fetchCustomers,
  addContactPoint,
  delContact,
  delCustomer,
  transferCase,
  recordLocalCaseOwnership, // NEW
  pendingCase,
  reopenCase,
  closeCase,
  updateHwcCase,
  updateRrCase,
  updateRcaCase,
  updateImplementCase,
  requestForApproveCase,
  rejectCase,
  setDefaultContact,
  setDefaultContactEndpoint,
  deleteSubCompany,
  createParentCustomer,
  createChildCustomer,
  createChildWithContacts, // NEW
  deleteContactById, // NEW
  editCustomerInfo,       // NEW
  editContactPointInfo,   // NEW
  updateContactPoint,     // NEW explicit wrapper
  getCaseList,
  getCaseInfo,
  getContactList,   // alias
  createCase,       // expose creator
  authenticateSimad,
};