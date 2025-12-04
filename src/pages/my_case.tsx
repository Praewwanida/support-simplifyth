import React, { useState, useEffect, useCallback } from 'react';
import Navbar from '../components/navbar';
import styles from '../styles/my_case.module.css';
import { useRouter } from 'next/router';
import { CaseData } from '../components/types';
import withAuth from '../components/withAuth';

const API_BASE = 'https://fastapi.simplifyth.com:8083';

async function postJson(path: string, body: any) {
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`POST ${path} failed: ${res.status} ${txt}`);
  }
  return res.json().catch(() => null);
}
async function getJson(path: string) {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
  return res.json().catch(() => null);
}

// local replacements:
const getCaseList = (payload: any) => postJson('/get_case_list', payload).catch(() => null);
const goToCaseDetails = (caseId: string, router: any, rejectReason?: string) => {
  try {
    if (rejectReason && String(rejectReason).trim()) {
      router.push({
        pathname: `/case-details/${caseId}`,
        query: { reject_reason: String(rejectReason).trim() }
      });
    } else {
      router.push(`/case-details/${caseId}`);
    }
  } catch {
    // fallback to full URL (encode reason when present)
    const q = rejectReason ? `?reject_reason=${encodeURIComponent(String(rejectReason))}` : '';
    window.location.href = `/case-details/${caseId}${q}`;
  }
};

// lightweight hook used to populate engineers list
function useFetchEngineers(setter: (arr: any[]) => void) {
  React.useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const data = await getJson('/get_support_team_info').catch(() => []);
        if (!mounted) return;
        setter(Array.isArray(data) ? data : (data?.content ?? []));
      } catch (e) {
        if (mounted) setter([]);
      }
    })();
    return () => { mounted = false; };
  }, [setter]);
}

interface Engineer {
  object_sid: string;
  name: string;
}

// add type alias for dropdown options
type Option = { value: string; label: string };

function MyCase() {
  const router = useRouter();
  const [cases, setCases] = useState<CaseData[]>([]);
  const [selectedStatus, setSelectedStatus] = useState("open");
  // change default to 'all' so type filter does not unintentionally drop newly created cases
  const [selectedType, setSelectedType] = useState("all");
  const [showAlert, setShowAlert] = useState(false);
  const [engineersDropdown, setEngineersDropdown] = useState<Engineer[]>([]);
  // debug state: keep small sample of last request/response to inspect in UI
  const [debugInfo, setDebugInfo] = useState<{ lastPayload?: any; lastListLength?: number; sample?: any[] }>({});
  // trigger refetch when other pages notify about case changes
  const [refetchCounter, setRefetchCounter] = useState(0);

  // helper: extract a comparable sid string from various shapes we might get from API/session
  const extractSid = (val: any): string => {
    if (val == null) return '';

    // If primitive string, try to extract a Windows SID pattern first (S-1-5-21-...)
    const tryExtractFromString = (str: string) => {
      if (!str) return '';
      // regex to find S-1-5-21(?:-[0-9]+)+/i
      const sidMatch = str.match(/S-1-5-21(?:-[0-9]+)+/i);
      if (sidMatch && sidMatch[0]) {
        return sidMatch[0].replace(/^["'<\s]+|["'>\s]+$/g, '').trim().toLowerCase();
      }
      // fallback: remove surrounding quotes/angles/whitespace and lowercase
      return str.replace(/^["'<\s]+|["'>\s]+$/g, '').trim().toLowerCase();
    };

    // primitives
    if (typeof val === 'string') {
      return tryExtractFromString(val);
    }
    if (typeof val === 'number') return String(val);

    // arrays - prefer first non-empty element
    if (Array.isArray(val) && val.length > 0) {
      for (const el of val) {
        const s = extractSid(el);
        if (s) return s;
      }
      return '';
    }

    // object shapes - try common sid fields then stringify fallback
    if (typeof val === 'object') {
      if (val.object_sid) return extractSid(val.object_sid);
      if (val.sid) return extractSid(val.sid);
      if (val.case_owner_sid) return extractSid(val.case_owner_sid);
      if (val.assigned_engineer_sid) return extractSid(val.assigned_engineer_sid);
      if (val.case_owner) return extractSid(val.case_owner);
      if (val._id && (typeof val._id === 'string' || typeof val._id === 'number')) return extractSid(val._id);
      if (val._id && typeof val._id === 'object' && (val._id.$oid || val._id.oid)) return extractSid(val._id.$oid || val._id.oid);
      if (val.id) return extractSid(val.id);
      // fallback: try to stringify and clean (and extract SID if present)
      try {
        const s = String(val);
        if (s && !s.includes('[object')) return tryExtractFromString(s);
      } catch { /* ignore */ }
    }
    return '';
  };
  
  // Read session SID robustly from several possible session/local storage keys or JSON wrappers.
  const [sessionSidRaw, setSessionSidRaw] = useState<any>(null);
  useEffect(() => {
    // priority: use sid from URL query (redirects from approve attach sid)
    const sidFromQuery = router?.query?.sid ? String(router.query.sid) : '';
    if (sidFromQuery) {
      setSessionSidRaw(sidFromQuery);
      return;
    }

    if (typeof window === 'undefined') return;
    const storageKeys = [
      'sid', 'object_sid', 'objectSid', 'user', 'user_info', 'auth_user', 'loginUser', 'login_data', 'userData'
    ];
    const candidateFields = [
      'sid', 'object_sid', 'objectSid', 'user_sid', 'case_owner_sid', 'id', '_id'
    ];
    let found: any = null;
    for (const key of storageKeys) {
      const val = sessionStorage.getItem(key) ?? localStorage.getItem(key);
      if (!val) continue;
      // try parse JSON wrapper
      try {
        const parsed = JSON.parse(val);
        // search commonly used fields inside parsed object
        for (const f of candidateFields) {
          if (parsed && (parsed[f] !== undefined && parsed[f] !== null && parsed[f] !== '')) {
            found = parsed[f];
            break;
          }
        }
        if (found) break;
      } catch {
        // not JSON, treat as raw string
        found = val;
        break;
      }
    }
    // final fallback: try plain 'sid' even if empty
    if (!found) {
      found = sessionStorage.getItem('sid') ?? localStorage.getItem('sid') ?? null;
    }
    setSessionSidRaw(found);
  }, [router?.query?.sid]);
  
  // small convenience: expose debug info in console whenever it updates
  useEffect(() => {
    if (debugInfo.lastPayload || debugInfo.lastListLength !== undefined) {
      console.info('MyCase debugInfo:', debugInfo);
    }
  }, [debugInfo]);

  // normalized session sid used throughout (lowercased by extractSid)
  const sidFromStorage = extractSid(sessionSidRaw);

  // debug: show raw and normalized sid to help verify matching with API case_owner
  useEffect(() => {
    if (typeof window !== 'undefined') {
      console.debug('MyCase SID debug -> raw from storage:', sessionSidRaw, 'normalized:', sidFromStorage);
    }
  }, [sessionSidRaw, sidFromStorage]);
  
   // compare engineer object_sid using extractSid as well (normalize both sides)
   const engineerObj = engineersDropdown.find(e => extractSid(e.object_sid) === sidFromStorage);

  useFetchEngineers(setEngineersDropdown);

  // --- NEW helper: gather all candidate SIDs for a case (string/array/object/comma-list) ---
  const getCaseSids = (c: any): string[] => {
    const found = new Set<string>();

    // recursive walker that normalizes and extracts SID patterns from primitives and objects
    const walk = (val: any) => {
      if (val == null) return;
      if (typeof val === 'string') {
        // prefer extractSid normalization
        const norm = extractSid(val);
        if (norm) found.add(norm);
        // also try to capture raw Windows SID fragments inside a larger string
        const m = val.match(/S-1-5-21(?:-[0-9]+)+/ig);
        if (m) m.forEach(mm => found.add(String(mm).replace(/^["'<\s]+|["'>\s]+$/g, '').trim().toLowerCase()));
        return;
      }
      if (typeof val === 'number') {
        found.add(String(val));
        return;
      }
      if (Array.isArray(val)) {
        for (const el of val) walk(el);
        return;
      }
      if (typeof val === 'object') {
        // check common known fields first for speed
        const likelyFields = [
          'assigned_engineer_sid', 'case_owner', 'assigned_engineer', 'owner_sid', 'case_owner_sid',
          'assigned_engineers', 'assigned_engineer_sids', 'owners', 'owner', 'assigned', 'case_owner_name'
        ];
        for (const k of likelyFields) {
          if (val[k] !== undefined) walk(val[k]);
        }
        // then shallow-scan all properties once
        for (const k of Object.keys(val)) {
          try {
            walk(val[k]);
          } catch { /* ignore individual property errors */ }
        }
      }
    };

    walk(c);
    return Array.from(found);
  };
   // --- end new helper ---

  // ADD helper to read local transfer backup
  const getLocalTransferSid = (caseId: string): { sid?: string; name?: string } => {
    try {
      const raw = localStorage.getItem(`transferred_${caseId}`);
      if (!raw) return {};
      const obj = JSON.parse(raw);
      const sid = obj.object_sid || obj.sid || obj.object_id;
      const name = obj.name;
      return { sid, name };
    } catch { return {}; }
  };

  useEffect(() => {
    if (
      sidFromStorage &&
      engineersDropdown.length > 0 &&
      !engineerObj
    ) {
      console.warn('SID in sessionStorage does not match the logged-in engineer object_sid:', sidFromStorage);
    }
  }, [sidFromStorage, engineerObj, engineersDropdown.length]);

  // Listen for in-window custom event and cross-window localStorage changes
  useEffect(() => {
    const onCasesUpdated = () => setRefetchCounter(c => c + 1);
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'casesUpdatedAt') setRefetchCounter(c => c + 1);
    };
    // ADD: listen for direct transfer update event
    const onMyCaseUpdated = () => setRefetchCounter(c => c + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener('casesUpdated', onCasesUpdated);
      window.addEventListener('storage', onStorage);
      window.addEventListener('myCaseUpdated', onMyCaseUpdated);
    }
    return () => {
      try {
        if (typeof window !== 'undefined') {
          window.removeEventListener('casesUpdated', onCasesUpdated);
          window.removeEventListener('storage', onStorage);
          window.removeEventListener('myCaseUpdated', onMyCaseUpdated);
        }
      } catch {}
    };
  }, []);

  // call fetch helper on mount and whenever filters change
  useEffect(() => {
    let mounted = true;
    const run = async () => {
      try {
        const reqStatus = normalizeStatusRequest(selectedStatus); // already exists
        const baseBody: any = {
          customerPage: 1,
          queryPerPage: 200,
          status: reqStatus,
          searchString: '',
        };

        // CHANGED: include object_id (API in Postman uses this key)
        const tryBodies = [
          { ...baseBody, object_id: sidFromStorage || '' },
          { ...baseBody, object_sid: sidFromStorage || '' },
          { ...baseBody, objectSid: sidFromStorage || '' },
          { ...baseBody, case_owner_sid: sidFromStorage || '' },
          // final fallback: no sid — fetch all and filter client-side
          { ...baseBody },
        ];

        let data: any = null;
        let list: any[] = [];
        for (const payload of tryBodies) {
          try {
            console.debug('getCaseList request payload:', payload);
            const resp = await getCaseList(payload);
            if (!resp) {
              // try next payload
              continue;
            }
            // normalize shapes - try common roots first, then a robust finder
            if (Array.isArray((resp as any).case_list)) list = (resp as any).case_list;
            else if (resp.data && Array.isArray(resp.data.case_list)) list = resp.data.case_list;
            else if (Array.isArray((resp as any).cases)) list = (resp as any).cases;
            else if (resp.data && resp.data.caseDetails) list = Array.isArray(resp.data.caseDetails) ? resp.data.caseDetails : [resp.data.caseDetails];
            else {
              const found = findFirstArray(resp, 6);
              list = Array.isArray(found) ? found : [];
            }
 
             // update debug UI state with small sample (first 3 rows) and payload used
             setDebugInfo({ lastPayload: payload, lastListLength: Array.isArray(list) ? list.length : 0, sample: Array.isArray(list) ? list.slice(0, 3) : [] });
             // verbose debugging: show full response object and first rows
            console.debug('getCaseList full resp object (for payload):', resp);
            try {
              const respStr = JSON.stringify(resp);
              console.debug('getCaseList full resp JSON length:', respStr.length, 'preview:', respStr.slice(0, 800));
            } catch {}
            console.debug('getCaseList response for payload (len):', Array.isArray(list) ? list.length : 0, payload, 'sample:', Array.isArray(list) ? list.slice(0,3) : []);
             // if we got at least one case, accept this result and stop trying further fallbacks
             if (Array.isArray(list) && list.length > 0) {
               data = resp;
               break;
             }
             // otherwise continue to next payload (fallback)
            // if list empty here, log raw resp for debugging
            if ((!Array.isArray(list) || list.length === 0)) {
              console.debug('getCaseList no array found for payload, raw response:', resp);
            }
          } catch (innerErr) {
            console.warn('getCaseList attempt failed for payload, trying next. err:', innerErr);
            // try next payload
          }
        }

        // After we have a 'list' (may include non-object entries), filter to objects that match the logged-in SID
        const rawList = Array.isArray(list) ? list : [];
        const objsOnly = rawList.filter(it => it && typeof it === 'object');
        const transformed = objsOnly.map(ci => {
          const caseId = String(ci.case_id ?? ci.caseId ?? ci._id ?? ci.id ?? '').trim();
          const local = getLocalTransferSid(caseId);
          const candSids = [
            ci.assigned_engineer_sid,
            ci.case_owner_sid,
            ci.case_owner,
            ci.assigned_engineer,
            ci.object_sid,
            ci.object_id,
            ...(Array.isArray(ci.assigned_engineers) ? ci.assigned_engineers : []),
            local.sid
          ].filter(Boolean).map(extractSid);
          const canonicalOwnerSid = candSids.find(s => s && s.startsWith('s-1-5-21')) || candSids.find(Boolean) || '';
          const canonicalOwnerName =
            (local.name) ||
            ci.assigned_engineer_name ||
            ci.case_owner_name ||
            (canonicalOwnerSid && engineersDropdown.find(e => extractSid(e.object_sid) === canonicalOwnerSid)?.name) ||
            '';
          // normalize status for pending logic
          const normalizedStatus = (() => {
            let v = getStatusText(ci);
            // CHANGED: fallback to requested status if API gives no status
            if (!v) v = reqStatus;
            return v;
          })();

          // compute reject reason once and attach for table display
          const rejectReasonDisplay = resolveRejectReason(ci);

          return {
            ...ci,
            canonicalOwnerSid,
            canonicalOwnerName,
            _localTransfer: local,
            _normalizedStatus: normalizedStatus,
            reject_reason_display: rejectReasonDisplay
          };
        });

        // CHANGED: strict filtering only by user SID (no pending relaxation)
        let finalList = sidFromStorage
          ? transformed.filter(t => belongsToUser(t, sidFromStorage))
          : [];
 
        // FALLBACK: if user asked for "reopen" but nothing matched by strict SID rules,
        // include cases that have a reject reason recorded (server field OR localStorage),
        // and prefer items that belongToUser OR have local/transfer records. This helps when
        // the reopen flow wrote rejected_{caseId} or when owner SID wasn't matched exactly.
        try {
          if (String(selectedStatus || '').toLowerCase() === 'reopen' && finalList.length === 0) {
            const expanded = transformed.filter(t => {
              const cid = String(t.case_id ?? t.caseId ?? t._id ?? t.id ?? '').trim();
              const hasReject = String(resolveRejectReason(t) || '').trim().length > 0;
              // local rejected_{id} fallback
              let localReject = false;
              try { localReject = Boolean(localStorage.getItem(`rejected_${cid}`)); } catch {}
              const locallyOwned = localOwnedIdsRef.current.has(cid);
              // accept if a reject reason exists AND either belongsToUser OR we have a local hint
              return hasReject && (belongsToUser(t, sidFromStorage) || localReject || locallyOwned);
            });
            if (expanded.length) {
              finalList = expanded;
              console.debug('[MyCase] reopen fallback matched', expanded.map(x => getCaseId(x)));
            }
          }
        } catch (e) { console.warn('reopen fallback check failed', e); }
 
         setDebugInfo(prev => ({
           ...prev,
           lastFilteredCount: finalList.length
         }));
         if (mounted) setCases(finalList);
      } catch (err) {
        console.error('getCaseList error:', err);
        if (mounted) setShowAlert(true);
      }
    };
    run();
    return () => { mounted = false; };
  }, [selectedStatus, selectedType, sidFromStorage, setCases, setShowAlert, refetchCounter, engineersDropdown]);

  // Read status from URL query (so /my_case?status=reopen works)
  useEffect(() => {
    if (!router) return;
    const qsStatus = router.query?.status;
    if (qsStatus) {
      const s = String(qsStatus).toLowerCase();
      setSelectedStatus(s);
    }
  }, [router?.query?.status]);

  const statusOptions: Option[] = [
    { value: 'open', label: 'Open' },
    { value: 'reopen', label: 'Reopen' },
    { value: 'pending', label: 'Pending' },
    { value: 'close', label: 'Closed' },
  ];

  const typeOptions: Option[] = [
    { value: 'all', label: 'All Types' },
    { value: 'HWC', label: 'Hardware Claim (HWC)' },
    { value: 'RR', label: 'Request & Response (RR)' },
    { value: 'RCA', label: 'Root Cause Analysis (RCA)' },
    { value: 'IMPLEMENT', label: 'Implement' },
  ];

  const normalizeType = (type: string) => {
    if (!type) return '';
    const t = type.toLowerCase();
    if (t.includes('hwc') || t.includes('hardware')) return 'hwc';
    if (t.includes('rr')) return 'rr';
    if (t.includes('rca')) return 'rca';
    if (t.includes('implement') || t.includes('imp')) return 'implement';
    return t;
  };

  const normalizeStatus = (status: string) => {
    if (!status) return '';
    return status.toLowerCase();
  };

  // ADD: normalize status to what backend expects in request payloads
  const normalizeStatusRequest = (s: string) => {
    const v = (s || '').toLowerCase().trim();
    if (!v) return v;
    if (v === 'close') return 'closed';
    if (v === 'approving') return 'approval';
    return v;
  };

  // ADD: pick first non-empty string
  const pickFirst = (...vals: any[]) => {
    for (const v of vals) {
      if (v === null || v === undefined) continue;
      const s = String(v).trim();
      if (s) return s;
    }
    return '';
  };

  // ADD: read status from many possible keys and normalize
  const getStatusText = (c: any): string => {
    const raw = pickFirst(
      c.status,
      c.case_status,
      c.state,
      c.approval_status,
      c.status_name,
      c.statusName,
      c.current_status,
      c.currentStatus,
      c.caseStatus,
      c.ticket_status,
      c.workflow_status,
      c.stage,
      c.status?.name,
      c.status?.value
    );
    if (raw === null || raw === undefined) return '';
    let s = String(raw).trim();
    const map: Record<string, string> = {
      '0': 'open',
      '1': 'pending',
      '2': 'approval',
      '3': 'reopen',
      '4': 'closed',
      '5': 'closed'
    };
    const lower = s.toLowerCase();
    let normalized = map[lower] || map[s] || lower;
    if (normalized === 'close') normalized = 'closed';
    if (normalized === 'approving') normalized = 'approval';
    return normalized;
  };

  const getCaseId = (caseItem: CaseData): string => {
    return caseItem.caseId || (caseItem as any)._id || 'N/A';
  };

  // ADD: read local transfer backup
  const readLocalTransfer = (caseId: string) => {
    if (!caseId) return null;
    try {
      const raw = localStorage.getItem(`transferred_${caseId}`);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch { return null; }
  };

  // helper: detect placeholder owner strings (reuse same regex)
  const isPlaceholderOwnerValue = (v: any) => {
    if (v === null || v === undefined) return true;
    const s = String(v).trim().toLowerCase();
    if (!s) return true;
    return /^(no personinfo|n\/a|na|none|unknown|null|-|not set|no-data)$/i.test(s);
  };

  // ADD: deep string search of SID in a case object (cheap JSON stringify scan)
  const includesSidDeep = (obj: any, sid: string): boolean => {
    if (!sid) return false;
    try {
      const raw = JSON.stringify(obj).toLowerCase();
      return raw.includes(sid.toLowerCase());
    } catch { return false; }
  };

  // ADD: read locally recorded ownership (recordLocalCaseOwnership likely wrote something)
  // We scan flexible key patterns to be resilient.
  const getLocallyOwnedCaseIds = (sid: string): Set<string> => {
    const out = new Set<string>();
    if (typeof window === 'undefined' || !sid) return out;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        // include transferred_* and local_case_ownership keys too
        if (/owned|case_own|my_cases|caseHistory|local_case_ownership|transferred_/i.test(k)) {
          try {
            const val = localStorage.getItem(k);
            if (!val) continue;
            // accept JSON array or object with sid mapping
            if (val.startsWith('{') || val.startsWith('[')) {
              const parsed = JSON.parse(val);
              if (Array.isArray(parsed)) {
                parsed.forEach(v => {
                  const idStr = String(v?.case_id ?? v?.caseId ?? v?._id ?? v).trim();
                  const ownerSid = String(v?.sid ?? v?.object_sid ?? v?.assigned_engineer_sid ?? '').trim().toLowerCase();
                  if (idStr && (ownerSid === sid.toLowerCase() || !ownerSid)) out.add(idStr);
                });
              } else if (parsed && typeof parsed === 'object') {
                Object.values(parsed).forEach((v: any) => {
                  try {
                    const idStr = String(v?.case_id ?? v?.caseId ?? v?._id ?? v).trim();
                    const ownerSid = String(v?.sid ?? v?.object_sid ?? v?.assigned_engineer_sid ?? '').trim().toLowerCase();
                    if (idStr && (ownerSid === sid.toLowerCase() || !ownerSid)) out.add(idStr);
                  } catch {}
                });
              }
            } else {
              // simple delimited list
              val.split(/[,;\s]+/).forEach(part => {
                const p = part.trim();
                if (p.length > 10) out.add(p);
              });
            }
          } catch {}
        }
      }
    } catch {}
    return out;
  };

  // cache locally owned ids
  const localOwnedIdsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    localOwnedIdsRef.current = getLocallyOwnedCaseIds(sidFromStorage);
  }, [sidFromStorage]);

  // --- END OF NEW CODE ---

  // helper: strict ownership check (case belongs to current user SID)
  const belongsToUser = (item: any, userSid: string): boolean => {
    if (!userSid || !item) return false;
    const norm = (v: any) => extractSid(v);
    // canonical owner
    const canonical = norm(item.canonicalOwnerSid);
    if (canonical && canonical === userSid) return true;
    // local transfer backup sid
    const backupSid = norm(item._localTransfer?.sid || item._localTransfer?.object_sid || item._localTransfer?.object_id);
    if (backupSid && backupSid === userSid) return true;
    // scan all discovered sids in object
    const all = getCaseSids(item);
    if (all.includes(userSid)) return true;
    return false;
  };

  // ADD: augment cases with transfer info & pending status override
  const augmentedCases = Array.isArray(cases) ? cases.map(c => {
    const cid = getCaseId(c);
    const bk = readLocalTransfer(cid);
    const rawStatus = getStatusText(c);
    let statusOverride = rawStatus;
    // if transferred and original status is empty/open show pending
    if (bk && (!rawStatus || rawStatus === 'open' || rawStatus === '-')) {
      statusOverride = 'pending';
    }
    // fill engineer if missing
    const engineerSid = (c as any).assigned_engineer_sid;
    const engineerName = (c as any).assigned_engineer || (c as any).assigned_engineer_name;
    let finalSid = engineerSid;
    let finalName = engineerName;
    if (bk) {
      if (!finalSid || isPlaceholderOwnerValue(finalSid)) finalSid = bk.object_sid || bk.sid || bk.object_id || finalSid;
      if (!finalName || isPlaceholderOwnerValue(finalName)) finalName = bk.name || finalName || finalSid;
    }
    return {
      ...c,
      _transferBackup: bk || undefined,
      _displayStatus: statusOverride,
      _displayEngineerSid: finalSid,
      _displayEngineerName: finalName
    };
  }) : [];

  // --- INSERT: canonicalize status helper BEFORE filteredCases ---
  const unifyStatus = (s: any) => {
    if (s === null || s === undefined) return '';
    try {
      const v = String(s).trim().toLowerCase();
      if (!v) return '';
      if (v.includes('reopen') || v.includes('re-open') || v.includes('reopened')) return 'reopen';
      if (v.includes('close') || v.includes('closed')) return 'close';
      if (v.includes('pending')) return 'pending';
      if (v.includes('approval') || v.includes('approv') || v === 'approving') return 'approval';
      if (v === 'open' || v === '0' || v === 'opened') return 'open';
      return v;
    } catch { return String(s); }
  };
  // --- END INSERT ---

  const filteredCases = Array.isArray(augmentedCases) ? augmentedCases.filter(c => {
    const cid = getCaseId(c);
    if (!cid || cid === '-' || cid.startsWith('local-')) return false;

    const selectedStatusValueRaw = String(selectedStatus || 'all').toLowerCase();
    const selectedStatusValue = selectedStatusValueRaw === 'all' ? 'all' : unifyStatus(selectedStatusValueRaw);

    const inferredOpen = ((c as any).open_day !== undefined) || (c as any).opened_date || (c as any).openDate;
    let statusValueRaw = String((c as any)._displayStatus || '').toLowerCase();
    if (!statusValueRaw) {
      if (selectedStatusValue === 'open' && inferredOpen) statusValueRaw = 'open';
      else if (selectedStatusValue !== 'all') statusValueRaw = normalizeStatusRequest(selectedStatusValueRaw);
    }
    const statusValue = unifyStatus(statusValueRaw);

    const typeValue = normalizeType((c as any).typeCase || (c as any).case_type);
    const typeMatch = selectedType.toLowerCase() === 'all' ? true : (typeValue === selectedType.toLowerCase());
    const statusMatch = selectedStatusValue === 'all' ? true : statusValue === selectedStatusValue;

    // CHANGED: strict ownership only
    const sidMatch = belongsToUser(c, sidFromStorage);

    return sidMatch && statusMatch && typeMatch;
  }) : [];

  // stronger debug: always print first few raw fields if nothing matched
  useEffect(() => {
    if (Array.isArray(cases) && cases.length > 0 && filteredCases.length === 0) {
      console.debug('MyCase debug (detailed): sessionSid=', sidFromStorage, 'cases total=', cases.length);
      cases.slice(0, 8).forEach((rcase: any, i: number) => {
        console.debug(`case[${i}] id=${getCaseId(rcase)} rawAssigned_engineer_sid=`, rcase.assigned_engineer_sid,
          'case_owner=', rcase.case_owner, 'assigned_engineers=', rcase.assigned_engineers,
          'raw object=', rcase);
        console.debug(`case[${i}] normalizedSids=`, getCaseSids(rcase));
      });
    }
  }, [cases, filteredCases.length, sidFromStorage]);

  const getTypeCaseAbbreviationWithSwitch = (typeCase: string) => {
    const raw = (typeCase ?? '').toString();
    const cleaned = raw.replace(/[^a-z0-9]+/gi, '').toLowerCase();
    if (!cleaned) return 'N/A';
    if (cleaned === 'hwc' || cleaned === 'hardware' || cleaned === 'hardwareclaim' || cleaned.startsWith('hwc')) return 'HWC';
    if (cleaned === 'rr' || cleaned === 'requestresponse' || cleaned === 'requestandresponse' || (cleaned.includes('request') && cleaned.includes('response'))) return 'RR';
    if (cleaned === 'rca' || cleaned === 'rootcause' || cleaned === 'rootcauseanalysis' || (cleaned.includes('root') && cleaned.includes('cause'))) return 'RCA';
    if (cleaned === 'implement' || cleaned === 'imp' || cleaned === 'implementation' || cleaned.startsWith('implement')) return 'IMPLEMENT';
    const fallback = raw.trim().toUpperCase();
    return fallback || 'N/A';
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr || dateStr === 'No Data') return 'N/A';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'N/A';
    // English (US) date format MM/DD/YYYY
    return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
  };

  // helper: find first array anywhere in nested response (robust, shallow recursion)
  const findFirstArray = (obj: any, depth = 6): any[] | null => {
    if (!obj || depth <= 0) return null;
    if (Array.isArray(obj)) return obj;
    if (typeof obj !== 'object') return null;
    const candidates = ['case_list','data','content','cases','rows','result','items','caseList'];
    for (const k of candidates) {
      if (k in obj) {
        const res = findFirstArray(obj[k], depth - 1);
        if (res) return res;
      }
    }
    for (const k of Object.keys(obj)) {
      try {
        const res = findFirstArray(obj[k], depth - 1);
        if (res) return res;
      } catch {}
    }
    return null;
  };

  // ADD: small display helper used by table rendering
  const displayOrDash = (v: any) => {
    if (v === null || v === undefined) return 'N/A';
    const s = String(v).trim();
    if (!s || s.toLowerCase() === 'n/a') return 'N/A';
    return s;
  };

  // ADD: robust extractor for reject reason for display in My Cases table
  const getRejectReasonFor = (item: any): string => {
    if (!item) return '';
    try {
      // try many common keys (flat and nested)
      const candidates = [
        item.rejected_reason,
        item.reject_reason,
        item.rejectReason,
        item.rejectedReason,
        item.updated_remark,
        item.updatedRemark,
        item.remark,
        item.reject,
        item.note,
        item.reject_reason_text,
        item.data?.reject_reason,
        item.data?.caseDetails?.reject_reason,
        item.data?.caseDetails?.rejectReason,
        item.caseDetails?.reject_reason,
        item.caseDetails?.rejectReason
      ];
      for (const c of candidates) {
        if (c !== undefined && c !== null) {
          const s = String(c).trim();
          if (s) return s;
        }
      }

      // fallback: check localStorage keys used by approve/reopen flows
      const idCandidates = [
        String(item.case_id ?? item.caseId ?? item._id ?? item.id ?? '').trim()
      ].filter(Boolean);
      for (const id of idCandidates) {
        try {
          const v = localStorage.getItem(`rejected_${id}`);
          if (v && String(v).trim()) return String(v).trim();
        } catch {}
      }

      // final fallback: check nested data stringification for "reject" keywords (cheap scan)
      try {
        const raw = JSON.stringify(item || {}).toLowerCase();
        const m = raw.match(/rejected_reason["']?\s*:\s*["']([^"']{3,})["']/);
        if (m && m[1]) return m[1].trim();
      } catch {}
    } catch {}
    return '';
  };

  // ADD: helper to compute a single reject reason for a case (checks common fields then localStorage)
  // NOTE: status "reopen" in our system typically originates from an Approver Reject -> reopen flow.
  // The reject reason may come from API fields (reject_reason / rejected_reason / updated_remark / remark)
  // or temporarily from localStorage key `rejected_{caseId}` inserted by the approve flow.
  function resolveRejectReason(item: any): string {
	// quick guard
	if (!item) return '';
	try {
		// common keys to try first (flat / nested)
		const candidates = [
			item.rejected_reason,
			item.reject_reason,
			item.rejectReason,
			item.rejectedReason,
			item.updated_remark,
			item.updatedRemark,
			item.remark,
			item.reject,
			item.note,
			item.reject_reason_text,
			item.data?.reject_reason,
			item.data?.caseDetails?.reject_reason,
			item.data?.caseDetails?.rejectReason,
			item.caseDetails?.reject_reason,
			item.caseDetails?.rejectReason
		];
		for (const c of candidates) {
			if (c !== undefined && c !== null) {
				const s = String(c).trim();
				if (s) return s;
			}
		}
		// fallback: check localStorage key rejected_{caseId}
		const idCandidates = [
			String(item.case_id ?? item.caseId ?? item._id ?? item.id ?? '').trim()
		].filter(Boolean);
		for (const id of idCandidates) {
			try {
				const v = localStorage.getItem(`rejected_${id}`);
				if (v && String(v).trim()) return String(v).trim();
			} catch {}
		}
	} catch {}
	return '';
}

  // ADD: compute reject reason for display with many fallbacks (server field -> mapped field -> localStorage -> URL query)
  function computeRejectForDisplay(item: any): string {
    try {
      // 1) already computed field on transformed object
      if (item?.reject_reason_display && String(item.reject_reason_display).trim()) return String(item.reject_reason_display).trim();

      // 2) try resolveRejectReason helper (covers many nested keys + localStorage rejected_{id})
      const resolved = resolveRejectReason(item);
      if (resolved && String(resolved).trim()) return String(resolved).trim();

      // 3) try localStorage using several id variations
      const ids = [
        String(item?.case_id ?? item?.caseId ?? item?._id ?? item?.id ?? '').trim(),
        String(item?._id ?? item?.case_id ?? item?.caseId ?? '').trim()
      ].filter(Boolean);
      for (const id of ids) {
        try {
          const v = localStorage.getItem(`rejected_${id}`);
          if (v && String(v).trim()) return String(v).trim();
        } catch {}
      }

      // 4) try URL query param (useful when redirected from Approve with reject_reason)
      if (typeof window !== 'undefined') {
        try {
          const params = new URLSearchParams(window.location.search);
          const q = (params.get('reject_reason') || params.get('rejected_reason') || params.get('remark') || '').trim();
          if (q) return q;
        } catch {}
      }

      // 5) fallback check common fields directly on item
      const directCandidates = [
        item?.reject_reason,
        item?.rejected_reason,
        item?.rejectReason,
        item?.rejectedReason,
        item?.updated_remark,
        item?.updatedRemark,
        item?.remark,
        item?.note
      ];
      for (const c of directCandidates) {
        if (c !== undefined && c !== null && String(c).trim()) return String(c).trim();
      }
    } catch (e) {
      console.warn('computeRejectForDisplay failed', e);
    }
    return ''; // empty => UI will show N/A via displayOrDash
  }

  return (
    <div className={styles.container}>
      <Navbar />
      <main className={styles.mainContent}>
        <h1 className={`${styles.h1} ${styles.centerText}`}>My Cases</h1>
        <div className={`${styles.filters} ${styles.centerJustify}`}>
          <div className={styles.filterItem}>
            <label htmlFor="status-filter" className={styles.filterLabel}>Status:</label>
            <select id="status-filter" className={styles.select} value={selectedStatus} onChange={e => setSelectedStatus(e.target.value)}>
              {statusOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div className={styles.filterItem}>
            <label htmlFor="type-filter" className={styles.filterLabel}>Type:</label>
            <select id="type-filter" className={styles.select} value={selectedType} onChange={e => setSelectedType(e.target.value)}>
              {typeOptions.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        {showAlert && <div className={styles.alert}>An error occurred while fetching cases! Please check console for details or try again.</div>}
        
        <div className={styles.tableSection}>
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
                <th>OWNER NAME</th>
                <th>REASON FOR REJECT</th>
              </tr>
            </thead>
            <tbody>
              {filteredCases.length > 0 ? filteredCases.map((caseItem: CaseData, idx: number) => {
                const caseId = getCaseId(caseItem);
                const inferredOpen = ((caseItem as any).open_day !== undefined) || (caseItem as any).opened_date || (caseItem as any).openDate;
                let statusNorm = (caseItem as any)._displayStatus || getStatusText(caseItem);
                if (!statusNorm) {
                  if (selectedStatus.toLowerCase() === 'open' && inferredOpen) {
                    statusNorm = 'open';
                  } else if (selectedStatus.toLowerCase() !== 'all') {
                    statusNorm = normalizeStatusRequest(selectedStatus);
                  }
                }
                const statusText = statusNorm ? statusNorm.toUpperCase() : '-';
                return (
                  <tr
                    key={caseId}
                    onClick={() => {
                      console.log('Click caseId:', caseId);
                      // compute reject reason from available sources for this row (server/localStorage/url)
                      const reason = (getRejectReasonFor(caseItem) || '').trim();
                      goToCaseDetails(caseId, router, reason || undefined);
                    }}
                    className={styles.clickableRow}
                  >
                    <td>{displayOrDash(caseId)}</td>
                    <td>{displayOrDash((caseItem as any).customer_name ?? (caseItem as any).companyName ?? (caseItem as any).company ?? (caseItem as any).customer ?? ((caseItem as any).customerDetails?.companyName))}</td>
                    <td>{displayOrDash((caseItem as any).subject ?? (caseItem as any).issue ?? (caseItem as any).description ?? (caseItem as any).title)}</td>
                    <td>{getTypeCaseAbbreviationWithSwitch((caseItem as any).typeCase || (caseItem as any).case_type || (caseItem as any).type)}</td>
                    <td>{displayOrDash(statusText)}</td>
                    <td>{formatDate((caseItem as any).opened_date ?? (caseItem as any).openDate ?? (caseItem as any).created_at ?? (caseItem as any).open_day)}</td>
                    <td>{displayOrDash((caseItem as any).days ?? (caseItem as any).days_open ?? (caseItem as any).open_days ?? (caseItem as any).open_day)}</td>
                    <td>{displayOrDash((caseItem as any).canonicalOwnerName ?? (caseItem as any).case_owner_name ?? (caseItem as any).assigned_engineer_name ?? (caseItem as any).case_owner ?? (caseItem as any).owner)}</td>
                    <td>
                      {displayOrDash(computeRejectForDisplay(caseItem))}
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan={9}>No cases found matching your filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}

export default withAuth(MyCase);