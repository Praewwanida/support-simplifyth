import React, { useEffect, useState } from 'react';
import Navbar from '../components/navbar';
import styles from '../styles/case_management.module.css';
import { Employee } from '../types/customer';
import { useRouter } from 'next/router';
import { useCaseContext } from '../contexts/CaseContext';
import withAuth from '../components/withAuth';
import {
  getCaseList,
  transferCase as apiTransferCase,
  fetchParentCustomerList,
  getContactList,
  fetchSupportTeam as apiFetchSupportTeam, // legacy (kept for fallback)
  getImage as apiGetImages,
  requestForApproveCase as apiRequestForApproval,
  pendingCase as setCaseToPendingPost,
  closeCase as closeCasePost,
  getCaseInfo as apiGetCaseInfo,
  reopenCase as apiReopenCase,
  createCase as apiCreateCase,
  getSupportTeam, // NEW
  recordLocalCaseOwnership,
} from '../utils/api';
import { normalizeSid } from '../utils/api';


interface CaseState {
  selectedCaseType: string;
  rr: {
    subject: string;
    hardwareModel: string;
    serialNumber: string;
    request: string;
    remark: string;
    assignedEngineer: string;
    images: Array<{ imageUrl: string; description: string } | { images: string[]; description: string }>;
  };
  rca: {
    subject: string;
    hardwareModel: string;
    serialNumber: string;
    symptom: string;
    remark: string;
    assignedEngineer: string;
    images: Array<{ imageUrl: string; description: string } | { images: string[]; description: string }>;
  };
  imp: {
    subject: string;
    hardwareModel: string;
    serialNumber: string;
    symptom: string;
    remark: string;
    assignedEngineer: string;
    images: Array<{ imageUrl: string; description: string } | { images: string[]; description: string }>;
  };
}


type SubCompany = {
  id: number;
  name: string;
};

type Customer = {
  id: number;
  name: string;
  detail: string; 
  addr: string;
  postcode: string;
  tax_id: string;
  employees: any[];
  company: string;
  subCompanies: any[];
  type?: 'parent' | 'child' | 'string';
};



type Engineer = {
  object_sid?: string;
  object_id?: string;
  objectSid?: string;
  id?: string | number;
  sid?: string;
  name?: string;
  email?: string;
  telephone?: string;
  [key: string]: any;
};

// FIXED: correct Action type declaration
type Action =
  | { type: 'SET_CASE_TYPE'; payload: string }
  | { type: 'UPDATE_CASE'; payload: { type: keyof CaseState; data: Partial<CaseState['rr']> } };


const initialState = {
  selectedCaseType: '',
  rr: { subject: '', hardwareModel: '', serialNumber: '', request: '', remark: '', assignedEngineer: '', images: [] },
  rca: { subject: '', hardwareModel: '', serialNumber: '', symptom: '', remark: '', assignedEngineer: '', images: [] },
  imp: { subject: '', hardwareModel: '', serialNumber: '', symptom: '', remark: '', assignedEngineer: '', images: [] },
};

const reducer = (state: CaseState, action: Action): CaseState => {
  switch (action.type) {
    case 'SET_CASE_TYPE':
      return { ...state, selectedCaseType: action.payload };

    case 'UPDATE_CASE':
      const typeKey = action.payload.type as keyof CaseState; 
      if (typeKey in state) {
        const currentTypeState = state[typeKey]; 
        if (typeof currentTypeState === 'object' && currentTypeState !== null) {
          return {
            ...state,
            [typeKey]: {
              ...currentTypeState, 
              ...action.payload.data, 
            },
          };
        }
      }
      return state;

    default:
      return state;
  }
};


interface UploadedImage {
  imageUrl?: string;
  images?: string[];
  description: string;
}

interface ReviewData {
  subject: string;
  hardwareModel: string;
  serialNumber: string;
  symptom: string;
  uploadedImages: UploadedImage[];
  remark?: string;
  assignedEngineer: string;}

interface CaseData {
  caseType: string;
  subject?: string;
  hardwareModel?: string;
  serialNumber?: string;
  symptom?: string;
  request?: string;  
  assignedEngineer?: string;
  images?: ({ imageUrl: string; description: string } | { images: string[]; description: string })[];
  remark?: string;}



// helper: normalize various id shapes to a plain string
const extractId = (val: any): string => {
  if (!val && val !== 0) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object' && val !== null) { 
    if (val.$oid && typeof val.$oid === 'string') return val.$oid;
    if (val.$id && typeof val.$id === 'object' && val.$id.$oid) return val.$id.$oid;
    if (val.oid && typeof val.oid === 'string') return val.oid;
    if (val.id && typeof val.id === 'string') return val.id;
    try {
      const s = String(val);
      if (s && !s.includes('[object')) return s;
    } catch (e) { /* ignore */ }
  }
  return '';
};

// ADD: helper to extract backend case id from various response shapes
const extractBackendCaseIdFromInfo = (info: any): string | null => {
  if (!info) return null;
  const root = info.caseDetails ?? info.data ?? info ?? {};
  const cand = root._id ?? root.case_id ?? root.caseId ?? root.id ?? root._raw?.case_id ?? root._raw?._id ?? null;
  if (cand) return extractId(cand);
  for (const k of ['_id','case_id','caseId','id']) {
    if (k in root && root[k]) return extractId(root[k]);
  }
  return null;
};

// REPLACE original saveTransferBackup with tolerant signature
// (was: const saveTransferBackup = (keyCaseId: string, sidValue: string, nameValue?: string, additional?: any) => { ... })
const saveTransferBackup = (keyCaseId?: string | null, sidValue?: string | null, nameValue?: string, additional?: any) => {
	// if missing keys don't attempt to write - prevents TS errors and avoids storing invalid data
	if (!keyCaseId || !sidValue) return;
	try {
		const data = { object_id: sidValue, object_sid: sidValue, sid: sidValue, name: nameValue || '', ts: Date.now(), extra: additional || null };
		localStorage.setItem(`transferred_${keyCaseId}`, JSON.stringify(data));
	} catch (e) { /* ignore storage errors */ }
};


const CaseManagement: React.FC = () => {
  const [selectedCustomer, setSelectedCustomer] = useState<string>('');
  const [contactPoints, setContactPoints] = useState<Employee[]>([]);
  const [selectedContactPoint, setSelectedContactPoint] = useState<Employee | null>(null);
  const [selectedCaseType, setSelectedCaseType] = useState<string>(''); 
  const [subject, setSubject] = useState<string>('');
  const [hardwareModel, setHardwareModel] = useState<string>('');
  const [serialNumber, setSerialNumber] = useState<string>('');
  const [symptom, setSymptom] = useState<string>('');
  const [remark, setRemark] = useState<string>('');
  const [assignedEngineer, setAssignedEngineer] = useState<string>('');
  const [validationErrors, setValidationErrors] = useState<any>({});
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [reviewData, setReviewData] = useState<any>(null); 
  const router = useRouter();  
  const { cases, setCases } = useCaseContext();  

  const [rrSubject, setRrSubject] = useState<string>('');
  const [rrHardwareModel, setRrHardwareModel] = useState<string>('');
  const [rrSerialNumber, setRrSerialNumber] = useState<string>('');
  const [rrRequest, setRrRequest] = useState<string>('');
  const [rrRemark, setRrRemark] = useState<string>('');
  const [rrAssignedEngineer, setRrAssignedEngineer] = useState<string>('');
  const [engineers, setEngineers] = useState<Engineer[]>([]); 


  const [rcaSubject, setRcaSubject] = useState<string>('');
  const [rcaHardwareModel, setRcaHardwareModel] = useState<string>('');
  const [rcaSerialNumber, setRcaSerialNumber] = useState<string>('');
  const [rcaSymptom, setRcaSymptom] = useState<string>('');
  const [rcaAssignedEngineer, setRcaAssignedEngineer] = useState<string>('');
  const [rcaRemark, setRcaRemark] = useState<string>('');

  const [impSubject, setImpSubject] = useState<string>('');
  const [impHardwareModel, setImpHardwareModel] = useState<string>('');
  const [impSerialNumber, setImpSerialNumber] = useState<string>('');
  const [impSymptom, setImpSymptom] = useState<string>('');
  const [impRemark, setImpRemark] = useState<string>('');
  const [impAssignedEngineer, setImpAssignedEngineer] = useState(""); 

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [issueDetails, setIssueDetails] = useState("");
  const [additionalRemarks, setAdditionalRemarks] = useState<string>('');
  const [selectedEngineerId, setSelectedEngineerId] = useState<string>('');
  const [pendingImages, setPendingImages] = useState<File[]>([]);
const [pendingDescriptions, setPendingDescriptions] = useState<string[]>([]);
const [isPreviewPopupOpen, setIsPreviewPopupOpen] = useState(false);



  const caseTypes = ['Hardware Claim (HWC)', 'Request & Response (RR)', 'Root Cause Analysis (RCA)', 'Implement'];
  const [isSubjectValid, setIsSubjectValid] = useState(true);
  const [isHardwareModelValid, setIsHardwareModelValid] = useState(true);
 
  const [supportTeam, setSupportTeam] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const caseType = selectedCaseType;
  

  const [caseHistory, setCaseHistory] = useState<any[]>([]); // à¹€à¸žà¸´à¹ˆà¸¡à¸à¸²à¸£à¸›à¸£à¸°à¸à¸²à¸¨ state caseHistory
  const [transferSelections, setTransferSelections] = useState<{ [caseId: string]: string }>({}); // removed stray error-comment

  // NOTE: removed duplicate `extractId` declaration here to avoid "Cannot redeclare block-scoped variable 'extractId'".
  // The top-level `extractId` defined earlier in this file is used throughout the component.

  // restore getCaseId used throughout this component (normalize many possible shapes)
  const getCaseId = (caseItem: any): string => {
    if (!caseItem) return '-';
    const candidates = [
      caseItem._id,
      caseItem._raw?._id,
      caseItem._raw?.case_id,
      caseItem._id?.$oid,
      caseItem.case_id,
      caseItem.case_id?.$oid,
      caseItem.caseId,
      caseItem.localId,
      caseItem.id,
      caseItem._raw?.caseId,
      caseItem._raw?.id,
    ];
    for (const cand of candidates) {
      const v = extractId(cand);
      if (v) return v;
    }
    return '-';
  };
  
  // HELPER: try to resolve an engineer SID and name using our loaded engineers list.
  // Accepts either a name or an id-like value and returns { sid, name } (empty strings when unresolved).
  const resolveEngineerSidByNameOrId = (ownerValue: any): { sid: string; name: string } => {
    if ((ownerValue === null || ownerValue === undefined) && ownerValue !== 0) return { sid: '', name: '' };
    const raw = String(ownerValue ?? '').trim();
    if (!raw) return { sid: '', name: '' };

    // 1) try exact id match against many possible fields
    const byId = engineers.find(e => {
      const candidates = [
        String(e.object_sid ?? e.primary_id ?? e.object_id ?? e.sid ?? e.id ?? '').trim(),
      ];
      return candidates.some(c => c && c === raw);
    });
    if (byId) {
      return { sid: String(byId.object_sid ?? byId.primary_id ?? byId.object_id ?? byId.sid ?? byId.id ?? '').trim(), name: byId.name || '' };
    }

    // 2) try case-insensitive name matching (exact or partial)
    const low = raw.toLowerCase();
    const byName = engineers.find(e => {
      const n = String(e.name ?? '').trim().toLowerCase();
      if (!n) return false;
      return n === low || n.includes(low) || low.includes(n);
    });
    if (byName) {
      return { sid: String(byName.object_sid ?? byName.primary_id ?? byName.object_id ?? byName.sid ?? byName.id ?? '').trim(), name: byName.name || '' };
    }

    return { sid: '', name: '' };
  };

  // HELPER: normalize a value for owner comparison (prefer normalized SID, else lowercase string)
  const normalizeForCompare = (v: any): string => {
    const s = String(v ?? '').trim();
    if (!s) return '';
    const sid = normalizeSid(s);
    return sid ? sid : s.toLowerCase();
  };
  
  // ===== INSERT: navigate to case-details page when clicking a row =====
  const navigateToCaseDetail = (caseItem: any) => {
    const id = getCaseId(caseItem) !== '-' ? getCaseId(caseItem) : (extractId(caseItem._id ?? caseItem.caseId ?? caseItem.case_id ?? caseItem.id) || '');
    if (!id) {
      alert('Cannot open case details: invalid Case ID');
      return;
    }
    router.push(`/case-details/${encodeURIComponent(String(id))}`);
  };
  // ===== END INSERT =====
  
  // call backend to transfer case, refresh list and close modal on success
  const transferCase = async (caseItem: any, engineerSid: string) => {
    if (!caseItem) { 
      alert('No case selected'); 
      return; 
    }
    if (!engineerSid) { 
      alert('Please select an engineer'); 
      return; 
    }

    const caseId = extractId(
      caseItem.caseId ??
      caseItem._id ??
      caseItem.case_id ??
      caseItem.id ??
      caseItem._raw?._id ??
      caseItem._raw?.case_id
    ) || '';
    if (!caseId) { 
      alert('Invalid Case ID'); 
      return; 
    }

    const canonicalSid = canonicalEngineerSid(engineerSid);
    const engObj = engineers.find(e =>
      [e.object_sid, e.primary_id, e.sid, e.object_id, e.id].map(x => String(x || '').trim()).includes(canonicalSid)
    );
    const displayName = engObj ? getEngineerDisplayName(engObj) : canonicalSid;

    // FIX: build payload as any to include extra keys without TS error
    const payload: any = {
      case_id: caseId,
      object_id: canonicalSid,
      name: displayName,
      transfer_reason: 'UI transfer',
      // extras for other API variants
      object_sid: canonicalSid,
      assigned_engineer_sid: canonicalSid,
    };

    const res: any = await apiTransferCase(payload as any).catch(() => null);
    const ok = !!res && (res.success === true || res.ok === true || res.message === 'Success');
    if (!ok) {
      alert(`Transfer failed${res?.message ? `: ${res.message}` : ''}`);
      return;
    }

    // NEW: set status to pending on the backend (best-effort)
    let setPendingOk = false;
    try {
      const pr: any = await setCaseToPendingPost(caseId).catch(() => null);
      setPendingOk = !!pr && (pr.success === true || pr.ok === true || pr.message === 'Success');
    } catch {
      setPendingOk = false;
    }

    // update in-memory list (owner + pending status)
    setCaseHistory(prev => prev.map(c => {
      const cid = extractId(c.caseId ?? c._id ?? c.case_id ?? c.id);
      if (cid !== caseId) return c;
      return {
        ...c,
        assigned_engineer_sid: canonicalSid,
        assigned_engineer: displayName,
        transferredPending: false,
        status: 'pending',
        case_status: 'pending',
        _displayStatus: 'pending',
      };
    }));

    // persist local backup
    try {
      localStorage.setItem(`transferred_${caseId}`, JSON.stringify({
        sid: canonicalSid,
        object_sid: canonicalSid,
        object_id: canonicalSid,
        assigned_engineer_sid: canonicalSid,
        assigned_engineer: displayName,
        name: displayName,
        ts: Date.now(),
        status: 'pending'
      }));
    } catch {}

    recordLocalCaseOwnership(canonicalSid, caseId);
    window.dispatchEvent(new CustomEvent('myCaseUpdated', { detail: { sid: canonicalSid, caseId } }));
    try { window.dispatchEvent(new Event('casesUpdated')); localStorage.setItem('casesUpdatedAt', String(Date.now())); } catch {}

    // clear selection for this row
    setTransferSelections(prev => {
      const next = { ...prev };
      delete next[caseId];
      return next;
    });

    alert(setPendingOk ? 'Case transferred successfully and set to Pending' : 'Case transferred successfully');

    // OPTIONAL: refresh list in background
    fetchCaseList().catch(() => {});

    // NEW: redirect to My Cases of the new engineer with pending status filter
    router.push(`/my_case?status=pending&sid=${encodeURIComponent(canonicalSid)}`);
  };
  
  const fetchCaseList = async () => {
    try {
      const statusesToGet = ['open', 'pending'];
      const allFetched: any[] = [];

      for (const st of statusesToGet) {
        const payload: any = { customerPage: 1, queryPerPage: 200, status: st, searchString: '' };
        const apiResult: any = await getCaseList(payload).catch(() => null);
        let list: any[] = [];
        if (apiResult) {
          if (Array.isArray(apiResult)) list = apiResult;
          else if (Array.isArray(apiResult.case_list)) list = apiResult.case_list;
          else if (apiResult.data && Array.isArray(apiResult.data.case_list)) list = apiResult.data.case_list;
          else if (Array.isArray(apiResult.cases)) list = apiResult.cases;
          else if (Array.isArray(apiResult.caseList)) list = apiResult.caseList;
        }
        if (Array.isArray(list) && list.length) {
          // preserve status from this fetch if missing
            list.forEach(it => {
              if (!it.status && !it.case_status) {
                it.status = st;
              }
            });
          allFetched.push(...list);
        }
      }

      // dedupe by _id / case_id
      const seenIds = new Set<string>();
      const deduped = allFetched.filter(it => {
        const cid = extractId(it._id ?? it.case_id ?? it.caseId ?? it.id);
        if (!cid) return false;
        if (seenIds.has(cid)) return false;
        seenIds.add(cid);
        return true;
      });

      // filter by selected customer
      const filteredList = deduped.filter((item: any) =>
        String(item.customer_id ?? item.child_id ?? item.customerId ?? item.customer) === String(selectedCustomer)
      );

      const mapped = filteredList.map((item: any, idx: number) => {
        const idVal = extractId(item._id ?? item.case_id ?? item.caseId) || `local-${idx}`;
        let assignedSidRaw = item.case_owner ?? item.assigned_engineer ?? item.assigned_engineer_sid ?? '';
        let assignedNameRaw = item.case_owner_name ?? item.assigned_engineer_name ?? item.assigned_engineer ?? '';

        const isPlaceholder = (v: any) => {
          if (v === null || v === undefined) return true;
          const s = String(v).trim();
          if (!s) return true;
          return /^(n\/a|na|no personinfo|no_personinfo|no\.personinfo|no person info|no-data|not set|unknown|none|-|null)$/i.test(s);
        };
        const normalizedSid = isPlaceholder(assignedSidRaw) ? '' : String(assignedSidRaw);
        const normalizedName = isPlaceholder(assignedNameRaw) ? '' : String(assignedNameRaw);

        let mappedItem: any = {
          _id: idVal,
          caseId: idVal,
          customer_name: item.customer_name || item.companyName || item.company || '',
          subject: item.subject ?? item.issue ?? '',
          typeCase: (item.case_type || item.typeCase || item.type || '').toString().toUpperCase(),
          case_type: item.case_type ?? item.typeCase ?? '',
          opened_date: item.open_day ?? item.openDate ?? item.opened_date ?? item.created_at ?? '',
          openDate: item.open_day ?? item.openDate ?? item.opened_date ?? item.created_at ?? '',
            days: typeof item.days_open === 'number' ? item.days_open : (typeof item.days === 'number' ? item.days : 0),
          status: item.status ?? item.case_status ?? item.state ?? item.stage ?? item.workflow_status ?? '',
          assigned_engineer_sid: normalizedSid,
          assigned_engineer: normalizedName,
          _raw: item,
        };

        try {
          const hasServerOwner = !!(mappedItem.assigned_engineer_sid && String(mappedItem.assigned_engineer_sid).trim()) ||
                                 !!(mappedItem.assigned_engineer && String(mappedItem.assigned_engineer).trim());
          if (!hasServerOwner) {
            let bkRaw: any = null;
            const tryKeys = [
              `transferred_${idVal}`,
              `transferred_${item._id ?? item.case_id ?? idVal}`,
              `last_transfer_payload_${idVal}`,
              `last_transfer_attempt_${idVal}`,
              `last_transfer_payload`,
              `last_transfer_attempt`,
            ];
            for (const k of tryKeys) {
              try {
                const raw = localStorage.getItem(k);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                bkRaw = parsed?.payload ?? parsed?.payload?.payload ?? parsed ?? parsed;
                if (bkRaw) break;
              } catch {}
            }
            if (bkRaw) {
              const backupSid = String(
                bkRaw.object_sid ??
                bkRaw.sid ??
                bkRaw.new_engineer_sid ??
                bkRaw.new_engineer_object_sid ??
                bkRaw.payload?.object_sid ??
                bkRaw.payload?.sid ??
                bkRaw.payload?.new_engineer_sid ??
                bkRaw.object_id ??
                bkRaw.new_engineer_object_id ??
                ''
              ).trim();
              const backupName = String(bkRaw.name ?? bkRaw.new_engineer_name ?? bkRaw.payload?.name ?? bkRaw._name ?? '').trim();
              if (backupSid) {
                mappedItem.assigned_engineer_sid = backupSid;
                mappedItem.assigned_engineer = backupName || mappedItem.assigned_engineer || backupSid;
                mappedItem.transferredPending = true;
              }
            }
          }

          const sidVal = String(mappedItem.assigned_engineer_sid || '').trim();
          const nameVal = String(mappedItem.assigned_engineer || '').trim();
          if (sidVal && !nameVal) {
            const resolved = resolveEngineerSidByNameOrId(sidVal);
            if (resolved && resolved.name) {
              mappedItem.assigned_engineer = resolved.name;
            } else {
              const eng = engineers.find(e =>
                String(e.object_sid || e.primary_id || e.object_id || e.sid || e.id || '').trim() === sidVal
              );
              if (eng) mappedItem.assigned_engineer = eng.name || sidVal;
            }
          }
        } catch (e) {
          console.warn('[case_management] merge local backup failed for', idVal, e);
        }

        return mappedItem;
      });

      setCaseHistory(mapped);

      try {
        const pendingSelections: { [caseId: string]: string } = {};
        mapped.forEach((it: any) => {
          const cid = String(it.caseId ?? it._id ?? '').trim();
          if (!cid) return;
          if (it.transferredPending && it.assigned_engineer_sid) {
            pendingSelections[cid] = String(it.assigned_engineer_sid).trim();
          }
        });
        if (Object.keys(pendingSelections).length > 0) {
          setTransferSelections(prev => ({ ...pendingSelections, ...prev }));
        }
      } catch {}

    } catch (err) {
      console.error('fetchCaseList error:', err);
      setCaseHistory([]);
    }
  };

 
  useEffect(() => {
    if (!selectedCustomer) {
      setCaseHistory([]);
      return;
    }
    fetchCaseList();
  }, [selectedCustomer, customers]);

  useEffect(() => {
    fetchCustomerList();
  }, []);

  useEffect(() => {
    console.log('Selected Customer:', selectedCustomer);
    console.log('Customers:', customers);
    console.log('Contact Points:', contactPoints);
  }, [selectedCustomer, customers, contactPoints]);

  useEffect(() => {
    console.log('Customers:', customers);
    console.log('Contact Points:', contactPoints);
  }, [customers, contactPoints]);
  
interface Child {
  id: string;
  name: string;
}

interface Parent {
  id: string;
  name: string;
  children?: Child[]; 
}

const fetchCustomerList = async () => {
  try {
    // increase page size to cover more parents
    const raw: any = await fetchParentCustomerList({ currentPage: 1, queryPerPage: 200, searchString: '' }).catch(() => null);
    const list = Array.isArray(raw)
      ? raw
      : (raw && Array.isArray(raw.parent_customer_list) ? raw.parent_customer_list : []);
    if (!Array.isArray(list) || list.length === 0) {
      setCustomers([]);
      return;
    }

    // map parent + children, keep parent company on each child
    const allCustomers = list.flatMap((parent: any) => {
      const parentId = parent.parent_id ?? parent.id ?? `parent-${Math.random().toString(36).slice(2,8)}`;
      const parentName = parent.customer_name ?? parent.company ?? 'Unnamed Parent';
      const parentObj = {
        id: String(parentId),
        name: parentName,
        company: parentName,
        type: 'parent' as const,
        detail: parent.detail ?? '',
        tax_id: parent.tax_id ?? '',
        addr: parent.addr ?? '',
        postcode: parent.postcode ?? '',
      };
      const children = (Array.isArray(parent.child_customer_list) ? parent.child_customer_list : []).map((child: any) => ({
        id: String(child.customer_id ?? child.id ?? `child-${Math.random().toString(36).slice(2,8)}`),
        name: String(child.customer_name ?? child.company ?? 'Unnamed Child'),
        company: parentName, // keep parent reference (FIXED comma)
        type: 'child' as const,
        detail: child.detail ?? '',
        tax_id: child.tax_id ?? '',
        addr: child.addr ?? child.address ?? '',
        postcode: child.postcode ?? '',
      }));
      return [parentObj, ...children];
    });

    // dedupe by id to avoid duplicated children
    const seen = new Set<string>();
    const unique = allCustomers.filter(c => {
      const key = String(c.id);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    setCustomers(unique as any);
  } catch (error) {
    console.error('Error fetching customer list:', error);
    alert('Failed to fetch customer list. Please try again.');
  }
};



  
const fetchContactPoints = async (customerId: string) => {
  try {
    const data = await getContactList(String(customerId)).catch(() => []);
    const list = Array.isArray(data) ? data : [];
    setContactPoints(list);

    // auto-select default contact point when available
    if (list.length === 0) {
      setSelectedContactPoint(null);
      return;
    }

    // Prefer item with explicit top-level default flag (common keys: default, is_default, isDefault)
    const byTopLevelDefault = list.find((it: any) =>
      it?.default === true || it?.is_default === true || it?.isDefault === true || String(it?.default) === '1'
    );
    if (byTopLevelDefault) {
      setSelectedContactPoint(byTopLevelDefault);
      return;
    }

    // Then prefer an employee whose contacts array contains an isDefault contact entry
    const byContactsDefault = list.find((it: any) =>
      Array.isArray(it.contacts) && it.contacts.some((c: any) => c?.isDefault === true || c?.is_default === true || String(c?.isDefault) === '1')
    );
    if (byContactsDefault) {
      setSelectedContactPoint(byContactsDefault);
      return;
    }

    // Fallback: pick first contact in the list
    setSelectedContactPoint(list[0] || null);
  } catch (error) {
    console.error('fetchContactPoints error:', error);
    setContactPoints([]);
    setSelectedContactPoint(null);
  }
};

// helper to resolve selected engineer id -> { sid, name, object_id }
const resolveSelectedEngineer = (val: string) => {
  if (!val) return null;
  const v = String(val).trim();
  const eng = engineers.find(e =>
    [e.primary_id, e.object_sid, e.sid, e.object_id, e.id]
      .map(x => String(x || '').trim())
      .includes(v)
  );
  if (!eng) return null;
  const sid = String(
    eng.object_sid ||
    eng.primary_id ||
    eng.sid ||
    eng.object_id ||
    eng.id ||
    ''
  ).trim();
  const object_id = String(eng.object_id || eng.id || '').trim();
  const name = String(eng.name || '').trim();
  return { sid, name, object_id };
};

// ADD: canonical SID extractor for any engineer id-like token
const canonicalEngineerSid = (val: string): string => {
  const v = String(val || '').trim();
  const eng = engineers.find(e =>
    [e.object_sid, e.primary_id, e.sid, e.object_id, e.id].map(x => String(x || '').trim()).includes(v)
  );
  return String(
    eng?.object_sid ||
    eng?.primary_id ||
    eng?.sid ||
    eng?.object_id ||
    eng?.id ||
    v
  ).trim();
};

const handleSubmit = () => {
  const caseData = {
    customer_id: selectedCustomer, 
    contact_id: selectedContactPoint?.contact_id, 
    case_type: selectedCaseType,
    serial_number: serialNumber,
    device_model: hardwareModel,
    issue: issueDetails,
    remark: additionalRemarks,
    assigned_engineers: assignedEngineer ? [assignedEngineer] : [],
  };

  if (!caseData.customer_id || !caseData.contact_id || !caseData.case_type) {
    alert("Please fill in all required fields");
    return;
  }

  
  createCase();
};

const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
  const selectedEngineer = e.target.value;
  setImpAssignedEngineer(selectedEngineer); 
  setValidationErrors({ ...validationErrors, impAssignedEngineer: false });
};


const getEngineerName = (identifier: string) => {
  if (!identifier) return '';
  const idStr = String(identifier).trim();
  const eng = engineers.find(e =>
    String(e.primary_id || '').trim() === idStr ||
    String(e.object_sid || '').trim() === idStr ||
    String(e.object_id || '').trim() === idStr ||
    String(e.sid || '').trim() === idStr ||
    String(e.id || '').trim() === idStr
  );
  return eng ? (eng.name || idStr) : idStr;
};
// ADD:
const getEngineerDisplayName = (eng: any): string =>
  eng ? String(eng.name || eng.fullname || eng.displayName || eng.label || '').trim() : '';

// Build case payload (returns object or null if validation fails)
const buildCasePayload = (): any | null => {
  if (!selectedCustomer || !selectedContactPoint?.contact_id || !selectedCaseType) {
    alert('Please fill in all required fields');
    return null;
  }
  const engineerId = assignedEngineer || rrAssignedEngineer || rcaAssignedEngineer || impAssignedEngineer;
  const engineerResolved = resolveSelectedEngineer(engineerId);
  if (!engineerResolved || !engineerResolved.sid) {
    alert('Selected engineer SID not found');
    return null;
  }

  const base = {
    customer_id: selectedCustomer,
    contact_id: selectedContactPoint.contact_id,
    assigned_engineer_sid: engineerResolved.sid,
    assigned_engineer: engineerResolved.name,
    object_sid: engineerResolved.sid,
    status: 'open',            // NEW
    case_status: 'open',       // NEW
    ...(engineerResolved.object_id ? { object_id: engineerResolved.object_id } : {}),
  };

  let payload: any = null;
  switch (selectedCaseType) {
    case 'Hardware Claim (HWC)':
      if (!subject || !hardwareModel || !serialNumber || !symptom) {
        alert('Please fill in all required fields');
        return null;
      }
      payload = { ...base, case_type: 'HWC', subject, device_model: hardwareModel, serial_number: serialNumber, symptom, remark };
      break;
    case 'Request & Response (RR)':
      if (!rrSubject || !rrHardwareModel || !rrSerialNumber || !rrRequest) {
        alert('Please fill in all required fields');
        return null;
      }
      payload = { ...base, case_type: 'RR', subject: rrSubject, device_model: rrHardwareModel, serial_number: rrSerialNumber, request: rrRequest, remark: rrRemark };
      break;
    case 'Root Cause Analysis (RCA)':
      if (!rcaSubject || !rcaHardwareModel || !rcaSerialNumber || !rcaSymptom) {
        alert('Please fill in all required fields');
        return null;
      }
      payload = { ...base, case_type: 'RCA', subject: rcaSubject, device_model: rcaHardwareModel, serial_number: rcaSerialNumber, symptom: rcaSymptom, remark: rcaRemark };
      break;
    case 'Implement':
      if (!impSubject || !impHardwareModel || !impSerialNumber || !impSymptom) {
        alert('Please fill in all required fields');
        return null;
      }
      payload = { ...base, case_type: 'IMPLEMENT', subject: impSubject, device_model: impHardwareModel, serial_number: impSerialNumber, symptom: impSymptom, remark: impRemark };
      break;
    default:
      alert('Invalid case type');
      return null;
  }
  return payload;
};

// ADD: extract created case id from createCase API response
const extractCreatedCaseId = (res: any): string | null => {
  if (!res) return null;
  const root = res.data ?? res.result ?? res.case ?? res;
  const cand =
    root.case_id ?? root.caseId ?? root._id ?? root.id ??
    root?.caseDetails?._id ?? root?.caseDetails?.case_id ?? null;
  return cand ? extractId(cand) : null;
};

// Unified submit function
const submitCase = async () => {
  const payload = buildCasePayload();
  if (!payload) return;
  payload.status = 'open';
  payload.case_status = 'open';
  // ensure canonical SID fields
  const s = canonicalEngineerSid(String(payload.assigned_engineer_sid || payload.object_sid || payload.object_id || ''));
  payload.assigned_engineer_sid = s;
  payload.object_sid = s;
  payload.object_id = s;
  console.log('create_case payload:', payload);
  try {
    const result = await apiCreateCase(payload).catch(() => null);
    const r: any = result;
    const ok = !!r && (r.message === 'Success' || r.success === true);
    if (ok) {
      const createdId = extractCreatedCaseId(r) || extractId(r.case_id || r.caseId || r._id || r.id) || '';
      if (createdId) {
        saveTransferBackup(createdId, s, String(payload.assigned_engineer || '').trim(), { source: 'createCase' });
        recordLocalCaseOwnership(s, createdId); // NEW
        window.dispatchEvent(new CustomEvent('myCaseUpdated', { detail: { sid: s, caseId: createdId } })); // NEW
        // optimistic add if matches selected customer
        if (String(selectedCustomer)) {
          setCaseHistory(prev => {
            const already = prev.some(c => String(c.caseId) === String(createdId));
            if (already) return prev;
            return [{
              caseId: createdId,
              _id: createdId,
              customer_name: customers.find(c => String(c.id) === String(selectedCustomer))?.name || '',
              subject: payload.subject || '',
              typeCase: String(payload.case_type || '').toUpperCase(),
              opened_date: new Date().toISOString(),
              days: 0,
              status: 'open',
              assigned_engineer_sid: s,
              assigned_engineer: String(payload.assigned_engineer || ''),
              _raw: r
            }, ...prev];
          });
        }
      }
      alert('Case created successfully!');
      setIsReviewOpen(false);
      resetForm();
      setSelectedCaseType('');
      setTimeout(() => fetchCaseList(), 500);
      try {
        window.dispatchEvent(new Event('casesUpdated'));
        localStorage.setItem('casesUpdatedAt', String(Date.now()));
      } catch {}
    } else {
      alert(`Failed to create case: ${r?.message || 'Unknown error'}`);
    }
  } catch (e) {
    alert('An error occurred while creating the case');
    console.error(e);
  }
};

const requestForApproval = async (caseId: string) => {
  try {
    const res = await apiRequestForApproval(caseId).catch(() => null);
    const r: any = res;
    const ok = !!r && (r.message === 'Success' || r.success === true);
    if (ok) alert('Approval requested successfully');
    else alert('Failed to request approval');
  } catch (error) {
    console.error('requestForApproval error:', error);
    alert('An error occurred while requesting approval');
  }
};

const setCaseToPending = async (caseId: string) => {
  try {
    const res = await setCaseToPendingPost(caseId).catch(() => null);
    const r: any = res;
    const ok = !!r && (r.message === 'Success' || r.success === true);
    if (ok) alert('Case set to pending successfully');
    else alert('Failed to set case to pending');
  } catch (error) {
    console.error('setCaseToPending error:', error);
    alert('An error occurred while setting case to pending');
  }
};

const closeCase = async (caseId: string) => {
  try {
    const res = await closeCasePost(caseId).catch(() => null);
    const r: any = res;
    const ok = !!r && (r.message === 'Success' || r.success === true);
    if (ok) alert('Case closed successfully');
    else alert('Failed to close case');
  } catch (error) {
    console.error('closeCase error:', error);
    alert('An error occurred while closing the case');
  }
};

const reopenCase = async (caseId: string) => {
  try {
    const res = await apiReopenCase(caseId).catch(() => null);
    const r: any = res;
    const ok = !!r && (r.success === true || r.message === 'Success' || r.ok === true);
    if (ok) alert('Case reopened successfully');
    else alert('Failed to reopen case');
  } catch (error) {
    console.error('reopenCase error:', error);
    alert('An error occurred while reopening the case');
  }
};

// REMOVE the local apiCreateCase() implementation below.
// It starts at: "const apiCreateCase = async (payload: any): Promise<any> => {"
// and ends before "const apiUploadFileToCase = async (file: File, caseId: string, description: string = '')"
// Replace that whole block with nothing, since we now import apiCreateCase from utils.

const apiUploadFileToCase = async (file: File, caseId: string, description: string = ''): Promise<any> => {
  try {
    const mod = await import('../utils/api').catch(() => null) as any;
    if (mod && typeof mod.uploadFileToCase === 'function') {
      return await mod.uploadFileToCase(file, caseId, description);
    }
  } catch (e) {
    // ignore and use direct fallback
  }

  try {
    const form = new FormData();
    form.append('file', file);
    form.append('case_id', caseId);
    form.append('description', description || '');

    const resp = await fetch(`https://fastapi.simplifyth.com:8083/upload_file_to_case`, {
      method: 'POST',
      body: form,
    });
    const text = await resp.text().catch(() => '');
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  } catch (err) {
    console.error('apiUploadFileToCase fallback error:', err);
    return null;
  }
};

const uploadFile = async (file: File, caseId: string, description: string) => {
  try {
    const res = await apiUploadFileToCase(file, caseId, description).catch(() => null);
    const r: any = res;
    const ok = !!r && (r.message === 'Success' || r.success === true);
    if (ok) alert('File uploaded successfully');
    else alert('Failed to upload file');
  } catch (error) {
    console.error('uploadFile error:', error);
    alert('An error occurred while uploading the file');
  }
};

const getCaseInfo = async (caseId: string) => {
  try {
    const data = await apiGetCaseInfo(caseId).catch(() => null);
    if (data) return data;
    alert('Failed to fetch case info');
  } catch (error) {
    console.error('getCaseInfo error:', error);
    alert('An error occurred while fetching case info');
  }
};


useEffect(() => {
  (async () => {
    try {
      const team = await getSupportTeam().catch(() => []);
      setEngineers(Array.isArray(team) ? team : []);
    } catch {
      // fallback to old endpoint if unified fails
      try {
        const legacy = await apiFetchSupportTeam().catch(() => []);
        setEngineers(Array.isArray(legacy) ? legacy : []);
      } catch {
        setEngineers([]);
      }
    }
  })();
 }, []);



  const handleCreateCustomerCase = async () => {
    try {
      const payload = {
        customer_id: selectedCustomer, 
        contact_id: selectedContactPoint?.contact_id ?? selectedContactPoint,
        case_type: selectedCaseType,
        serial_number: serialNumber,
        device_model: hardwareModel,
        issue: issueDetails,
        remark: additionalRemarks,
        assigned_engineers: selectedEngineerId,
      };
      const res = await apiCreateCase(payload).catch(() => null);
      const r: any = res;
      const ok = !!r && (r.message === 'Success' || r.success === true);
      if (ok) alert('Case created successfully');
      else console.error('Failed to create case', r);
    } catch (error) {
      console.error('Error creating case:', error);
    }
  };


  const fetchImages = async (caseId: string) => {
    try {
      // apiGetImages can return string | string[] | object | null depending on backend.
      // Treat response as `any` here and guard at runtime before accessing properties.
      const data: any = await apiGetImages(caseId).catch(() => null);
      if (!data) {
        console.error('Failed to fetch images');
        return;
      }

      // If it's an array (array of base64 strings or image objects), log it directly
      if (Array.isArray(data)) {
        console.log(data);
        return;
      }

      // If it's an object-like response, prefer common properties
      if (typeof data === 'object' && data !== null) {
        const imgs = data.content ?? data.images ?? data.items ?? data.data ?? data;
        console.log(imgs);
        return;
      }

      // Fallback: primitive/string response
      console.log(data);
     } catch (error) {
       console.error('Error fetching images:', error);
     }
  };

  
  
  const handleCustomerChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const customerId = e.target.value;
    setSelectedCustomer(customerId);

    if (customerId) {
        await fetchContactPoints(customerId);
    } else {
        setContactPoints([]);
        setSelectedContactPoint(null);
    }
};
  

  

  
  
const handleContactPointChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
  const contactId = e.target.value;
  const selected = contactPoints.find(
    (point) => point.contact_id === contactId
  ) || null;
  setSelectedContactPoint(selected);
  console.log("Selected Contact Point Set To:", selected);
};


  
const resetForm = () => {
  setSubject('');
  setHardwareModel('');
  setSerialNumber('');
  setSymptom('');
  setRemark('');
  setAssignedEngineer('');

  setRrSubject('');
  setRrHardwareModel('');
  setRrSerialNumber('');
  setRrRequest('');
  setRrRemark('');
  setRrAssignedEngineer('');
 

  setRcaSubject('');
  setRcaHardwareModel('');
  setRcaSerialNumber('');
  setRcaSymptom('');
  setRcaRemark('');
  setRcaAssignedEngineer('');


  setImpSubject('');
  setImpHardwareModel('');
  setImpSerialNumber('');
  setImpSymptom('');
  setImpRemark('');
  setImpAssignedEngineer('');
 
};

  const handleCaseTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    resetForm(); 
    setSelectedCaseType(e.target.value);
  };

 
const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
  if (e.target.files) {
    const filesArray = Array.from(e.target.files);
    setPendingImages(filesArray);
    setPendingDescriptions(filesArray.map(() => ""));
    setIsPreviewPopupOpen(true);
  }
  
};

const createCase = async () => {
  // reuse same resolution logic for review popup confirm
  const engineerResolved = resolveSelectedEngineer(
    assignedEngineer || rrAssignedEngineer || rcaAssignedEngineer || impAssignedEngineer
  );
  if (!engineerResolved || !engineerResolved.sid) {
    alert('Selected engineer SID not found');
    return;
  }

  const base = {
    customer_id: selectedCustomer,
    contact_id: selectedContactPoint?.contact_id,
    assigned_engineer_sid: engineerResolved.sid,
    assigned_engineer: engineerResolved.name,
    object_sid: engineerResolved.sid,
    status: 'open',            // NEW
    case_status: 'open',       // NEW
    ...(engineerResolved.object_id ? { object_id: engineerResolved.object_id } : {}),
  };

  let caseData: any = {};
  if (selectedCaseType === 'Hardware Claim (HWC)') {
    caseData = {
      ...base,
      case_type: 'HWC',
      subject,
      device_model: hardwareModel,
      serial_number: serialNumber,
      symptom,
      remark,
    };
  } else if (selectedCaseType === 'Request & Response (RR)') {
    caseData = {
      ...base,
      case_type: 'RR',
      subject: rrSubject,
      device_model: rrHardwareModel,
      serial_number: rrSerialNumber,
      request: rrRequest,
      remark: rrRemark,
    };
  } else if (selectedCaseType === 'Root Cause Analysis (RCA)') {
    caseData = {
      ...base,
      case_type: 'RCA',
      subject: rcaSubject,
      device_model: rcaHardwareModel,
      serial_number: rcaSerialNumber,
      symptom: rcaSymptom,
      remark: rcaRemark,
    };
  } else if (selectedCaseType === 'Implement') {
    caseData = {
      ...base,
      case_type: 'IMPLEMENT',
      subject: impSubject,
      device_model: impHardwareModel,
      serial_number: impSerialNumber,
      symptom: impSymptom,
      remark: impRemark,
    };
  } else {
    alert('Invalid case type');
    return;
  }

  console.log('create_case (review confirm) payload:', caseData);
  // ...existing API call logic...
};


const closeReviewPopup = () => {
    setIsReviewOpen(false);
  };


const selectedCustomerData = customers.find(customer => customer.id.toString() === selectedCustomer);

console.log("Selected Customer Data:", selectedCustomerData);

// ADD: restore handleOpenReview used by various Submit buttons
const handleOpenReview = () => {
  const errors: any = {};
  let review: any = {};

  if (selectedCaseType === 'Hardware Claim (HWC)') {
    if (!subject) errors.subject = true;
    if (!hardwareModel) errors.hardwareModel = true;
    if (!serialNumber) errors.serialNumber = true;
    if (!symptom) errors.symptom = true;
    if (!assignedEngineer) errors.assignedEngineer = true;
    review = { subject, hardwareModel, serialNumber, symptom, remark, assignedEngineer };
  } else if (selectedCaseType === 'Request & Response (RR)') {
    if (!rrSubject) errors.rrSubject = true;
    if (!rrHardwareModel) errors.rrHardwareModel = true;
    if (!rrSerialNumber) errors.rrSerialNumber = true;
    if (!rrRequest) errors.rrRequest = true;
    if (!rrAssignedEngineer) errors.rrAssignedEngineer = true;
    review = { subject: rrSubject, hardwareModel: rrHardwareModel, serialNumber: rrSerialNumber, request: rrRequest, remark: rrRemark, assignedEngineer: rrAssignedEngineer };
  } else if (selectedCaseType === 'Root Cause Analysis (RCA)') {
    if (!rcaSubject) errors.rcaSubject = true;
    if (!rcaHardwareModel) errors.rcaHardwareModel = true;
    if (!rcaSerialNumber) errors.rcaSerialNumber = true;
    if (!rcaSymptom) errors.rcaSymptom = true;
    if (!rcaAssignedEngineer) errors.rcaAssignedEngineer = true;
    review = { subject: rcaSubject, hardwareModel: rcaHardwareModel, serialNumber: rcaSerialNumber, symptom: rcaSymptom, remark: rcaRemark, assignedEngineer: rcaAssignedEngineer };
  } else if (selectedCaseType === 'Implement') {
    if (!impSubject) errors.impSubject = true;
    if (!impHardwareModel) errors.impHardwareModel = true;
    if (!impSerialNumber) errors.impSerialNumber = true;
    if (!impSymptom) errors.impSymptom = true;
    if (!impAssignedEngineer) errors.impAssignedEngineer = true;
    review = { subject: impSubject, hardwareModel: impHardwareModel, serialNumber: impSerialNumber, symptom: impSymptom, remark: impRemark, assignedEngineer: impAssignedEngineer };
  } else {
    // no case type selected
    errors.selectedCaseType = true;
  }

  if (Object.keys(errors).length > 0) {
    setValidationErrors(errors);
    return;
  }

  setReviewData(review);
  setIsReviewOpen(true);
};

  // ADD: status display helper (fix TS error)
  const getStatusDisplay = (item: any): string => {
    const s = String(
      item?._displayStatus ??
      item?.status ??
      item?.case_status ??
      item?.state ??
      item?.stage ??
      item?.workflow_status ??
      ''
    ).trim().toLowerCase();
    if (!s || s === '-' || s === 'null') return '-';
    if (s === 'close') return 'closed';
    return s;
  };

  return (
    <div className={styles.container}>
      <div className={styles.navbar}>
        <Navbar />
      </div>
      <div className={styles.content}>
        <h1 className={styles.h1}>Case Management</h1>
        {/* Customer & Contact Point Select */}
        <div className={styles.formRow}>
          <div className={styles.inputGroup}>
            <label htmlFor="customer">Customer:</label>
            <select
              id="customer"
              value={selectedCustomer}
              onChange={handleCustomerChange}
              className={`${styles.select} ${validationErrors.selectedCustomer ? styles.errorInput : ''}`}
            >
              <option value="">Select Customer</option>
              {customers
                .filter((customer) => customer.type === 'child')
                .map((customer) => (
                  <option key={String(customer.id)} value={String(customer.id)}>
                    {customer.name}{customer.company ? ` — ${customer.company}` : ''}
                  </option>
                ))}
            </select>
          </div>
          <div className={styles.inputGroup}>
            <label htmlFor="contactPoint">Contact Point:</label>
            <select
              id="contactPoint"
              value={selectedContactPoint?.contact_id || ''}
              onChange={handleContactPointChange}
              className={styles.select}
            >
              <option value="">Select Contact Point</option>
              {contactPoints.map((point) => (
                <option key={point.contact_id || 'unknown-id'} value={point.contact_id || ''}>
                  {point.name || 'Unnamed'} - {point.position || 'No Position'}
                </option>
              ))}
            </select>
                   </div>
        </div>
        {/* Customer & Contact Point Details */}
        {selectedCustomer && selectedContactPoint && (
          <div className={styles.detailsContainer}>
            <div className={styles.customerData}>
              <h3>Customer / Subcompany Details</h3>
              <p><strong>Company Name</strong> {selectedCustomerData?.name || "N/A"}</p>
              <p><strong>Details</strong> {selectedCustomerData?.detail || "N/A"}</p>
              <p><strong>Tax Number</strong> {selectedCustomerData?.tax_id || "N/A"}</p>
              <p><strong>Address</strong> {selectedCustomerData?.addr || "N/A"}</p>
              <p><strong>Postal Code</strong> {selectedCustomerData?.postcode || "N/A"}</p>
            </div>
            <div className={styles.contactData}>
              <h3>Contact Point Details</h3>
              <p>
                <strong>Name</strong> {selectedContactPoint.name || "N/A"}
              </p>
              <p>
                <strong>Position</strong> { selectedContactPoint.position || "N/A"}
              </p>
              {selectedContactPoint.email && (
                <p>
                  <strong>Email</strong> {selectedContactPoint.email}
                </p>
              )}
              {selectedContactPoint.tel && (
                <p>
                  <strong>Telephone</strong> {selectedContactPoint.tel}
                </p>
              )}

            </div>
          </div>
        )}

        {/* Case Type Select */}
        {selectedCustomer && selectedContactPoint && (
          <div className={styles.formRow}>
            <div className={styles.inputGroup}>
              <label htmlFor="caseType" className={styles.caseTypeLabel}>Case Type :</label>
              <select
                id="caseType"

                className={styles.caseTypeSelect}
                value={selectedCaseType}
                onChange={handleCaseTypeChange}
              >
                <option value="">Select Case Type</option>
                <option value="Hardware Claim (HWC)">Hardware Claim (HWC)</option>
                <option value="Request & Response (RR)">Request & Response (RR)</option>
                <option value="Root Cause Analysis (RCA)">Root Cause Analysis (RCA)</option>
                <option value="Implement">Implement</option>
              </select>
            </div>
          </div>
        )}
        {/* Hardware Claim (HWC) */}
        {selectedCaseType === 'Hardware Claim (HWC)' && (
          <fieldset className={styles.hwcClaimFormContainer}>
            <legend>Hardware Claim (HWC)</legend>
            <div className={styles.hwcFormRow}>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="subject">Subject:</label>
                <input
                  id="subject"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className={styles.hwcInput}
                  placeholder="Enter subject"
                />
              </div>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="hardwareModel">Hardware Model:</label>
                <input
                  id="hardwareModel"
                  type="text"
                  value={hardwareModel}
                  onChange={(e) => setHardwareModel(e.target.value)}
                  className={styles.hwcInput}
                  placeholder="Enter hardware model"
                />
              </div>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="serialNumber">Serial Number:</label>
                <input
                  id="serialNumber"
                  type="text"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  className={styles.hwcInput}
                  placeholder="Enter serial number"
                />
              </div>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="symptom">Symptom:</label>
                <textarea
                  id="symptom"
                  value={symptom}
                  onChange={(e) => setSymptom(e.target.value)}
                  className={styles.hwcTextarea}
                  placeholder="Describe the symptom"
                />
              </div>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="remark">Remark:</label>
                <textarea
                  id="remark"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  className={styles.hwcTextarea}
                  placeholder="Enter any remarks"
                />
              </div>
              <div className={styles.hwcInputGroup}>
                <label htmlFor="assignEngineer">Assign Engineer:</label>
                <select
                  id="assignEngineer"
                  className={styles.hwcSelect}
                  value={assignedEngineer}
                  onChange={(e) => setAssignedEngineer(e.target.value)}
                  onMouseDown={e => e.stopPropagation()}
                >
                  <option value="">Select Engineer</option>
                  {engineers.map(engineer => {
                    const val = String(engineer.primary_id ?? engineer.object_sid ?? engineer.sid ?? engineer.object_id ?? engineer.id ?? '').trim();
                    if (!val) return null;
                    const name = getEngineerDisplayName(engineer) || val;
                    return (
                      <option key={val} value={val}>{name}</option>
                    );
                  })}
                </select>
              </div>
            </div>
            <div className={styles.hwcOpenButtonContainer}>
              <button className={styles.hwcOpenButton} onClick={handleOpenReview}>Submit Case</button>
            </div>
          </fieldset>
        )}
        {/* Request & Response (RR) */}
        {selectedCaseType === 'Request & Response (RR)' && (
          <fieldset className={styles.rrClaimFormContainer}>
            <legend>Request & Response (RR)</legend>
            <div className={styles.rrFormRow}>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrSubject">Subject:</label>
                <input
                  id="rrSubject"
                                   type="text"
                  value={rrSubject}
                  onChange={e => {
                    setRrSubject(e.target.value);
                    setValidationErrors({ ...validationErrors, rrSubject: false });
                  }}
                  className={`${styles.rrInput} ${validationErrors.rrSubject ? styles.errorInput : ''}`}
                  placeholder="Enter subject"
                />
              </div>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrHardwareModel">Hardware Model:</label>
                <input
                  id="rrHardwareModel"
                  type="text"
                  value={rrHardwareModel}
                  onChange={e => {
                    setRrHardwareModel(e.target.value);
                    setValidationErrors({ ...validationErrors, rrHardwareModel: false });
                  }}
                  className={`${styles.rrInput} ${validationErrors.rrHardwareModel ? styles.errorInput : ''}`}
                  placeholder="Enter hardware model"
                />
              </div>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrSerialNumber">Serial Number:</label>
                <input
                  id="rrSerialNumber"
                  type="text"
                  value={rrSerialNumber}
                  onChange={e => {
                    setRrSerialNumber(e.target.value);
                    setValidationErrors({ ...validationErrors, rrSerialNumber: false });
                  }}
                  className={`${styles.rrInput} ${validationErrors.rrSerialNumber ? styles.errorInput : ''}`}
                  placeholder="Enter serial number"
                />
              </div>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrRequest">Request:</label>
                <textarea
                  id="rrRequest"
                  value={rrRequest}
                  onChange={e => {
                    setRrRequest(e.target.value);
                    setValidationErrors({ ...validationErrors, rrRequest: false });
                  }}
                  className={`${styles.rrTextarea} ${validationErrors.rrRequest ? styles.errorInput : ''}`}
                  placeholder="Describe the request"
                />
              </div>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrRemark">Remark:</label>
                <textarea
                  id="rrRemark"
                  value={rrRemark}
                  onChange={e => setRrRemark(e.target.value)}
                  className={styles.rrTextarea}
                  placeholder="Enter any remarks"
                />
              </div>
              <div className={styles.rrInputGroup}>
                <label htmlFor="rrAssignEngineer">Assign Engineer:</label>
                                                             <select
                  id="rrAssignEngineer"
                  className={`${styles.rrSelect} ${validationErrors.rrAssignedEngineer ? styles.errorInput : ''}`}
                 
                  value={rrAssignedEngineer}
                  onChange={e => {
                    setRrAssignedEngineer(e.target.value);
                    setValidationErrors({ ...validationErrors, rrAssignedEngineer: false });
                  }}
                  onMouseDown={e => e.stopPropagation()}
                >
                  <option value="">Select Engineer</option>
                  {engineers.map(engineer => {
                    const val = String(engineer.primary_id ?? engineer.object_sid ?? engineer.sid ?? engineer.object_id ?? engineer.id ?? '').trim();
                    if (!val) return null;
                    const name = getEngineerDisplayName(engineer) || val;
                    return (
                      <option key={val} value={val}>
                        {name}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
            <div className={styles.rrOpenButtonContainer}>
                           <button className={styles.rrOpenButton} onClick={handleOpenReview}>Submit Case</button>
            </div>
          </fieldset>
        )}
        {/* Root Cause Analysis (RCA) */}
                             {selectedCaseType === 'Root Cause Analysis (RCA)' && (
          <fieldset className={styles.rcaClaimFormContainer}>
            <legend>Root Cause Analysis (RCA)</legend>
            <div className={styles.rcaFormRow}>
              <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaSubject">Subject:</label>
                <input
                  id="rcaSubject"
                  type="text"
                  value={rcaSubject}
                  onChange={e => {
                    setRcaSubject(e.target.value);
                    setValidationErrors({ ...validationErrors, rcaSubject: false });
                  }}
                  className={`${styles.rcaInput} ${validationErrors.rcaSubject ? styles.errorInput : ''}`}
                  placeholder="Enter subject"
                />
              </div>
                           <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaHardwareModel">Hardware Model:</label>
                <input
                  id="rcaHardwareModel"
                  type="text"
                  value={rcaHardwareModel}
                  onChange={e => {
                    setRcaHardwareModel(e.target.value);
                    setValidationErrors({ ...validationErrors, rcaHardwareModel: false });
                  }}
                  className={`${styles.rcaInput} ${validationErrors.rcaHardwareModel ? styles.errorInput : ''}`}
                  placeholder="Enter hardware model"
                />
              </div>
              <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaSerialNumber">Serial Number:</label>
                <input
                  id="rcaSerialNumber"
                  type="text"
                  value={rcaSerialNumber}
                  onChange={e => {
                    setRcaSerialNumber(e.target.value);
                    setValidationErrors({ ...validationErrors, rcaSerialNumber: false });
                  }}
                  className={`${styles.rcaInput} ${validationErrors.rcaSerialNumber ? styles.errorInput : ''}`}
                  placeholder="Enter serial number"
                />
              </div>
              <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaSymptom">Symptom:</label>
                <textarea
                  id="rcaSymptom"
                  value={rcaSymptom}
                  onChange={e => {
                    setRcaSymptom(e.target.value);
                    setValidationErrors({ ...validationErrors, rcaSymptom: false });
                  }}
                  className={`${styles.rcaTextarea} ${validationErrors.rcaSymptom ? styles.errorInput : ''}`}
                  placeholder="Describe the symptom"
                />
                           </div>
              <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaRemark">Remark:</label>
                <textarea
                  id="rcaRemark"
                  value={rcaRemark}
                  onChange={e => setRcaRemark(e.target.value)}
                  className={styles.rcaTextarea}
                  placeholder="Enter any remarks"
                />
              </div>
              <div className={styles.rcaInputGroup}>
                <label htmlFor="rcaAssignEngineer">Assign Engineer:</label>
                <select
                  id="rcaAssignEngineer"
                  className={`${styles.rcaSelect} ${validationErrors.rcaAssignedEngineer ? styles.errorInput : ''}`}
                  value={rcaAssignedEngineer}
                  onChange={e => {
                    setRcaAssignedEngineer(e.target.value);
                    setValidationErrors({ ...validationErrors, rcaAssignedEngineer: false });
                  }}
                  onMouseDown={e => e.stopPropagation()}
                >
                  <option value="">Select Engineer</option>
                  {engineers.map(engineer => {
                    const val = String(engineer.primary_id ?? engineer.object_sid ?? engineer.sid ?? engineer.object_id ?? engineer.id ?? '').trim();
                    if (!val) return null;
                    const name = getEngineerDisplayName(engineer) || val;
                    return (
                      <option key={val} value={val}>
                        {name}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
            <div className={styles.rcaOpenButtonContainer}>
              <button className={styles.rcaOpenButton} onClick={handleOpenReview}>Submit Case</button>
            </div>
          </fieldset>
        )}
        {/* Implement */}
        {selectedCaseType === 'Implement' && (
          <fieldset className={styles.impClaimFormContainer}>
            <legend>Implement</legend>
            <div className={styles.impFormRow}>
              <div className={styles.impInputGroup}>
                <label htmlFor="impSubject">Subject:</label>
                <input
                  id="impSubject"
                  type="text"
                  value={impSubject}

                  onChange={e => {
                    setImpSubject(e.target.value);
                    setValidationErrors({ ...validationErrors, impSubject: false });
                  }}
                  className={`${styles.impInput} ${validationErrors.impSubject ? styles.errorInput : ''}`}
                  placeholder="Enter subject"
                />
              </div>
              <div className={styles.impInputGroup}>
                <label htmlFor="impHardwareModel">Hardware Model:</label>
                <input
                  id="impHardwareModel"
                  type="text"
                  value={impHardwareModel}
                  onChange={e => {
                    setImpHardwareModel(e.target.value);
                    setValidationErrors({ ...validationErrors, impHardwareModel: false });
                  }}
                  className={`${styles.impInput} ${validationErrors.impHardwareModel ? styles.errorInput : ''}`}
                  placeholder="Enter hardware model"
                />
              </div>
              <div className={styles.impInputGroup}>
                <label htmlFor="impSerialNumber">Serial Number:</label>
                <input
                  id="impSerialNumber"
                  type="text"
                  value={impSerialNumber}
                  onChange={(e) => {
                    setImpSerialNumber(e.target.value);
                    setValidationErrors({ ...validationErrors, impSerialNumber: false });
                  }}
                  className={styles.impInput}
                  placeholder="Enter serial number"
                />
              </div>
              <div className={styles.impInputGroup}>
                <label htmlFor="impSymptom">Symptom:</label>
                <textarea
                  id="impSymptom"
                  value={impSymptom}
                  onChange={e => {
                    setImpSymptom(e.target.value);
                    setValidationErrors({ ...validationErrors, impSymptom: false });
                  }}
                  className={`${styles.impTextarea} ${validationErrors.impSymptom ? styles.errorInput : ''}`}
                  placeholder="Describe the symptom"
                />
              </div>
              <div className={styles.impInputGroup}>
                <label htmlFor="impRemark">Remark:</label>
                <textarea
                  id="impRemark"
                  value={impRemark}
                  onChange={e => setImpRemark(e.target.value)}
                  className={styles.impTextarea}
                  placeholder="Enter any remarks"
                />
              </div>
              <div className={styles.impInputGroup}>
                <label htmlFor="impAssignEngineer">Assign Engineer:</label>
                <select
                  id="impAssignEngineer"
                  className={`${styles.impSelect} ${validationErrors.impAssignedEngineer ? styles.errorInput : ''}`}
                  value={impAssignedEngineer}
                  onChange={e => {
                    setImpAssignedEngineer(e.target.value);
                    setValidationErrors({ ...validationErrors, impAssignedEngineer: false });
                  }}
                  onMouseDown={e => e.stopPropagation()}
                >
                  <option value="">Select Engineer</option>
                  {engineers.map(engineer => {
                    const val = String(engineer.primary_id ?? engineer.object_sid ?? engineer.sid ?? engineer.object_id ?? engineer.id ?? '').trim();
                    if (!val) return null;
                    const name = getEngineerDisplayName(engineer) || val;
                    return (
                      <option key={val} value={val}>
                        {name}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
            <div className={styles.impOpenButtonContainer}>
              <button className={styles.impOpenButton} onClick={handleOpenReview}>Submit Case</button>
            </div>
          </fieldset>
        )}

        {/* Case History Table */}
        {selectedCustomer && (
          <div className={styles.caseHistorySection}>
            <h2 className={styles.caseHistoryTitle}>Case History</h2>
            <div className={styles.tableSection} style={{ overflowX: 'auto' }}>
              <table className={styles.historyTable} style={{ width: '100%', tableLayout: 'fixed', minWidth: 1000 }}>
                {/* set column widths - make CASE ID wider so long ids wrap, rest share remaining space */}
                <colgroup>
                  <col style={{ width: '30%' }} />     {/* was 36% */}
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '8%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '6%' }} />
                  <col style={{ width: '16%' }} />     {/* was 6% -> give ENGINEER more room */}
                  <col style={{ width: '8%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>CASE ID</th>
                    <th>COMPANY</th>
                    <th>SUBJECT</th>
                    <th>TYPE CASE</th>
                    <th>STATUS</th>
                    <th>OPEN DATE</th>
                    <th>DAYS</th>
                    <th>ENGINEER</th>
                    <th>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {caseHistory.length > 0 ? caseHistory.map((caseItem: any, idx: number) => {
                    const caseId = caseItem.caseId || caseItem._id || `local-${idx}`;
                                       // ensure 'now' is defined where we use it below
                    const now = new Date();
                    // ประกาศตัวแปรก่อน return JSX
                    let openDateStr = '-';
                    let rawDate = caseItem.opened_date && caseItem.opened_date !== '-' ? caseItem.opened_date : null;
                    if (rawDate) {
                      const d = new Date(rawDate);
                      if (!isNaN(d.getTime())) {
                        openDateStr = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
                      }
                    } else {
                      openDateStr = `${now.getDate().toString().padStart(2, '0')}/${(now.getMonth() + 1).toString().padStart(2, '0')}/${now.getFullYear()}`;
                    }
                    // DAYS: à¸–à¹‰à¸²à¹€à¸›à¹‡à¸™à¸•à¸±à¸§à¹€à¸¥à¸‚ à¹ƒà¸«à¸­à¸­à¸„à¸£à¸šà¸–à¹‰à¸§à¸™
                    let daysStr = '-';
                    if (typeof caseItem.days === 'number' || (typeof caseItem.days === 'string' && !isNaN(Number(caseItem.days)))) {
                      daysStr = String(caseItem.days);
                    }
                    return (
                      <tr key={caseId} onClick={() => navigateToCaseDetail(caseItem)} style={{ cursor: 'pointer' }}>
                        <td style={{ wordBreak: 'break-all', overflowWrap: 'break-word' }}>{caseId}</td>
                        <td>{caseItem.customer_name}</td>
                        <td>{caseItem.subject && caseItem.subject !== '-' ? caseItem.subject : '-'}</td>
                        <td>
                          {(() => {
                            const typeCase = caseItem.typeCase || '';
                            switch (typeCase) {
                              case 'HWC': return 'HWC';
                              case 'RR': return 'RR';
                              case 'RCA': return 'RCA';
                              case 'IMPLEMENT': return 'IMPLEMENT';
                              default: return typeCase || ' N/A';
                            }
                          })()}
                        </td>
                        <td>{getStatusDisplay(caseItem)}</td>
                        <td>{openDateStr}</td>
                        <td>{daysStr}</td>
                        <td style={{ display: 'block', minWidth: 0 }}>
                          <select
                            className={styles.transferEngineerSelect}
                            style={{ width: '100%' }}  // dropdown full width
                            value={
                              (() => {
                                const currentSid = String(caseItem.assigned_engineer_sid || '').trim();
                                return String(transferSelections[caseId] || currentSid || '');
                              })()
                            }
                            onChange={e => { e.stopPropagation(); setTransferSelections(prev => ({ ...prev, [caseId]: e.target.value })); }}
                            onClick={e => e.stopPropagation()}
                            onMouseDown={e => e.stopPropagation()}
                            aria-label="Select Engineer"
                          >
                            <option value="">Select Engineer</option>
                            {(() => {
                              const currentSid = String(caseItem.assigned_engineer_sid || '').trim();
                              const currentName = getEngineerName(currentSid);
                              const opts = engineers.map(eng => {
                                const val = String(eng.primary_id ?? eng.object_sid ?? eng.sid ?? eng.object_id ?? eng.id ?? '').trim();
                                if (!val) return null;
                                const name = getEngineerDisplayName(eng) || val;
                                return { value: val, label: name };
                              }).filter(Boolean) as { value: string; label: string }[];
                              const hasCurrent = currentSid && opts.some(o => o.value === currentSid);
                              if (currentSid && !hasCurrent) {
                                opts.unshift({ value: currentSid, label: currentName || currentSid });
                              }
                              return opts.map(o => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ));
                            })()}
                          </select>
                        </td>
                        <td>
                          <button
                            className={styles.transferButtonStyled}
                            onClick={(ev) => { ev.stopPropagation(); transferCase(caseItem, transferSelections[caseId]); }}
                            disabled={
                              (() => {
                                const selRaw = String(transferSelections[caseId] || '').trim();
                                if (!selRaw) return true;
                                const selNorm = normalizeForCompare(selRaw);
                                if (!selNorm) return true;
                                const owners = [
                                  caseItem.assigned_engineer_sid,
                                  caseItem.assigned_engineer,
                                  caseItem.case_owner,
                                  caseItem.case_owner_name
                                ].filter(Boolean);
                                return owners.map(o => normalizeForCompare(o)).some(oNorm => oNorm && oNorm === selNorm);
                               })()
                             }
                          >
                            Transfer
                          </button>
                        </td>
                      </tr>
                    );
                  }) : (
                    <tr>
                      <td colSpan={9} className={styles.noHistoryCell}>No case history found.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {isReviewOpen && (
  <div className={styles.reviewModal}>
    <div className={styles.reviewContent}>
      <h2>Review Case Details</h2>
      <div className={styles.reviewFields}>
        {selectedCaseType === 'Hardware Claim (HWC)' && (
          <>
            <div className={styles.reviewField}>
              <strong>Subject:</strong> {subject}
            </div>
            <div className={styles.reviewField}>
              <strong>Hardware Model:</strong> {hardwareModel}
            </div>
            <div className={styles.reviewField}>
              <strong>Serial Number:</strong> {serialNumber}
            </div>
            <div className={styles.reviewField}>
              <strong>Symptom:</strong> {symptom}
            </div>
            <div className={styles.reviewField}>
              <strong>Remark:</strong> {remark}
            </div>
            <div className={styles.reviewField}>
              <strong>Assigned Engineer:</strong> {getEngineerName(assignedEngineer)}
            </div>
          </>
        )}
        {selectedCaseType === 'Request & Response (RR)' && (
          <>
            <div className={styles.reviewField}>
              <strong>Subject:</strong> {rrSubject}
            </div>
            <div className={styles.reviewField}>
              <strong>Hardware Model:</strong> {rrHardwareModel}
            </div>
            <div className={styles.reviewField}>
              <strong>Serial Number:</strong> {rrSerialNumber}
            </div>
            <div className={styles.reviewField}>
              <strong>Request:</strong> {rrRequest}
            </div>
            <div className={styles.reviewField}>
              <strong>Remark:</strong> {rrRemark}
            </div>
            <div className={styles.reviewField}>
              <strong>Assigned Engineer:</strong> {getEngineerName(rrAssignedEngineer)}
            </div>
          </>
        )}
        {selectedCaseType === 'Root Cause Analysis (RCA)' && (
          <>
            <div className={styles.reviewField}>
              <strong>Subject:</strong> {rcaSubject}
            </div>
            <div className={styles.reviewField}>
              <strong>Hardware Model:</strong> {rcaHardwareModel}
            </div>
            <div className={styles.reviewField}>
              <strong>Serial Number:</strong> {rcaSerialNumber}
            </div>
            <div className={styles.reviewField}>
              <strong>Symptom:</strong> {rcaSymptom}
            </div>
            <div className={styles.reviewField}>
              <strong>Remark:</strong> {rcaRemark}
            </div>
            <div className={styles.reviewField}>
              <strong>Assigned Engineer:</strong> {getEngineerName(rcaAssignedEngineer)}
            </div>
          </>
        )}
        {selectedCaseType === 'Implement' && (
          <>
            <div className={styles.reviewField}>
              <strong>Subject:</strong> {impSubject}
            </div>
            <div className={styles.reviewField}>
              <strong>Hardware Model:</strong> {impHardwareModel}
            </div>
            <div className={styles.reviewField}>
              <strong>Serial Number:</strong> {impSerialNumber}
            </div>
            <div className={styles.reviewField}>
              <strong>Symptom:</strong> {impSymptom}

            </div>
            <div className={styles.reviewField}>
              <strong>Remark:</strong> {impRemark}
            </div>
            <div className={styles.reviewField}>
              <strong>Assigned Engineer:</strong> {getEngineerName(impAssignedEngineer)}
            </div>
          </>
        )}
      </div>
      <div className={styles.reviewButtons}>
        <button onClick={submitCase}>Confirm</button>
        <button onClick={closeReviewPopup}>Cancel</button>
      </div>
    </div>
  </div>
)}
    </div>
  );
};

export default withAuth(CaseManagement);
