import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import styles from '../styles/layout.module.css';
import Navbar from '../components/navbar';
import withAuth from '../components/withAuth';
import useFormState from '../pages/hoc/useFormState';
import { Contact, Employee, Customer, SubCompany } from '../types/customer';
import {
  apiFetch,
  fetchSupportTeam,
  fetchCustomers,
  fetchContactListByChildId,
  fetchContactListRaw, // <-- new import for raw shape inspection
  fetchContactListWithRetry,
  fetchContactListWithExponentialBackoff, // NEW import
  normalizeContactList,
  addContactPoint as handleAddContactPoint,
  delContact as deleteContactPoint,
  delCustomer as deleteCustomerById,
  deleteSubCompany,
  setDefaultContact,
  setDefaultContactEndpoint,
  deleteContactById,
  // add:
  editContactPointInfo as apiEditContactPointInfo,
  createParentCustomer,
  createChildCustomer,
  API_BASE, // <-- added so customer.tsx can reference API_BASE in apiFetch calls
} from '../utils/api';

// NEW: local API_DEBUG toggle (matches utils/api.ts behavior)
const API_DEBUG = typeof process !== 'undefined' && (process.env.NEXT_PUBLIC_API_DEBUG === '1' || process.env.NEXT_PUBLIC_API_DEBUG === 'true');

// ensure TS knows about window.__API_LOG used for debugging
declare global {
  interface Window { __API_LOG?: any[]; }
}

// pushApiLog helper: append debug entries to window.__API_LOG and console.debug when API_DEBUG
const pushApiLog = (entry: any) => {
  try {
    if (typeof window === 'undefined') return;
    const win = window as any;
    win.__API_LOG = Array.isArray(win.__API_LOG) ? win.__API_LOG : [];
    win.__API_LOG.push({ ts: Date.now(), ...entry });
    if (API_DEBUG) console.debug('[__API_LOG]', entry);
  } catch {
    // noop
  }
};

// --- ADD/CHANGE: escapeRegExp + improved stripSurnameIfPresent (component scope) ---
const escapeRegExp = (s: string) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const stripSurnameIfPresent = (display: string, surname: string) => {
  if (!display) return display;
  if (!surname) return display;
  try {
    const d = String(display).trim();
    const s = String(surname).trim();
    if (!d || !s) return d;
    // Remove a trailing surname even if it's separated by space, underscore, dash or no separator.
    // Example matches: "John Smith", "John_Smith", "John-Smith", "JohnSmith" (if surname exactly matches suffix).
    const re = new RegExp(`[\\s_\\-]*${escapeRegExp(s)}\\s*$`, 'i');
    const stripped = d.replace(re, '').trim();
    return stripped || d; // fallback to original if result empty
  } catch {
    return display;
  }
};
// --- end add/change ---

const initialEmployeeState: Employee = {
  contact_id: '',
  id: '',
  name: '',
  position: '',
  email: '',
  tel: '',
  contacts: [{ contactType: '', contactValue: '', isDefault: false }],
};

const initialSubCompanyState: Customer = {
  id: '',
  company: '',
  name: '',
  detail: '',
  addr: '',
  postcode: '',
  tax_id: '',
  employees: [],
  subCompanies: [],
};

const initialCustomerState: Customer = {
  id: '',
  company: '',
  name: '',
  detail: '',
  addr: '',
  postcode: '',
  tax_id: '',
  employees: [],
  subCompanies: [],
};

const CustomerComponent: React.FC = () => {
  // === State Variables ===
  const [user, setUser] = useState({ id: 0, isAdmin: false });
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [editingSubCompany, setEditingSubCompany] = useState<SubCompany | null>(null);
  const [newCustomer, setNewCustomer, handleCustomerInputChange, customerErrors, setCustomerErrors] = useFormState(initialCustomerState);
  const [newSubCompany, setNewSubCompany, handleSubCompanyInputChange, subCompanyErrors, setSubCompanyErrors] = useFormState(initialSubCompanyState);
  const [newEmployee, setNewEmployee, handleEmployeeInputChange, employeeErrors, setEmployeeErrors] = useFormState(initialEmployeeState);
  // New: represent default at Contact Point (employee) level (not per email/tel)
  const [newEmployeeDefault, setNewEmployeeDefault] = useState<boolean>(true);
  const [newCompanyName, setNewCompanyName] = useState('');
  const [showCreatePopup, setShowCreatePopup] = useState(false);
  const [showEditPopup, setShowEditPopup] = useState(false);
  const [showSubCompanyPopup, setShowSubCompanyPopup] = useState(false);
  const [showEmployeePopup, setShowEmployeePopup] = useState(false);
  const [showReviewPopup, setShowReviewPopup] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [hasAddedSubcompany, setHasAddedSubcompany] = useState(false);
  const [subCustomerName, setSubCustomerName] = useState('');
  const [showSubCustomerName, setShowSubCustomerName] = useState(false);
  const [alertMessage, setAlertMessage] = useState('');
  const [isAlertVisible, setIsAlertVisible] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [showArrows, setShowArrows] = useState(false);
  const companiesPerPage = 10;
  const [createdChildId, setCreatedChildId] = useState<string | null>(null);
  const [contactPointsMap, setContactPointsMap] = useState<Record<string, Employee[]>>({});
  const [childContactLists, setChildContactLists] = useState<Record<string, Employee[]>>({});
  
const [expandedCustomerId, setExpandedCustomerId] = useState<string | null>(null);
const [roles, setRoles] = useState<string[]>([]);

// Add loading state for default actions
const [defaultLoadingMap, setDefaultLoadingMap] = useState<Record<string, boolean>>({});
const [savingEdit, setSavingEdit] = useState<boolean>(false); // ADD: state for edit saving status

// Add: normalized role check for Case_Manager
const hasCaseManagerRole = useMemo(() => {
	try {
		return (roles || [])
			.map(r => String(r || '').trim().toLowerCase())
			.some(r => r === 'case_manager' || r === 'case-manager' || r === 'case manager' || r.includes('case') && r.includes('manager'));
	} catch {
		return false;
	}
}, [roles]);

// <-- NEW: shared inline styles for green-themed modals (insert here) -->
const modalGreen = '#1aa251';
const overlayStyle: React.CSSProperties = {
  position: 'fixed',    // ensure overlay covers viewport
  inset: 0,            // top:0; right:0; bottom:0; left:0
  backgroundColor: 'rgba(0,0,0,0.45)',
  display: 'flex',
  alignItems: 'center',   // center vertically (use 'flex-start' if you prefer top-aligned)
  justifyContent: 'center',
  padding: 24,
  zIndex: 9999,           // high z-index to sit above sidebars
  overflowY: 'auto',
};
const modalStyle: React.CSSProperties = {
  width: 640,
  maxWidth: '95%',
  borderRadius: 10,
  boxShadow: '0 12px 30px rgba(0,0,0,0.35)',
  backgroundColor: '#ffffff',
  border: `4px solid ${modalGreen}`,
  overflow: 'hidden',
  maxHeight: '85vh',      // keep modal within viewport height
  display: 'flex',
  flexDirection: 'column',
};
const headerStyle: React.CSSProperties = {
  background: `linear-gradient(90deg, ${modalGreen}, #16a44a)`,
  color: '#fff',
  padding: '12px 16px',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  fontWeight: 700,
};
const titleStyle: React.CSSProperties = { margin: 0, fontSize: '1rem' };
const closeBtnStyle: React.CSSProperties = { background: 'transparent', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer' };
const bodyStyle: React.CSSProperties = {
  padding: 16,
  background: '#fbfdfb',
  overflowY: 'auto',
  // keep modal body within viewport and leave room for header/footer
  maxHeight: 'calc(85vh - 120px)',
};
const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #d7e8d8', boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 6, color: '#234', fontWeight: 600 };
const footerStyle: React.CSSProperties = { display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 16px', background: '#fff' };
const cancelBtnStyle: React.CSSProperties = { background: '#f4f6f4', border: '1px solid #d6d6d6', padding: '8px 14px', borderRadius: 8, cursor: 'pointer' };
const okBtnStyle: React.CSSProperties = { background: modalGreen, color: '#fff', border: 'none', padding: '8px 14px', borderRadius: 8, cursor: 'pointer', boxShadow: '0 6px 14px rgba(26,162,81,0.18)' };


  // === Effects ===
  useEffect(() => {
    const userId = Number(sessionStorage.getItem('userId')); // load userId from sessionStorage
    const isAdmin = sessionStorage.getItem('isAdmin') === 'true'; // load isAdmin from sessionStorage
    setUser({ id: userId, isAdmin });
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      // Load roles from session/local storage after login if available
      let rolesStr = localStorage.getItem('roles') || localStorage.getItem('role');
      if (!rolesStr) {
        rolesStr = sessionStorage.getItem('roles') || sessionStorage.getItem('role');
      }
      if (rolesStr) {
        try {
          const parsed = JSON.parse(rolesStr);
          if (Array.isArray(parsed)) {
            setRoles(parsed);
            console.log('roles (array):', parsed);
          } else if (typeof parsed === 'string') {
            const arr = parsed.split(',').map(r => r.trim());
            setRoles(arr);
            console.log('roles (string comma):', arr);
          } else {
            setRoles([rolesStr]);
            console.log('roles (other):', [rolesStr]);
          }
        } catch {
          if (rolesStr.includes(',')) {
            const arr = rolesStr.split(',').map(r => r.trim());
            setRoles(arr);
            console.log('roles (catch comma):', arr);
          } else {
            setRoles([rolesStr]);
            console.log('roles (catch single):', [rolesStr]);
          }
        }
      } else {
        setRoles([]);
        console.log('roles: not found');
      }
    }
  }, []);

  // API calls using apiFetch

  // const enableCustomer = async (customerId: string) => {
  //   return await apiFetch(`https://fastapi.simplifyth.com:8083/enable_customer/${customerId}`, { method: 'GET' });
  // };

  // const enableContact = async (contactId: string) => {
  //   return await apiFetch(`https://fastapi.simplifyth.com:8083/enable_contact/${contactId}`, { method: 'GET' });
  // };

  // const fetchSupportTeamInfo = async () => {
  //   return await apiFetch('https://fastapi.simplifyth.com:8083/get_support_team_info', { method: 'GET' });
  // };

  
  // Fetch customers from API
  useEffect(() => {
    fetchCustomers(setCustomers, setCompanies, setContactPointsMap);
  }, []);

  // Check arrow visibility for scrolling contacts
  useEffect(() => {
    const checkIfArrowsShouldBeVisible = () => {
      if (scrollerRef.current) {
        const show = scrollerRef.current.scrollWidth > scrollerRef.current.offsetWidth;
        setShowArrows(show);
      }
    };
    checkIfArrowsShouldBeVisible();
    window.addEventListener('resize', checkIfArrowsShouldBeVisible);
    return () => window.removeEventListener('resize', checkIfArrowsShouldBeVisible);
  }, []);

  // After fetchCustomers effect, ensure child entries inherit parent fields when missing
useEffect(() => {
  if (!Array.isArray(customers) || customers.length === 0) return;

  // shallow clone customers and their subCompanies to avoid direct mutation
  const cloned = customers.map(cust => ({
    ...cust,
    subCompanies: Array.isArray(cust.subCompanies) ? cust.subCompanies.map(sc => ({ ...sc })) : [],
  }));

  // Build lookup of parent by company name.
  // Treat items as parents if they were marked type==='parent' OR they contain subCompanies.
  const parentByCompany: Record<string, Customer> = {};
  cloned.forEach(item => {
    const key = String(item.company || '').trim();
    const t = (item as any).type;
    const isParent = t === 'parent' || (Array.isArray(item.subCompanies) && item.subCompanies.length > 0);
    if (isParent && key) parentByCompany[key] = item;
  });

  let changed = false;
  const fieldsToInherit = ['detail', 'tax_id', 'addr', 'postcode'];

  // 1) Fix nested children inside parent.subCompanies
  cloned.forEach(container => {
    if (!Array.isArray(container.subCompanies)) return;
    container.subCompanies = container.subCompanies.map(sc => {
      const child = { ...sc };
      const companyKey = String(child.company || container.company || '').trim();
      const candidateParent = parentByCompany[companyKey] || parentByCompany[String(container.company || '').trim()] || container;
      fieldsToInherit.forEach(f => {
        const cur = (child as any)[f];
        if (cur === null || cur === undefined || String(cur).trim() === '') {
          const pv = (candidateParent as any)[f];
          if (pv !== null && pv !== undefined && String(pv).trim() !== '') {
            (child as any)[f] = pv;
            changed = true;
          }
        }
      });
      return child;
    });
  });

  // 2) Fix top-level child-like entries (flat list where child is separate item)
  cloned.forEach((item, idx) => {
    const t = (item as any).type;
    const isTopChild = t === 'child' || (!(Array.isArray(item.subCompanies) && item.subCompanies.length > 0) && !!item.company);
    if (!isTopChild) return;
    const companyKey = String(item.company || '').trim();
    const parent = parentByCompany[companyKey];
    if (!parent) return;
    fieldsToInherit.forEach(f => {
      const cur = (item as any)[f];
      const pv = (parent as any)[f];
      if ((cur === null || cur === undefined || String(cur).trim() === '') && pv !== null && pv !== undefined && String(pv).trim() !== '') {
        (cloned[idx] as any)[f] = pv;
        changed = true;
      }
    });
  });

  if (changed) {
    setCustomers(cloned);
    console.debug('[customer] merged parent fields into child entries (client-side patch)');
  }
}, [customers, setCustomers]);

  // === Helper functions ===
  const displayAlert = (message: string) => {
    setAlertMessage(message);
    setIsAlertVisible(true);
  };

  const closeAlert = () => setIsAlertVisible(false);

  const isCompanyNameDuplicateInCustomers = (name: string, customersList: Customer[]) => {
    return customersList.some(cust => cust.company.toLowerCase() === name.trim().toLowerCase());
  };

  const isSubCompanyNameDuplicate = (subName: string, parentId: string | number, customersList: Customer[]) => {
    const parent = customersList.find(c => String(c.id) === String(parentId));
    if (!parent) return false;
    const subs = Array.isArray(parent.subCompanies) ? parent.subCompanies : [];
    return subs.some(sc => String(sc.name || '').trim().toLowerCase() === String(subName || '').trim().toLowerCase());
  };

  // Validation functions
  const validateCustomer = (customer: Customer) => {
    const errors: Record<string, string> = {};
    const taxId = String((customer as any)?.tax_id ?? '').trim();
    const addr = String((customer as any)?.addr ?? '').trim();
    const postcode = String((customer as any)?.postcode ?? '').trim();

    if (!taxId) errors.tax_id = 'Tax number is required';
    if (!addr) errors.addr = 'Address is required';
    if (!postcode) errors.postcode = 'Postcode is required';
    return errors;
  };

  const validateEmployee = (employee: Employee) => {
    const errors: Record<string, any> = {};
    if (!employee.name || employee.name.trim() === '') errors.employeeName = 'Employee name is required';
    if (!employee.position || employee.position.trim() === '') errors.employeePosition = 'Position is required';

    // Require at least one contact method: email OR tel OR a non-empty entry in contacts[]
    const hasEmail = !!(employee.email && String(employee.email).trim() !== '');
    const hasTel = !!(employee.tel && String(employee.tel).trim() !== '');
    const hasExtra = Array.isArray(employee.contacts) && employee.contacts.some(c => c && String(c.contactValue || '').trim() !== '');

    if (!hasEmail && !hasTel && !hasExtra) {
      errors.employeeContacts = 'At least one contact method (email or telephone) is required';
    } else {
      // If there are extra contacts present, validate their fields
      const contactErrors = (employee.contacts || []).map((contact) => {
        const error: Record<string, string> = {};
        // only validate entries that contain a value (allow empty slots)
        if (contact && String(contact.contactValue || '').trim() !== '') {
          if (!contact.contactType || contact.contactType.trim() === '') error.contactType = 'Contact type is required';
          if (!contact.contactValue || contact.contactValue.trim() === '') error.contactValue = 'Contact value is required';
        }
        return Object.keys(error).length > 0 ? error : null;
      }).filter(e => e !== null);
      if (contactErrors.length) errors.employeeContacts = contactErrors;
    }
    return errors;
  };

  const validateSubCompany = (subCompany: Customer) => {
    const errors: Record<string, string> = {};

    
    const getStr = (...keys: string[]) => {
      for (const k of keys) {
        const v = (subCompany as any)?.[k];
        if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim();
      }
      return '';
    };

    const name = getStr('name', 'sub_company_name', 'customer_name');
    const detail = getStr('detail', 'description', 'info', 'remark');
    const taxId = getStr('tax_id', 'taxId', 'vat', 'taxnumber', 'tax_no');
    const address = getStr('addr', 'address', 'address_line', 'address_line1');
    const postcode = getStr('postcode', 'post_code', 'postal_code', 'zip');

    if (!name) errors.name = 'Sub-Company name is required';
    if (!detail) errors.detail = 'Details are required';
    if (!taxId) errors.tax_id = 'Tax number is required';
    if (!address) errors.addr = 'Address is required';
    if (!postcode) errors.postcode = 'Postcode is required';

    return errors;
  };

  // === Event Handlers ===
  const scrollContacts = (direction: 'left' | 'right') => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollBy({ left: direction === 'left' ? -300 : 300, behavior: 'smooth' });
    }
  };

  const openCreatePopup = useCallback(() => {
    console.log('openCreatePopup invoked');
    setNewCustomer({ ...initialCustomerState, id: String(customers.length + 1) });
    // ensure there is at least one contact and it's default
    setNewEmployee({ ...initialEmployeeState, contacts: [{ contactType: '', contactValue: '', isDefault: true }], email: '', tel: '' });
    setNewEmployeeDefault(true); // contact point default
    setCustomerErrors({});
    setEmployeeErrors({});
    setShowCreatePopup(true);
    setHasSubmitted(false);

    setSubCustomerName('');
    setHasAddedSubcompany(false);
    setCreatedChildId(null);
    setShowSubCustomerName(false);
  }, [customers.length]);

  // --- REPLACE openEditCustomerPopup: refresh authoritative customers first, then populate editingCustomer ---
  const openEditCustomerPopup = async (customerDetails: Customer) => {
    try {
      // Best-effort: refresh authoritative list
      const refreshed = await fetchCustomers(setCustomers, setCompanies, setContactPointsMap).catch(() => null);

      const findChildIn = (source: any[] | undefined) => {
        if (!Array.isArray(source)) return null;
        for (const p of source) {
          const subs = Array.isArray(p.subCompanies) ? p.subCompanies : [];
          for (const c of subs) {
            if (String(c.id) === String(customerDetails.id)) {
              return { parent: p, child: c };
            }
          }
        }
        return null;
      };

      let located = findChildIn(Array.isArray(refreshed) ? refreshed : undefined);
      if (!located) located = findChildIn(customers);

      const authoritativeChild = located?.child ?? customerDetails;
      const parentCompanyName = located?.parent?.company ?? (customerDetails.company || '');

      const contactPoints = await fetchAndNormalizeContacts(String(authoritativeChild.id)).catch(() => []);

      setEditingCustomer({
        ...authoritativeChild,
        company: parentCompanyName || authoritativeChild.company || 'Unnamed Company',
        employees: Array.isArray(contactPoints) ? contactPoints : [],
        subCompanies: Array.isArray(authoritativeChild.subCompanies) ? authoritativeChild.subCompanies : [],
      });
      setShowEditPopup(true);
    } catch (err) {
      // fallback to original behavior
      console.warn('openEditCustomerPopup: failed to refresh authoritative data, falling back:', err);
      const contactPoints = await fetchAndNormalizeContacts(customerDetails.id.toString()).catch(() => []);
      setEditingCustomer({
        ...customerDetails,
        company: customerDetails.company || 'Unnamed Company',
        employees: contactPoints,
        subCompanies: Array.isArray(customerDetails.subCompanies) ? customerDetails.subCompanies : [],
      });
      setShowEditPopup(true);
    }
  };
  // --- end replace ---

  const closeEditCustomerPopup = () => {
    setEditingCustomer(null);
    setShowEditPopup(false);
  };

  // === Add helpers for edit_contactpoint_info ===
const formatEmployeeForEdit = (emp: Employee) => {
  const baseContacts = (emp.contacts || [])
    .map((c: any) => ({
      contactType: c.contactType,
      contactValue: c.contactValue,
      isDefault: !!c.isDefault,
    }))
    .filter((c: any) => String(c.contactValue || '').trim() !== '');

  // inject email / telephone if not already present
  if (emp.email && !baseContacts.some(c => c.contactType === 'email')) {
    baseContacts.unshift({ contactType: 'email', contactValue: String(emp.email).trim(), isDefault: false });
  }
  if (emp.tel && !baseContacts.some(c => c.contactType === 'telephone')) {
    baseContacts.push({ contactType: 'telephone', contactValue: String(emp.tel).trim(), isDefault: false });
  }

  // enforce single default per employee (keep first default if multiple)
  let firstDefaultSeen = false;
  baseContacts.forEach((c) => {
    if (c.isDefault) {
      if (!firstDefaultSeen) {
        firstDefaultSeen = true;
        c.isDefault = true;
      } else {
        c.isDefault = false;
      }
    }
  });

  return {
    contact_id: emp.contact_id || emp.id,
    name: emp.name,
    position: emp.position,
    contacts: baseContacts,
  };
};

// CHANGE: include childId in API call (id/customer_id/child_id)
const editContactPointInfo = async (childId: string | number, emp: Employee): Promise<{ success: boolean; raw?: any; contactList?: Employee[]; childId?: string; contactId?: string; message?: string }> => {
  try {
    const payload = formatEmployeeForEdit(emp);
    const id = String(childId || '').trim();
    if (!id) return { success: false, raw: null };

    // fetch pre-edit list + raw shape for comparison/debug
    const preList = await fetchContactListByChildId(id).catch(()=>[]);
    const preRaw = await fetchContactListRaw(id).catch(()=>null);
    pushApiLog({ phase: 'pre-edit', childId: id, preCount: Array.isArray(preList) ? preList.length : 0, preSample: (preList || []).slice(0,5), preRawShape: preRaw ? (typeof preRaw === 'object' ? (Array.isArray(preRaw) ? 'array' : 'object') : typeof preRaw) : null });

    const res = await apiEditContactPointInfo({ id, contact_id: payload.contact_id ?? undefined, name: payload.name ?? '', position: payload.position ?? '', contacts: payload.contacts ?? [] });

    // record edit response
    pushApiLog({ phase: 'edit-response', childId: id, apiResponse: res });

    if (API_DEBUG) console.debug('[customer.editContactPointInfo] apiEditContactPointInfo response', { childId: id, payload, res });

    // Stronger verification using shared exponential-backoff helper (will retry with jitter/backoff)
    try {
      const verifyList = await fetchContactListWithExponentialBackoff(id, 8, 300).catch(()=>[]);
      if (API_DEBUG) console.debug('[customer.editContactPointInfo] verifyList after edit', { childId: id, verifyCount: (verifyList || []).length });

      // also fetch raw shape after edit for shape-diff debugging
      const postRaw = await fetchContactListRaw(id).catch(()=>null);

      // compute simple diff summary (ids/names)
      const preIds = new Set((preList || []).map((p:any)=>String(p.contact_id ?? p.id ?? '').trim()).filter(Boolean));
      const postIds = new Set((verifyList || []).map((p:any)=>String(p.contact_id ?? p.id ?? '').trim()).filter(Boolean));
      const added = Array.from(postIds).filter(x => x && !preIds.has(x));
      const removed = Array.from(preIds).filter(x => x && !postIds.has(x));
      const nameChanges: any[] = [];
      try {
        const preById = (preList || []).reduce((acc:any, cur:any)=>{ acc[String(cur.contact_id ?? cur.id ?? '').trim()] = cur; return acc; }, {});
        for (const p of (verifyList || [])) {
          const cid = String(p.contact_id ?? p.id ?? '').trim();
          if (cid && preById[cid]) {
            const oldName = String((preById[cid] as any).name ?? (preById[cid] as any).fullname ?? '').trim();
            const newName = String((p as any).name ?? (p as any).fullname ?? '').trim();
            if (oldName && newName && oldName !== newName) nameChanges.push({ contact_id: cid, before: oldName, after: newName });
          }
        }
      } catch (e) { /* ignore */ }

      pushApiLog({ phase: 'post-verify', childId: id, postCount: Array.isArray(verifyList)?verifyList.length:0, added, removed, nameChanges, postSample: (verifyList || []).slice(0,6), postRawShape: postRaw ? (Array.isArray(postRaw) ? 'array' : 'object') : null });

      if (Array.isArray(verifyList) && verifyList.length > 0) {
        // Ensure normalized shape
        const normalized = Array.isArray(verifyList) && typeof (verifyList[0] as any).contact_id === 'undefined' ? normalizeContactList(verifyList) : verifyList;
        // sync into UI
        syncEmployeesIntoCustomers(id, reorderEmployees(normalized));
      } else {
        if (API_DEBUG) console.debug('[customer.editContactPointInfo] verifyList empty after backoff, falling back to immediate fetch', { childId: id });
        // one last fetch attempt with short retry
        const fallback = await fetchContactListByChildId(id).catch(()=>[]);
        pushApiLog({ phase: 'fallback-fetch', childId: id, fallbackCount: Array.isArray(fallback)?fallback.length:0, fallbackSample: (fallback || []).slice(0,6) });
        if (Array.isArray(fallback) && fallback.length > 0) {
          const normalized = typeof (fallback[0] as any).contact_id === 'undefined' ? normalizeContactList(fallback) : fallback;
          syncEmployeesIntoCustomers(id, reorderEmployees(normalized));
        }
      }
    } catch (verifyErr) {
      if (API_DEBUG) console.warn('[customer.editContactPointInfo] verification fetch failed', verifyErr);
      pushApiLog({ phase: 'verify-error', childId: id, error: String(verifyErr) });
    }

    return res || { success: false, raw: res };
  } catch (e:any) {
    if (API_DEBUG) console.warn('[customer.editContactPointInfo] wrapper error', e);
    pushApiLog({ phase: 'edit-exception', error: String(e) });
    return { success: false, raw: e };
  }
};

  // <-- REPLACE: handleEditCustomerClick - ensure user-facing messages are English -->
const handleEditCustomerClick = useCallback(async () => {
  if (!editingCustomer) return;
  if (savingEdit) return;

  const custErrors = validateCustomer(editingCustomer);
  setCustomerErrors(custErrors);
  setHasSubmitted(true);
  if (Object.keys(custErrors).length > 0) {
    displayAlert('Please complete required fields (Tax / Address / Postcode)');
    return;
  }

  const childId = String(editingCustomer.id);
  setSavingEdit(true);

  try {
    // 1) update customer info
    const payload = {
      id: childId,
      customer_id: childId,
      child_id: childId,
      name: editingCustomer.name,
      detail: editingCustomer.detail,
      tax_id: editingCustomer.tax_id,
      addr: editingCustomer.addr,
      postcode: editingCustomer.postcode,
      company: editingCustomer.company,
    };
    await apiFetch(`${API_BASE || ''}/edit_customer_info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => null);

    // OPTIMISTIC UI: immediately reflect user's edits in the UI using the local editingCustomer.employees
    try {
      const optimisticList = reorderEmployees(Array.isArray(editingCustomer.employees) ? editingCustomer.employees : []);
      // update contactPointsMap for this child so the cards appear immediately
      setContactPointsMap(prev => ({ ...(prev || {}), [childId]: optimisticList }));
      // also embed into customers.subCompanies[].employees so the expanded view shows updated cards
      setCustomers(prev => (prev || []).map(p => ({
        ...p,
        subCompanies: (p.subCompanies || []).map(sc => String(sc.id) === String(childId) ? { ...sc, employees: optimisticList } : sc)
      })));
    } catch (optErr) {
      if (API_DEBUG) console.warn('[customer] optimistic sync failed', optErr);
    }
    // 2) send all contact-point edits/creates in parallel:
    //    - if employee.contact_id exists => update via editContactPointInfo
    //    - otherwise => create via addContactPoint helper (handleAddContactPoint)
    const editPromises = (editingCustomer.employees || []).map(async (emp: any) => {
       try {
         const hasContactId = !!String(emp?.contact_id ?? emp?.id ?? '').trim();
         if (hasContactId) {
           // update existing contact point
           return await editContactPointInfo(childId, emp);
         }
         // create new contact point for this child
         const contactsForAdd = Array.isArray(emp.contacts)
           ? emp.contacts.map((c: any) => ({
               contactType: String(c.contactType || c.type || c.contact_type || (/@/.test(String(c.contactValue||'')) ? 'Email' : 'Telephone')).trim(),
               contactValue: String(c.contactValue || c.value || c.contact_value || '').trim(),
               isDefault: !!c.isDefault,
             })).filter((c: any) => c.contactValue)
           : [];
         // use the imported addContactPoint helper (aliased to handleAddContactPoint)
        const addRes: any = await handleAddContactPoint(childId, emp.name ?? '', emp.position ?? '', contactsForAdd, setContactPointsMap);
        // normalize return shape to match editContactPointInfo output expectations
        return {
          success: !!addRes.success,
          raw: addRes.raw ?? addRes,
          contactList: Array.isArray(addRes.contactList) ? addRes.contactList : (Array.isArray(addRes.contactPoints) ? addRes.contactPoints : undefined),
          contact_id: addRes.contact_id ?? addRes.contactId ?? undefined,
        } as any;
       } catch (err) {
         return { success: false, raw: err };
       }
     });
     const contactResults = await Promise.all(editPromises);

    // small delay to give backend a moment to reconcile if it batches changes
    await new Promise(r => setTimeout(r, 400));

    // 3) Always try to fetch authoritative contact list (retry) after edits
    let authoritative: Employee[] = await fetchContactListWithRetry(childId, 10, 500).catch(() => []);
    // As a fallback prefer any contactList returned from edit calls (but only if authoritative fetch failed)
    if ((!Array.isArray(authoritative) || authoritative.length === 0)) {
      for (const r of contactResults) {
        if (r && Array.isArray((r as any).contactList) && (r as any).contactList.length) {
          authoritative = (r as any).contactList;
          break;
        }
        if (r && Array.isArray(r.raw?.contact_list?.contact_list)) {
          authoritative = normalizeContactList(r.raw.contact_list.contact_list);
          break;
        }
        if (r && Array.isArray(r.raw?.contact_list)) {
          authoritative = normalizeContactList(r.raw.contact_list);
          break;
        }
      }
    }

    // 4) Normalize / reorder and sync into UI
    let finalList: Employee[] = Array.isArray(authoritative) ? authoritative : [];
    if (finalList.length > 0 && typeof (finalList[0] as any).contact_id === 'undefined') {
      finalList = normalizeContactList(finalList);
    }
    finalList = reorderEmployees(finalList || []);

    // Apply finalList to UI (preferred authoritative state)
    if (Array.isArray(finalList) && finalList.length >= 0) {
      // Sync into contactPointsMap and embed into customers
      syncEmployeesIntoCustomers(childId, finalList);
    } else {
      // If nothing authoritative, keep optimistic editingCustomer.employees (normalized)
      if (Array.isArray(editingCustomer.employees) && editingCustomer.employees.length > 0) {
        const optimistic = reorderEmployees(editingCustomer.employees);
        syncEmployeesIntoCustomers(childId, optimistic);
      }
    }

    setShowEditPopup(false);
    setEditingCustomer(null);
    const ok = contactResults.every(r => !!r && r.success);
    displayAlert(ok ? 'Edit successful' : 'Edit completed; some Contact Point updates may have failed');

    // background refresh customers to pick up any server-side changes
    try { await fetchCustomers(setCustomers, setCompanies, setContactPointsMap).catch(()=>null); } catch {}
  } catch (err:any) {
    console.error('[edit] ERROR handleEditCustomerClick', err);
    displayAlert(err instanceof Error ? err.message : 'An error occurred while editing');
  } finally {
    setSavingEdit(false);
  }
}, [
  editingCustomer,
  savingEdit,
  validateCustomer,
  setCustomerErrors,
  setHasSubmitted,
  displayAlert,
  setCustomers,
  setContactPointsMap,
  setShowEditPopup,
  setEditingCustomer,
  apiFetch,
  fetchContactListWithRetry,
  editContactPointInfo,
  normalizeContactList,
  reorderEmployees
  // syncEmployeesIntoCustomers removed from deps to avoid "used before its declaration"
]);

  // --- REPLACE: handleDeleteSubCompanyApi implementation â€” stronger immediate cleanup (remove nested + top-level) + logging
  const handleDeleteSubCompanyApi = useCallback(async (subCompanyId: string | number) => {
    const okConfirm = window.confirm('Are you sure you want to delete this company and all related data?');
    if (!okConfirm) return;

    const idStr = String(subCompanyId);

    // Snapshot previous state for restore if needed
    const prevCustomers = (() => JSON.parse(JSON.stringify(customers || [])))();
    const prevContactPoints = (() => ({ ...(contactPointsMap || {}) }))();
    const prevCreatedChildId = createdChildId;

    // Helper: remove any occurrence of childId from customers array (nested and top-level)
    const removeChildFromCustomers = (arr: Customer[] | undefined, childId: string): Customer[] => {
      if (!Array.isArray(arr)) return [];
      // 1) remove nested occurrences inside parent.subCompanies
      const cleanedParents = arr.map(p => {
        const subs = Array.isArray(p.subCompanies) ? p.subCompanies.filter(sc => String(sc.id) !== childId) : [];
        return { ...p, subCompanies: subs };
      });
      // 2) remove any top-level entries whose id === childId (some API shapes include child as top-level)
      const filtered = cleanedParents.filter(item => String(item.id) !== childId);
      return filtered;
    };

    // Optimistic: immediately remove child from UI (both nested and top-level)
    try {
      const beforeCount = Array.isArray(customers) ? customers.length : 0;
      setCustomers(prev => {
        const next = removeChildFromCustomers(prev || [], idStr);
        try { console.debug(`[delete] optimistic remove: before=${beforeCount} after=${next.length} childId=${idStr}`); } catch {}
        return next;
      });
      setContactPointsMap(prev => {
        const copy = { ...(prev || {}) };
        delete copy[idStr];
        return copy;
      });
    } catch (e) {
      console.warn('Optimistic UI removal failed', e);
    }

    // Attempt server delete using util (tries multiple endpoints)
    let deleteResult: any = null;
    let acknowledgedByBackend = false;
    try {
      deleteResult = await deleteSubCompany(idStr);
      acknowledgedByBackend = !!deleteResult && (
        deleteResult === true ||
        (typeof deleteResult === 'object' && (deleteResult.message === 'Success' || deleteResult.success === true || /success/i.test(String(deleteResult.message || deleteResult.result || '')))) ||
        (typeof deleteResult === 'string' && /success/i.test(deleteResult))
      );
      console.debug('[delete] deleteSubCompany result:', deleteResult, 'acknowledged:', acknowledgedByBackend);
    } catch (err) {
      console.warn('[delete] deleteSubCompany threw:', err);
      deleteResult = err;
    }

    // Poll authoritative list to confirm deletion (fetchCustomers updates state)
    const maxAttempts = 6;
    const delayMs = 700;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      // eslint-disable-next-line no-await-in-loop
      await new Promise(r => setTimeout(r, attempt === 0 ? 300 : delayMs));
      try {
        const refreshed = await fetchCustomers(setCustomers, setCompanies, setContactPointsMap).catch(() => null);
        if (Array.isArray(refreshed)) {
          const existsInNested = refreshed.some((p: any) =>
            Array.isArray(p.subCompanies) && p.subCompanies.some((sc: any) => String(sc.id) === idStr)
          );
          const existsTopLevel = refreshed.some((item: any) => String(item.id) === idStr);
          const stillExists = existsInNested || existsTopLevel;
          console.debug(`[delete][poll ${attempt+1}] refreshed length=${refreshed.length} stillExists=${stillExists}`);

          if (!stillExists) {
            // Authoritative list no longer contains the child -> success
            setContactPointsMap(prev => {
              const copy = { ...(prev || {}) };
              delete copy[idStr];
              return copy;
            });
            if (prevCreatedChildId && String(prevCreatedChildId) === idStr) setCreatedChildId(null);
            displayAlert('Sub-Company deleted successfully');
            return;
          }

          // If backend ACK but still present, try one more delete attempt quickly (some backends need extra call)
          if (acknowledgedByBackend && attempt === 0) {
            try {
              console.debug('[delete] backend ack but still present â€” issuing quick retry');
              await deleteSubCompany(idStr).catch(() => null);
            } catch (e) {
              console.warn('[delete] quick retry failed', e);
            }
          }

          // Forced UI suppression: keep child removed from UI even when authoritative list not yet updated
          setCustomers(prev => {
            try {
              const suppressed = removeChildFromCustomers(prev || [], idStr);
              return suppressed;
            } catch {
              return prev || [];
            }
          });
        } else {
          console.warn(`[delete][poll ${attempt+1}] fetchCustomers returned non-array`, refreshed);
        }
      } catch (pollErr) {
        console.warn(`[delete][poll ${attempt+1}] error:`, pollErr);
      }
    }

    // If reached here: after retries still present on authoritative list
    if (acknowledgedByBackend) {
      // backend accepted delete but authoritative list still shows it -> hide in UI and inform user
      setCustomers(prev => {
        try {
          const suppressed = removeChildFromCustomers(prev || [], idStr);
          return suppressed;
        } catch {
          return prev || [];
        }
      });
      setContactPointsMap(prev => {
        const copy = { ...(prev || {}) };
        delete copy[idStr];
        return copy;
      });
      if (prevCreatedChildId && String(prevCreatedChildId) === idStr) setCreatedChildId(null);
      console.error('[delete] acknowledged by backend but item still appears in authoritative list. deleteResult:', deleteResult);
      displayAlert('Sub-Company deleted successfully');
      return;
    }

    // No ack and still present -> restore snapshot
    try {
      setCustomers(prevCustomers);
      setContactPointsMap(prevContactPoints);
      if (prevCreatedChildId) setCreatedChildId(prevCreatedChildId);
    } catch (restoreErr) {
      console.error('[delete] failed to restore previous UI state:', restoreErr);
    }
    console.error('[delete] deletion not confirmed by backend. deleteResult:', deleteResult);
    displayAlert('Deletion failed â€” item still present. Please try again (see console for details)');
}, [customers, contactPointsMap, createdChildId, setCustomers, setCompanies, setContactPointsMap, setCreatedChildId, displayAlert, deleteSubCompany, fetchCustomers]);

  const handleCreateSubCompany = useCallback(() => {
    if (!editingCustomer) {
      displayAlert('No parent company found for adding sub-company');
      return;
    }
    const newErrors = validateSubCompany(newSubCompany);
    if (Object.keys(newErrors).length) {
      setSubCompanyErrors(newErrors);
      return;
    }

      
    const parentIdStr = String(editingCustomer.id);
    if (isSubCompanyNameDuplicate(newSubCompany.name, parentIdStr, customers)) {
      displayAlert('Sub-Company name already exists under this parent company');
      return;
    }

    // Guard against subCompanies being undefined
    const currentSubs = Array.isArray(editingCustomer.subCompanies) ? editingCustomer.subCompanies : [];

    let updatedSubCompanies;
    if (editingSubCompany && editingSubCompany.id) {
      updatedSubCompanies = currentSubs.map(sc =>
        sc.id === editingSubCompany.id
          ? { ...newSubCompany, id: editingSubCompany.id, company: editingCustomer.company, subCompanies: [] }
          : sc,
      );
    } else {
      updatedSubCompanies = [
        ...currentSubs,
        { ...newSubCompany, id: String(Date.now()), company: editingCustomer.company, subCompanies: [] },
      ];
    }

    const updatedCustomer = { ...editingCustomer, subCompanies: updatedSubCompanies };
    const updatedCustomers = customers.map(cust => (String(cust.id) === String(updatedCustomer.id) ? updatedCustomer : cust));
    setCustomers(updatedCustomers);
    setShowSubCompanyPopup(false);
    setEditingSubCompany(null);
    setNewSubCompany(initialSubCompanyState);
  }, [newSubCompany, editingCustomer, editingSubCompany, customers]);

  // --- ADD: local create helpers (parent / child / add contact) ---
/* const localCreateParentCustomer = async (companyName: string): Promise<string> => {
	// use apiFetch (already imported) for consistent logging/error handling
	const data: any = await apiFetch(`https://fastapi.simplifyth.com:8083/create_parent_customer`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ company: companyName }),
	});
	const parentId = data?.parent_id || data?.parentId || data?.message || data?.id;
	if (!parentId) throw new Error('API did not return parent_id');
	return String(parentId);
};

const localCreateChildCustomer = async (childCustomerData: {
	parent_id: string;
	name: string;
	detail: string;
	tax_id: string;
	addr: string;
	postcode: string;
}): Promise<string> => {
	const payload = {
		parent_id: childCustomerData.parent_id,
		name: childCustomerData.name,
		detail: childCustomerData.detail,
		tax_id: childCustomerData.tax_id,
		addr: childCustomerData.addr,
		postcode: childCustomerData.postcode,
	};
	const data: any = await apiFetch(`https://fastapi.simplifyth.com:8083/create_child_customer`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload),
	});
	const childId = data?.child_id || data?.childId || data?.message || data?.id;
	if (!childId) throw new Error('API did not return child_id');
	return String(childId);
};

const localHandleAddContactPoint = async (
	childId: string,
	name: string,
	position: string,
	contacts: Contact[],
	setMap?: typeof setContactPointsMap,
): Promise<{ success: boolean; contact_id?: string; contactPoints?: Employee[] }> => {
	const formattedContacts = (contacts || []).map((c, idx) => ({
		contactType: c.contactType,
		contactValue: c.contactValue,
		isDefault: idx === 0,
	}));
	const contactData = { id: childId, name, position, contacts: formattedContacts };
	try {
		const result: any = await apiFetch(`https://fastapi.simplifyth.com:8083/add_contactpoint`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify(contactData),
		});
		const success = !!(result && (result.message === 'Success' || result.success === true));
		let updatedContactPoints: Employee[] = [];
		if (success) {
			// try to fetch updated contact list to update UI
			updatedContactPoints = await fetchContactListByChildId(childId).catch(() => []);
			if (typeof setMap === 'function') {
				setMap(prev => ({ ...(prev || {}), [childId]: updatedContactPoints }));
			}
		}
		return { success, contact_id: result?.contact_id || result?.contactId, contactPoints: updatedContactPoints };
	} catch (err) {
		console.error('localHandleAddContactPoint error', err);
		return { success: false };
	}
}; */
// --- end add helpers ---
const handleCreateCustomerProcess = async () => {
  try {
    const isAddNew = newCustomer.company === 'Add New Company';
    const companyNameToUse = isAddNew ? newCompanyName.trim() : newCustomer.company.trim();

    // Validate input data
    if (!companyNameToUse || !subCustomerName.trim() || !newEmployee.name.trim()) {
      alert("Please fill out all required fields");
      return;
    }

    let parentId = '';
    let childId = '';

    if (isAddNew) {
      // Use API util instead of local helper
      parentId = await createParentCustomer(companyNameToUse).catch(() => '');
      if (!parentId) throw new Error('Failed to create parent customer');
    } else {
      // find existing parent from customers list
      const parent = customers.find(cust => cust.company === companyNameToUse);
      if (!parent) {
        alert('Parent company not found');
        return;
      }
      parentId = parent.id.toString();
    }

    // create child using API util
    childId = await createChildCustomer({
      parent_id: parentId,
      name: subCustomerName.trim(),
      detail: newCustomer.detail,
      tax_id: newCustomer.tax_id,
      addr: newCustomer.addr,
      postcode: newCustomer.postcode,
    }).catch(() => '');
    if (!childId) throw new Error('Failed to create child customer');

    // --- INSERT: optimistic insertion of created parent/child into customers state so UI shows Details/Tax/Address/Postcode ---
    try {
      const childObj: Customer = {
        id: String(childId),
        company: companyNameToUse,
        name: subCustomerName.trim(),
        detail: newCustomer.detail ?? '',
        addr: newCustomer.addr ?? '',
        postcode: newCustomer.postcode ?? '',
        tax_id: newCustomer.tax_id ?? '',
        employees: [],
        subCompanies: [],
      };

      setCustomers(prev => {
        const prevArr = Array.isArray(prev) ? [...prev] : [];

        if (isAddNew) {
          // create a new parent container with the created child
          const parentObj: Customer = {
            id: String(parentId || `parent-${Date.now()}`),
            company: companyNameToUse,
            name: companyNameToUse,
            detail: newCustomer.detail ?? '',
            addr: newCustomer.addr ?? '',
            postcode: newCustomer.postcode ?? '',
            tax_id: newCustomer.tax_id ?? '',
            employees: [],
            subCompanies: [childObj],
          };
          // prepend new parent to keep it visible
          return [parentObj, ...prevArr];
        }

        // existing parent: append child into its subCompanies if not already present
        const idx = prevArr.findIndex(p => String(p.id) === String(parentId) || (p.company && p.company === companyNameToUse));
        if (idx >= 0) {
          const parent = prevArr[idx];
          const subs = Array.isArray(parent.subCompanies) ? [...parent.subCompanies] : [];
          if (!subs.some(sc => String(sc.id) === String(childObj.id))) subs.push(childObj);
          prevArr[idx] = { ...parent, subCompanies: subs };
          return prevArr;
        } else {
          // parent not found -> add synthetic parent with child
          prevArr.push({
            id: String(parentId || `parent-${Date.now()}`),
            company: companyNameToUse,
            name: companyNameToUse,
            detail: newCustomer.detail ?? '',
            addr: newCustomer.addr ?? '',
            postcode: newCustomer.postcode ?? '',
            tax_id: newCustomer.tax_id ?? '',
            employees: [],
            subCompanies: [childObj],
          });
          return prevArr;
        }
      });

      // ensure companies list includes the new parent name
      setCompanies(prev => {
        const set = new Set(Array.isArray(prev) ? prev : []);
        if (companyNameToUse) set.add(companyNameToUse);
        return Array.from(set);
      });
    } catch (insErr) {
      console.warn('Optimistic insert of created child/parent failed', insErr);
    }
    // --- end insert ---

    // build contacts ensuring default exists and is first (use shared helper)
    const contactsForCreate = buildContactsForCreate();

    // ensure there is at least one contact method before calling API
    if (!Array.isArray(contactsForCreate) || contactsForCreate.length === 0) {
      alert('Please provide at least one contact method (email or telephone)');
      return;
    }

    // Use imported handleAddContactPoint util (not local helper)
    const addResult = await handleAddContactPoint(childId, newEmployee.name, newEmployee.position, contactsForCreate, setContactPointsMap);
    console.debug('[customer] handleAddContactPoint raw result:', addResult);

    // Helpful debug: if backend returned a contactPoints payload directly, log it
    if (addResult && Array.isArray((addResult as any).contactPoints)) {
      console.debug('[customer] handleAddContactPoint returned contactPoints length:', (addResult as any).contactPoints.length);
    }

    // If server acknowledged but our fetch retries returned empty, fall back to any list from response
    // This covers shapes like { message: 'Success', contact_list: { '<id>': {...}, ... } }
    const tryFallbackListFromResponse = (r: any): any[] => {
      if (!r) return [];
      if (Array.isArray(r.contactPoints)) return r.contactPoints;
      if (Array.isArray(r.contact_list)) return r.contact_list;
      if (r.contact_list && typeof r.contact_list === 'object') return Object.values(r.contact_list);
      if (Array.isArray(r.data?.contact_list)) return r.data.contact_list;
      if (r.data && typeof r.data === 'object' && Array.isArray(r.data)) return r.data;
      return [];
    };

    if (!addResult || !addResult.success) {
      displayAlert('Unable to add Contact Point');
      return;
    }

    // 1) Try to fetch authoritative contact list for this child (use retry helper)
    let updated: any[] = await fetchContactListWithRetry(childId, 6, 500).catch(() => []);

    // 2) If still empty, try fallback shapes returned by the API response
    if ((!Array.isArray(updated) || updated.length === 0)) {
      // prefer contactPoints returned by util (if any)
      if (Array.isArray((addResult as any).contactPoints) && (addResult as any).contactPoints.length) {
        updated = (addResult as any).contactPoints;
        console.debug('[customer] using res.contactPoints fallback', updated.length);
      } else {
        const fb = tryFallbackListFromResponse(addResult);
        if (Array.isArray(fb) && fb.length) {
          updated = fb;
          console.debug('[customer] using fallback list extracted from API response', updated.length);
        }
      }
    }

    // 3) Normalize if needed and ensure array
    updated = Array.isArray(updated) ? updated : [];
    if (updated.length > 0 && typeof (updated[0] as any).contact_id === 'undefined') {
      updated = normalizeContactList(updated);
      console.debug('[customer] normalized updated list into Employees length:', updated.length);
    }

    // 4) Ensure default-first ordering
    updated = reorderEmployees(updated);

    // 5) Update UI state (contactPointsMap + embed into customers)
    setContactPointsMap(prev => {
      const next = { ...(prev || {}), [childId]: updated };
      console.debug(`[customer] setContactPointsMap for child=${childId}, items=${Array.isArray(updated) ? updated.length : 0}`, updated);
      return next;
    });
    setCustomers(prev => {
      // use string matching against childId to find appropriate subCompany to update
      const next = (prev || []).map(p => ({
        ...p,
        subCompanies: (p.subCompanies || []).map(sc => (String(sc.id) === String(childId) ? { ...sc, employees: updated } : sc))
      }));
      console.debug(`[customer] embedded employees into customers for child=${childId}`);
      return next;
    });

    // 6) If backend returned contact_id for the created contact and user wanted it default, attempt enable & refresh
    try {
      const createdIdRaw: any = (addResult as any)?.contact_id ?? (addResult as any)?.contactId ?? (addResult as any)?.id;
      const createdId = createdIdRaw != null ? String(createdIdRaw) : undefined;
      if (newEmployeeDefault && createdId) {
        setDefaultLoadingMap(prev => ({ ...(prev || {}), [createdId]: true }));
        try {
          // Use the helper which now performs GET for set_default_contact and then calls enable_contact
          const result = await setDefaultContactEndpoint(createdId).catch(() => null);

          // Prefer contactList returned by helper; fallback to fetching with retry
          let refreshedAfterEnable: any[] = Array.isArray(result?.contactList) && result.contactList.length ? result.contactList : [];
          if (!Array.isArray(refreshedAfterEnable) || refreshedAfterEnable.length === 0) {
            refreshedAfterEnable = await fetchContactListWithRetry(childId, 6, 400).catch(() => []);
          }

          const normAfter = Array.isArray(refreshedAfterEnable) && refreshedAfterEnable.length > 0 && typeof (refreshedAfterEnable[0] as any).contact_id === 'undefined'
            ? normalizeContactList(refreshedAfterEnable)
            : (Array.isArray(refreshedAfterEnable) ? refreshedAfterEnable : []);
          const orderedAfter = reorderEmployees(normAfter);

          setContactPointsMap(prev => ({ ...(prev || {}), [childId]: orderedAfter }));
          setCustomers(prev => (prev || []).map(p => ({
            ...p,
            subCompanies: (p.subCompanies || []).map(sc => (String(sc.id) === childId ? { ...sc, employees: orderedAfter } : sc))
          })));
        } catch (e) {
          console.warn('Could not set created contact point as default:', e);
        } finally {
          setDefaultLoadingMap(prev => {
            const copy = { ...(prev || {}) };
            delete copy[createdId];
            return copy;
          });
        }
      }
    } catch (enableErr) {
      console.warn('Could not set created contact point as default:', enableErr);
    }

    // 7) Ensure expanded view shows the child and contact points
    try { setExpandedCustomerId(childId); } catch {}

    // 8) Reset UI form and inform user
    setShowCreatePopup(false);
    setNewCustomer(initialCustomerState);
    setNewEmployee(initialEmployeeState);
    setSubCustomerName('');
    setHasAddedSubcompany(false);
    setCreatedChildId(childId);

    alert('Customer and Contact Point created successfully');
  } catch (error) {
    console.error('handleCreateCustomerProcess error:', error);
    alert(`An error occurred: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
};

// <-- INSERT: buildContactsForCreate helper (declare BEFORE handleCreateCustomerProcess) -->
const buildContactsForCreate = (): Contact[] => {
  // collect explicit email/tel first (preserve order, default = first)
  const out: Contact[] = [];

  const addIf = (type: string, value?: string) => {
    if (value && String(value).trim() !== '') {
      out.push({ contactType: type, contactValue: String(value).trim(), isDefault: false });
    }
  };

  addIf('email', newEmployee.email);
  addIf('telephone', newEmployee.tel);

  // include any extra contact rows the user added
  const extras = (newEmployee.contacts || [])
    .filter((c: any) => c && String(c.contactValue || '').trim() !== '')
    .map((c: any) => ({ contactType: String(c.contactType || '').trim() || 'telephone', contactValue: String(c.contactValue).trim(), isDefault: !!c.isDefault }));

  // merge and normalize
  const merged = out.concat(extras);

  // ensure at least one default: if newEmployeeDefault requested, force first as default;
  // otherwise keep any explicit isDefault from extras, or set first item as default if none set.
  if (newEmployeeDefault && merged.length > 0) {
    merged.forEach((c, i) => { c.isDefault = i === 0; });
  } else {
    const hasDefault = merged.some(c => !!c.isDefault);
    if (!hasDefault && merged.length > 0) merged[0].isDefault = true;
    else if (hasDefault) {
      // ensure only one per merged list: keep first marked default
      let seen = false;
      merged.forEach((c) => {
        if (c.isDefault && !seen) {
          seen = true;
          c.isDefault = true;
        } else {
          c.isDefault = false;
        }
      });
    }
  }

  return merged;
};

  // const handleEditCustomer = useCallback(async () => {
  //   if (!editingCustomer) return;
  //   const custErrors = validateCustomer(editingCustomer);
  //   setCustomerErrors(custErrors);
  //   setHasSubmitted(true);
  //   if (Object.keys(custErrors).length > 0) {
  //     displayAlert('à¸à¸£à¸¸à¸“à¸²à¸à¸£à¸­à¸à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹ƒà¸«à¹‰à¸„à¸£à¸šà¸–à¹‰à¸§à¸™à¸à¹ˆà¸­à¸™à¸ªà¹ˆà¸‡');
  //     return;
  //   }
  //   try {
  //     // 1. à¸ªà¸£à¹‰à¸²à¸‡ Promise à¸ªà¸³à¸«à¸£à¸±à¸šà¹à¸à¹‰à¹„à¸‚à¸‚à¹‰à¸­à¸¡à¸¹à¸¥ Customer
  //     const editCustomerPromise = apiFetch('https://fastapi.simplifyth.com:8083/edit_customer_info', {
  //       method: 'POST',
  //       headers: { 'Content-Type': 'application/json' },
  //       body: JSON.stringify({
  //         id: editingCustomer.id,
  //         name: editingCustomer.name,
  //         detail: editingCustomer.detail,
  //         tax_id: editingCustomer.tax_id,
  //         addr: editingCustomer.addr,
  //         postcode: editingCustomer.postcode,
  //       }),
  //     });

  //     // 2. à¸ªà¸£à¹‰à¸²à¸‡ Promise à¸ªà¸³à¸«à¸£à¸±à¸šà¹à¸à¹‰à¹„à¸‚ Contact Point à¸—à¸µà¹ˆà¸œà¸¹à¹‰à¹ƒà¸Šà¹‰à¸ªà¸£à¹‰à¸²à¸‡à¹ƒà¸«à¸¡à¹ˆ 
  //     const editContactPromises = (editingCustomer.employees || []).map(emp => 
  //       handleEditContactPoint(emp)
  //     );

  //     // 3. à¸£à¸­à¹ƒà¸«à¹‰ Promise à¸—à¸±à¹‰à¸«à¸¡à¸”à¸—à¸³à¸‡à¸²à¸™à¹€à¸ªà¸£à¹‡à¸ˆ
  //     const [customerResult, ...contactResults] = await Promise.all([editCustomerPromise, ...editContactPromises]);

  //     if (customerResult.message === 'Success' && contactResults.every(res => res)) {
  //       // à¸­à¸±à¸›à¹€à¸”à¸• customers state à¹‚à¸”à¸¢à¹ƒà¸Šà¹‰à¹€à¸—à¹ˆà¸²à¸—à¸µà¹ˆà¸à¸£à¸­à¸à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹ƒà¸«à¸¡à¹ˆ
  //       setCustomers(prevCustomers =>
  //         prevCustomers.map(parent => ({
  //           ...parent,
  //           subCompanies: parent.subCompanies.map(sub =>
  //             sub.id === editingCustomer.id
  //               ? { ...sub, ...editingCustomer }
  //               : sub
  //           ),
  //         }))
  //       );

  //       // à¸­à¸±à¸›à¹€à¸”à¸• contactPointsMap à¸”à¹‰à¸§à¸¢à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¸—à¸µà¹ˆà¹à¸à¹‰à¹„à¸‚à¸¥à¹ˆà¸²à¸ªà¸¸à¸”
  //       setContactPointsMap(prevMap => ({
  //         ...prevMap,
  //         [editingCustomer.id.toString()]: editingCustomer.employees,
  //       }));

  //       setShowEditPopup(false);
  //       setEditingCustomer(null);
  //       displayAlert('à¹à¸à¹‰à¹„à¸‚à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹€à¸£à¸µà¸¢à¸šà¸£à¹‰à¸­à¸¢à¹à¸¥à¸°à¹€à¸žà¸´à¹ˆà¸¡ Contact Point à¸ªà¸³à¹€à¸£à¹‡à¸ˆ');
  //     } else {
  //       throw new Error(customerResult.message || 'à¹€à¸à¸´à¸”à¸‚à¹‰à¸­à¸œà¸´à¸”à¸žà¸¥à¸²à¸”à¹ƒà¸™à¸à¸²à¸£à¹à¸à¹‰à¹„à¸‚à¸‚à¹‰à¸­à¸¡à¸¹à¸¥à¹à¸¥à¸°à¹€à¸žà¸´à¹ˆà¸¡ Contact Point');
  //     }
  //   } catch (error) {
  //     displayAlert(error instanceof Error ? error.message : 'Unknown error');
  //   }
  // }, [editingCustomer, handleEditContactPoint, validateCustomer, setCustomerErrors, setHasSubmitted, displayAlert, setCustomers, setContactPointsMap, setShowEditPopup, setEditingCustomer, apiFetch]);

  // 2. useEffect à¹€à¸žà¸·à¹ˆà¸­à¹ƒà¸«à¹‰à¸«à¸¡à¸”à¸—à¸³à¸‡à¸²à¸™à¹€à¸ªà¸£à¹‡à¸ˆ
  useEffect(() => {
  console.log('customers updated:', customers);
  console.log('contactPointsMap updated:', contactPointsMap);
}, [customers, contactPointsMap]);

  // 3. à¸‚à¸±à¹‰à¸™à¸•à¸­à¸™à¸—à¸µà¹ˆ 3: à¸ªà¸£à¹‰à¸²à¸‡ groupedCustomers à¹‚à¸”à¸¢à¸ˆà¸±à¸”à¸à¸¥à¸¸à¹ˆà¸¡à¸•à¸²à¸¡ company name
  //    - fetchCustomers à¸„à¸·à¸™ flattened list à¸—à¸µà¹ˆà¸¡à¸µ parent (type='parent') à¹à¸¥à¸° child (type='child')
  //    - à¸€à¸£à¸µà¸¢à¸‡à¸¥à¸³à¸”à¸±à¸šà¸•à¸²à¸¡ company name: parent à¹€à¸žà¸´à¹ˆà¸¡à¸«à¸¥à¸±à¸ à¹à¸¥à¸° push à¸¥à¸¹à¸à¸šà¸£à¸´à¸©à¸±à¸—à¹€à¸‚à¹‰à¸² subCompanies
  const groupedCustomers = useMemo(() => {
    const map: Record<string, { parent: Customer; subCompanies: Customer[] }> = {};

    // à¸ªà¸£à¹‰à¸²à¸‡ parent entries à¸«à¸²à¸à¸£à¸²à¸¢à¸à¸²à¸£à¸—à¸µà¹ˆà¸¡à¸µ type === 'parent'
    customers.forEach(cust => {
      const companyKey = (cust.company && String(cust.company).trim()) || `company-${cust.id}`;
      const t = (cust as any).type; // avoid TS error when 'type' is not declared on Customer
      if (t === 'parent') {
        // FIX: if this `cust` already includes its children in cust.subCompanies,
        // propagate them into map[companyKey].subCompanies so UI sees them.
        map[companyKey] = {
          parent: { ...cust, subCompanies: Array.isArray(cust.subCompanies) ? [...cust.subCompanies] : [] },
          subCompanies: Array.isArray(cust.subCompanies) ? [...cust.subCompanies] : [],
        };
      }
    });

    // à¸‚à¸±à¹‰à¸™à¸•à¸­à¸™à¸—à¸µà¹ˆ 4: à¸ˆà¸±à¸”à¸à¸¥à¸¸à¹ˆà¸¡ child à¸—à¸µà¹ˆà¹„à¸¡à¹ˆà¸¡à¸µ parent à¹ƒà¸«à¹‰à¸ªà¸£à¹‰à¸²à¸‡ parent à¸ˆà¸²à¸ company name à¸‚à¸­à¸‡ child
    customers.forEach(cust => {
      const companyKey = (cust.company && String(cust.company).trim()) || `company-${cust.id}`;
      const t = (cust as any).type;
      if (t === 'child') {
        if (!map[companyKey]) {
          //   à¸ªà¸£à¹‰à¸²à¸‡ synthetic parent (à¹ƒà¸Šà¹‰à¸Šà¸·à¹ˆà¸­à¸šà¸£à¸´à¸©à¸±à¸— companyName à¹€à¸›à¹‡à¸™à¸«à¸¥à¸±à¸)
          map[companyKey] = {
            parent: {
              id: '',
              company: companyKey,
              name: companyKey,
              detail: '',
              addr: '',
              postcode: '',
              tax_id: '',
              employees: [],
              subCompanies: [],
              // keep 'type' out of typed Customer; it's only used at runtime via (cust as any).type
            } as any,
            subCompanies: [],
          };
        }
        map[companyKey].subCompanies.push(cust);
      } else if (!t) {
        // safety: if no explicit type, try to treat entries with subCompanies as parent
        if (Array.isArray(cust.subCompanies) && cust.subCompanies.length > 0) {
          // FIX: when `cust` already contains subCompanies, ensure those children
          // are also stored in map[companyKey].subCompanies so rendering sees them.
          if (!map[companyKey]) {
            map[companyKey] = {
              parent: { ...cust, subCompanies: Array.isArray(cust.subCompanies) ? [...cust.subCompanies] : [] },
              subCompanies: Array.isArray(cust.subCompanies) ? [...cust.subCompanies] : [],
            };
          } else if (!map[companyKey].subCompanies || map[companyKey].subCompanies.length === 0) {
            map[companyKey].subCompanies = Array.isArray(cust.subCompanies) ? [...cust.subCompanies] : [];
          }
        } else {
          // entries with no type and no subCompanies -> treat as child of companyKey
          if (!map[companyKey]) {
            map[companyKey] = {
              parent: {
                id: '',
                company: companyKey,
                name: companyKey,
                detail: '',
                addr: '',
                postcode: '',
                tax_id: '',
                employees: [],
                subCompanies: [],
              } as any,
              subCompanies: [],
            };
          }
          map[companyKey].subCompanies.push(cust);
        }
      }
    });

    return map;
  }, [customers]);

  // à¸à¸²à¸£à¸„à¸³à¸™à¸§à¸“à¸ˆà¸³à¸™à¸§à¸™à¸«à¸™à¹‰à¸² (company keys) à¸—à¸±à¹‰à¸«à¸¡à¸”
  const totalPages = Math.max(1, Math.ceil(Object.keys(groupedCustomers).length / companiesPerPage));

  const currentCompanyKeys = useMemo(() => {
    const keys = Object.keys(groupedCustomers).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const start = (currentPage - 1) * companiesPerPage;
    return keys.slice(start, start + companiesPerPage);
  }, [groupedCustomers, currentPage, companiesPerPage]);

  // Pagination handlers (à¸ˆà¸±à¸”à¸à¸²à¸£à¸à¸²à¸£à¹€à¸›à¸¥à¸µà¹ˆà¸¢à¸™à¸«à¸™à¹‰à¸²)
  const handlePrevPage = () => {
    setCurrentPage(prev => Math.max(prev - 1, 1));
  };

  const handleNextPage = () => {
    setCurrentPage(prev => Math.min(prev + 1, totalPages));
  };

  // à¸›à¸£à¸±à¸š currentPage à¹ƒà¸«à¹‰à¹„à¸¡à¹ˆà¹€à¸à¸´à¸™à¸ˆà¸³à¸™à¸§à¸™ totalPages
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  // --- ADD: hoisted helpers MUST come before toggleExpandCustomer ---
  // fetchAndNormalizeContacts: fetches raw list and returns normalized Employee[]
const fetchAndNormalizeContacts = async (childId: string): Promise<Employee[]> => {
	
	// // defensive
	if (!childId) return [];
	try {
		const raw = await fetchContactListByChildId(String(childId));
		let normalized: Employee[] = [];
		if (Array.isArray(raw) && raw.length > 0 && typeof (raw[0] as any).contact_id !== 'undefined') {
			normalized = raw as Employee[];
		} else {
			normalized = normalizeContactList(raw || []);
		}
		// try to keep UI in sync
		try { syncEmployeesIntoCustomers(String(childId), normalized || []); } catch {}
		return Array.isArray(normalized) ? normalized : [];
	} catch (err) {
		console.warn('[customer] fetchAndNormalizeContacts error for', childId, err);
		try { syncEmployeesIntoCustomers(String(childId), []); } catch {}
		return [];
	}
};

// syncEmployeesIntoCustomers: mirror list into contactPointsMap and customers[].subCompanies[].employees
const syncEmployeesIntoCustomers = (childId: string, employees: Employee[] | any[]) => {
	if (!childId) return;
	const idStr = String(childId);
	const list = Array.isArray(employees) ? employees as Employee[] : [];

	// update contactPointsMap
	try {
		setContactPointsMap(prev => ({ ...(prev || {}), [idStr]: list }));
	} catch (e) {
		console.warn('syncEmployeesIntoCustomers: setContactPointsMap failed', e);
	}

	// embed into customers.subCompanies[].employees
	try {
		setCustomers(prev => {
			if (!Array.isArray(prev)) return prev || [];
			return prev.map(parent => ({
				
			
				
				...parent,
				subCompanies: (parent.subCompanies || []).map(sc =>
					String(sc.id) === idStr ? { ...sc, employees: list } : sc
				),
			}));
		});
	} catch (e) {
		console.warn('syncEmployeesIntoCustomers: setCustomers failed', e);
	}
};

  // toggleExpandCustomer remains here and can now call fetchAndNormalizeContacts safely
const toggleExpandCustomer = async (id: any) => {
	const customerIdStr = String(id);

	// collapse if already expanded
	if (expandedCustomerId === customerIdStr) {
		setExpandedCustomerId(null);
		return;
	}

	// Best-effort: refresh authoritative list to ensure latest data
	try {
		const refreshed = await fetchCustomers(setCustomers, setCompanies, setContactPointsMap).catch(() => null);
		const source = Array.isArray(refreshed) ? refreshed : customers;

		let foundChild: { parent: any; child: any } | null = null;
		for (const p of source || []) {
			if (!Array.isArray(p.subCompanies)) continue;
			const c = p.subCompanies.find((sc: any) => String(sc.id) === customerIdStr);
			if (c) { foundChild = { parent: p, child: c }; break; }
		}

		if (foundChild) {
			setCustomers(prev => {
				try {
					const copy = Array.isArray(prev) ? prev.map(it => ({ ...it, subCompanies: Array.isArray(it.subCompanies) ? [...it.subCompanies] : [] })) : [];
					const companyKey = String(foundChild!.parent.company || `company-${foundChild!.parent.id}`).trim();
					const idx = copy.findIndex(x => String((x.company || '').trim()) === companyKey);
					if (idx >= 0) {
						copy[idx] = { ...foundChild.parent, subCompanies: Array.isArray(foundChild.parent.subCompanies) ? [...foundChild.parent.subCompanies] : [] };
					} else {
						copy.push({ ...foundChild.parent, subCompanies: Array.isArray(foundChild.parent.subCompanies) ? [...foundChild.parent.subCompanies] : [] });
					}
					return copy;
				} catch {
					return prev || [];
				}
			});
		}
	} catch (err) {
		console.warn('toggleExpandCustomer: background fetchCustomers failed', err);
	}

	// expand the requested child
	setExpandedCustomerId(customerIdStr);

	// ensure contact points are loaded for that child

	try {
		const fetchedContactPoints = await fetchAndNormalizeContacts(customerIdStr);
		setContactPointsMap(prevMap => ({ ...(prevMap || {}), [customerIdStr]: fetchedContactPoints }));
	} catch (error) {
		console.error('Failed to fetch contact points:', error);
		setContactPointsMap(prevMap => ({ ...(prevMap || {}), [customerIdStr]: [] }));
	}
};

// Close alert popup
  // à¸›à¸´à¸”à¸à¸²à¸£à¹à¸ªà¸”à¸‡à¸œà¸¥à¸›à¹Šà¸­à¸›à¸­à¸±à¸ž
  const closeAlertPopup = () => setIsAlertVisible(false);


  // const setDefaultContact = async (contactId: string) => {
  //   try {
  //     await apiFetch(`https://fastapi.simplifyth.com:8083/enable_contact/${contactId}`, { method: 'GET' });
  //   } catch (error) {
  //     console.error('Set default contact failed', error);
  //   }
  // };

  // ADD: helper to render contact points (place this before the return)
const renderContactPoints = (subCompany: Customer) => {
  // key for map
  const key = subCompany.id.toString();
  let list = contactPointsMap[key] || [];

  // fallback: if map empty, try to find employees embedded in customers.subCompanies
  if ((!Array.isArray(list) || list.length === 0) && Array.isArray(customers)) {
    for (const parent of customers) {
      const sc = (parent.subCompanies || []).find(s => String(s.id) === key);
      if (sc && Array.isArray(sc.employees) && sc.employees.length > 0) {
        list = sc.employees;
        // also keep map in sync for subsequent renders
        setContactPointsMap(prev => ({ ...(prev || {}), [key]: list }));
        break;
      }
    }
  }

  if (!Array.isArray(list) || list.length === 0) {
    return <div className={styles.noEmployeesMessage}>No Contact Points</div>;
  }

  // --- ADD: helpers to compute display name / position from various backend shapes ---
	const getDisplayName = (emp: any): string => {
		// prefer explicit name/fullname
		const name = String(emp.name ?? '').trim();
		const fullname = String(emp.fullname ?? '').trim();
		let display = name || fullname || '';

		// collect surname candidates from common aliases and raw payload
		const candidates = [
			emp.surname,
			emp.lastName,
			emp.family,
			(emp as any).lname,
			(emp as any)._raw && ((emp as any)._raw.surname || (emp as any)._raw.lastName || (emp as any)._raw.family),
			(emp as any).lastname,
		].filter(Boolean).map((s:any) => String(s).trim()).filter(Boolean);

		// if explicit surname available, strip it
		if (candidates.length > 0) {
			display = stripSurnameIfPresent(display, candidates[0]);
		} else {
			// fallback: remove trailing single-letter token (e.g. "John A" or "John A.") which caused "A" to appear
			try {
				const parts = String(display).trim().split(/\s+/);
				if (parts.length > 1) {
					const last = parts[parts.length - 1];
					if (/^[A-Za-z]$/.test(last) || /^[A-Za-z]\.$/.test(last)) {
						parts.pop();
						display = parts.join(' ').trim();
					}
				}
			} catch { /* noop */ }
		}

		if (!display) return 'No Name';
		return display;
	};
	const getDisplayPosition = (emp: any): string => {
		return String(emp.position || emp.job || emp.role || emp.contact_position || '').trim() || 'Unknown Position';
	};
	// --- end add ---

	const arr = Object.values(
		list
			.slice()
			.sort((a: Employee, b: Employee) => {
							const bIsDefault = (b.contacts || []).some((c: any) => c.isDefault);
				const aIsDefault = (a.contacts || []).some((c: any) => c.isDefault);
				return bIsDefault === aIsDefault ? 0 : bIsDefault ? -1 : 1;
			})
			.reduce<Record<string, Employee>>((acc, emp) => {
				// use computed displayName/position for dedupe key when contact_id missing
				// (getDisplayName defined just above uses robust surname sources)
				const keyName = emp.contact_id || `${getDisplayName(emp)}||${getDisplayPosition(emp)}`;
				acc[keyName] = { ...emp, contacts: [...(emp.contacts || [])] };
				return acc;
			}, {})
	) as Employee[];

	// --- CHANGE: ensure definitive ordering via reorderEmployees so Default card is always first (left-most) ---
	const ordered = reorderEmployees(arr);
	const hasAnyDefault = Array.isArray(ordered) && ordered.some(emp => Array.isArray(emp.contacts) && emp.contacts.some((c: any) => !!c.isDefault));

	return ordered.map((employee, idx) => {
		const loadingKey = employee.contact_id || `${subCompany.id}-${idx}`;
		// FIX: add (employee as any)._raw casting to avoid TS error on _raw
		const isEmployeeDefault =
      !!(employee as any).default ||
      !!((employee as any)._raw && (employee as any)._raw.default) ||
      (Array.isArray(employee.contacts) && employee.contacts.some((c: any) => !!c.isDefault));

		// compute display values here (use same helpers to ensure consistency)
		const displayName = getDisplayName(employee);
		const displayPosition = getDisplayPosition(employee);

		return (
			<div
				key={`${employee.contact_id || loadingKey}-${idx}`}
				className={styles.contactPointCard}
				style={{ /* ...existing styles... */ }}
			>
				<div className={styles.contactDetail} style={{ display:'flex', flexDirection:'column', justifyContent:'space-between', flex:1 }}>
 					{/* use computed display values */}
 					<div className={styles.contactNameLabel}>{displayName}</div>
 					<div className={styles.contactPositionLabel}>{displayPosition}</div>

          {/* Fallback show email / tel if contacts array empty */}
          {Array.isArray(employee.contacts) && employee.contacts.length > 0 ? (
            employee.contacts.map((contact, cidx) => {
              const cType = String((contact as any).contactType ?? (contact as any).type ?? (contact as any).contact_type ?? '').trim().toLowerCase();
              const cValue = String((contact as any).contactValue ?? (contact as any).value ?? (contact as any).contact_value ?? '').trim();
              const dataType = cType || (/@/.test(cValue || '') ? 'email' : 'telephone');
              return (
                <div key={cidx} className={styles.contactDetailMargin} data-type={dataType}>
                  <div>{cValue}</div>
                </div>
              );
            })
           ) : (
             <>
               {employee.email && (
                 <div className={styles.contactDetailMargin} data-type="email">
                   <div>{employee.email}</div>
                 </div>
               )}
               {employee.tel && (
                 <div className={styles.contactDetailMargin} data-type="telephone">
                   <div>{employee.tel}</div>
                 </div>
               )}
             </>
           )}

					{/* Actions row */}
					<div className={styles.cardActionsRow} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
						<div style={{ display:'flex', alignItems:'center', gap:12, flex:'1 1 auto' }}>
							{hasCaseManagerRole ? (
								isEmployeeDefault ? (
									// Yellow star badge (non-interactive) for the current default contact
									<div
										role="status"
										aria-label="Default contact"
										style={{
											display:'inline-flex',
											alignItems:'center',
											gap:8,
											background:'rgba(255,215,0,0.08)',
											border:'1px solid rgba(255,215,0,0.18)',
											color:'#b8860b',
											padding:'6px 10px',
											borderRadius:8,
											fontWeight:700
										}}
									>
										<span style={{ color:'#FFD700', fontSize:'1.15em', lineHeight:1 }}></span>
										<span style={{ fontSize:'0.95rem' }}>Default</span>
									</div>
								) : (
									// Show the blue Set Default button only when NO default exists in the subCompany
									!hasAnyDefault ? (
										<button
											type="button"
											className={styles.setDefaultButton}
											style={{ display:'inline-flex', alignItems:'center', gap:8 }}
											disabled={!!defaultLoadingMap[loadingKey]}
											onClick={async () => {
												await setDefaultForEmployee(employee, subCompany.id.toString(), loadingKey);
											}}
											title="Set as Default"
											aria-label={defaultLoadingMap[loadingKey] ? 'Setting default' : 'Set as Default'}
										>
											{defaultLoadingMap[loadingKey] ? (
												<span className={styles.setDefaultSpinner} aria-hidden="true" />
											) : (
												<>
													<span className={styles.setDefaultIcon} aria-hidden="true"></span>
													<span>Default</span>
												</>
											)}
										</button>
									) : (
										// When a default already exists elsewhere, render nothing (preserve layout)
										<div style={{ width: 0, height: 0, overflow: 'hidden' }} />
									)
								)
							) : (
								<div style={{ marginTop:8, opacity:0.7 }}>
									<span>Default (for Case_Manager)</span>
								</div>
							)}
						</div>

						{/* Right: delete button only (removed duplicate default badge on right to avoid two indicators) */}
						<div style={{ display:'flex', alignItems:'center', justifyContent:'flex-end', gap:8, flex:'0 0 auto' }}>
							{hasCaseManagerRole && (
								<button
									className={styles.deleteButton}
									title="Delete Contact Point"
									onClick={async (e: React.MouseEvent<HTMLButtonElement>) => {
										const btn = e.currentTarget;
										btn.classList.add(styles.deleteActive);
										const ok = window.confirm('Are you sure you want to delete this Contact Point?');
										if (!ok) { btn.classList.remove(styles.deleteActive); return; }
										try {
											const cid = String(employee.contact_id || '').trim();
										
											if (!cid) throw new Error('contact_id not found');
											const success = await deleteContactById(cid);
											if (!success) throw new Error('Delete failed');
											let refreshed = await fetchContactListByChildId(subCompany.id.toString()).catch(()=>[]);
											if (Array.isArray(refreshed) && refreshed.length > 0 && typeof (refreshed[0] as any).contact_id === 'undefined') {
												refreshed = normalizeContactList(refreshed);
											}
											const orderedAfter = reorderEmployees(refreshed);
											setContactPointsMap(prev => ({ ...(prev||{}), [subCompany.id.toString()]: orderedAfter }));
																					setCustomers(prev => (prev||[]).map(p => ({
												...p,
												subCompanies: (p.subCompanies||[]).map(sc =>
													String(sc.id) === String(subCompany.id)
														? { ...sc, employees: orderedAfter }
														: sc
												)
											})));
											displayAlert('Contact Point deleted successfully');
										} catch (err) {
											console.error(err);
											displayAlert('An error occurred while deleting the Contact Point');
										} finally {
											setTimeout(()=> btn.classList.remove(styles.deleteActive), 300);
										}
									}}
									aria-label="Delete contact point"
									style={{ padding:6, display:'inline-flex', alignItems:'center', justifyContent:'center' }}
								>
									<img src="/recycle-bin.png" alt="Delete Contact Point" />
								</button>
							)}
						</div>
          </div>
        </div>
 			</div>
		);
	});
};


// Ensure setDefaultForEmployee correctly updates the "default" field via API

const setDefaultForEmployee = async (employee: Employee, subCompanyId: string, loadingKey: string) => {
  if (!employee || !subCompanyId) {
    displayAlert('Missing data to set default contact');
    return;
   }

  setDefaultLoadingMap(prev => ({ ...prev, [loadingKey]: true }));

  try {
    // Use the exported helper that calls the backend "enable_contact" (GET) endpoint.
       // This avoids POST /set_default_contact which returns 405 on your backend.
    const res = await setDefaultContactEndpoint(String(employee.contact_id));

    if (res && res.success) {
      // Fetch authoritative contact list for the sub-company
      let updatedContacts: any[] = await fetchContactListByChildId(subCompanyId).catch(() => []);

      // If API helper returned a contact list shape directly, prefer it
      if ((!Array.isArray(updatedContacts) || updatedContacts.length === 0) && Array.isArray(res.contactList)) {
        updatedContacts = res.contactList;
      }
      if ((!Array.isArray(updatedContacts) || updatedContacts.length === 0) && res.raw) {
        // try sensible fallbacks inside raw response
        const raw = res.raw;
        if (Array.isArray(raw.contact_list)) updatedContacts = raw.contact_list;
        else if (Array.isArray(raw.contacts)) updatedContacts = raw.contacts;
        else if (Array.isArray(raw.data?.contact_list)) updatedContacts = raw.data.contact_list;
      }

      // Normalize any legacy shapes to Employee[]
      const normalizedContacts: Employee[] = Array.isArray(updatedContacts) && updatedContacts.length > 0 && typeof (updatedContacts[0] as any).contact_id === 'undefined'
        ? normalizeContactList(updatedContacts)
        : (Array.isArray(updatedContacts) ? (updatedContacts as Employee[]) : []);

      // Ensure ordering so the Default contact (if any) is first
      const orderedContacts = reorderEmployees(normalizedContacts || []);

      // Update UI state
      setContactPointsMap(prev => ({ ...(prev || {}), [subCompanyId]: orderedContacts }));
      setCustomers(prev => (prev || []).map(parent => ({
        ...parent,
        subCompanies: (parent.subCompanies || []).map(sc =>
          String(sc.id) === subCompanyId ? { ...sc, employees: orderedContacts } : sc
        ),
      })));

      displayAlert('Default set successfully');
    } else {
      // If backend didn't acknowledge, show message and attempt to refresh authoritative list anyway
      const refreshed = await fetchContactListByChildId(subCompanyId).catch(() => []);
      const normalized = Array.isArray(refreshed) && refreshed.length > 0 && typeof (refreshed[0] as any).contact_id === 'undefined'
        ? normalizeContactList(refreshed)
        : (Array.isArray(refreshed) ? refreshed as Employee[] : []);
      setContactPointsMap(prev => ({ ...(prev || {}), [subCompanyId]: reorderEmployees(normalized) }));
      setCustomers(prev => (prev || []).map(parent => ({
        ...parent,
        subCompanies: (parent.subCompanies || []).map(sc => String(sc.id) === subCompanyId ? { ...sc, employees: reorderEmployees(normalized) } : sc)
      })));
      displayAlert('Could not set default');
    }
  } catch (error) {
    console.error('Error setting default contact:', error);
    displayAlert('An error occurred while setting default');
  } finally {
    setDefaultLoadingMap(prev => {
      const copy = { ...prev };
      delete copy[loadingKey];
      return copy;
    });
  }
}

// --- à¸ªà¹ˆà¸§à¸™à¸Šà¹ˆà¸§à¸¢: helper à¸ªà¸³à¸«à¸£à¸±à¸šà¸ˆà¸±à¸”à¸à¸²à¸£ Contact Point (single clean implementation) ---
const handleNewEmployeeChange = (field: keyof Employee, value: any) => {
  setNewEmployee(prev => ({ ...prev, [field]: value }));
};

const addNewEmployeeContactField = () => {
  setNewEmployee(prev => {
    const contacts = [...(prev.contacts || [])];
    contacts.push({ contactType: '', contactValue: '', isDefault: contacts.length === 0 });
    if (contacts.length > 1 && contacts.some(c => c.isDefault)) {
      contacts[contacts.length - 1].isDefault = false;
    }
    return { ...prev, contacts };
  });
};

const removeNewEmployeeContactField = (index: number) => {
  setNewEmployee(prev => {
    const contacts = (prev.contacts || []).slice();
    const removedWasDefault = !!contacts[index]?.isDefault;
    contacts.splice(index, 1);
    if (removedWasDefault && contacts.length > 0) contacts[0].isDefault = true;
    if (contacts.length === 0) contacts.push({ contactType: '', contactValue: '', isDefault: true });
    return { ...prev, contacts };
  });
};

const handleNewEmployeeContactChange = (index: number, key: keyof Contact | string, value: any) => {
  setNewEmployee(prev => {
    const contacts = (prev.contacts || []).map((c, i) => {
      if (i !== index) return c;
      const updated = { ...c, [key]: value } as any;
      // normalize boolean keys if provided as 'is_default' etc.
      if (key === 'is_default' || key === 'isDefault') {
        updated.isDefault = !!value;
      }
      return updated;
    });

    // if a contact.isDefault was set true, ensure it's the only default for this employee
    const defaultIndex = contacts.findIndex(c => c.isDefault);
    if (defaultIndex >= 0) contacts.forEach((c) => c.isDefault = c === contacts[defaultIndex]);

    return { ...prev, contacts };
  });
};
// --- end helper block ---

// <-- INSERT: handleEmployeeFieldChange (update a field on an employee inside editingCustomer) -->
const handleEmployeeFieldChange = (empIndex: number, field: keyof Employee, value: any) => {
  setEditingCustomer(prev => {
    if (!prev) return prev;
    const employees: Employee[] = Array.isArray(prev.employees)
      ? prev.employees.map((emp: Employee, i: number) => (i === empIndex ? { ...emp, [field]: value } : emp))
      : []; // ensure array fallback
    return { ...prev, employees };
  });
};
// <-- end insert -->

  // <-- INSERT: handleEmployeeContactChange (update a contact entry on an employee inside editingCustomer) -->
const handleEmployeeContactChange = (empIndex: number, contactIndex: number, key: keyof Contact | string, value: any) => {
  setEditingCustomer(prev => {
    if (!prev) return prev;

    const employees: Employee[] = Array.isArray(prev.employees)
      ? prev.employees.map((emp: Employee, i: number) => {
          if (i !== empIndex) return emp;

          let contacts: Contact[] = Array.isArray(emp.contacts)
            ? emp.contacts.map((c: Contact, ci: number) => {
                if (ci !== contactIndex) return c;
                const updated: Contact = { ...c, [key]: value } as Contact;
                if (key === 'is_default' || key === 'isDefault') {
                  updated.isDefault = !!value;
                }
                return updated;
              })
            : [];

          const defaultIdx = contacts.findIndex((c: Contact) => !!c.isDefault);
          if (contacts.length > 0) {
            if (defaultIdx === -1) {
              // leave it (don't auto-assign across employees) â€” set first of this employee only if none set anywhere later
              contacts[0].isDefault = contacts[0].isDefault || false;
            } else {
              contacts = contacts.map((c: any, i: number) => ({ ...c, isDefault: i === defaultIdx }));
            }
          }

          return { ...emp, contacts } as Employee;
        })
      : []; // ensure array fallback

    return { ...prev, employees };
  });
};
// <-- end insert -->

  // <-- INSERT: helpers to add/remove contact rows for an employee inside editingCustomer -->
const removeContactFromEmployee = (empIndex: number, contactIndex: number) => {
  setEditingCustomer(prev => {
    if (!prev) return prev;
    const employees: Employee[] = (prev.employees || []).map((emp: Employee, i: number) => {
      if (i !== empIndex) return emp;
      const contacts: Contact[] = Array.isArray(emp.contacts)
        ? emp.contacts.filter((c: Contact, ci: number) => ci !== contactIndex)
        : [];
      const removedWasDefault = !!emp.contacts[contactIndex]?.isDefault;
      if (removedWasDefault && contacts.length > 0) contacts[0].isDefault = true;
      if (contacts.length === 0) contacts.push({ contactType: '', contactValue: '', isDefault: true } as Contact);
      return { ...emp, contacts } as Employee;
    });
    const updated = { ...prev, employees };
    const idStr = String(prev.id);
    setContactPointsMap(mp => ({ ...(mp || {}), [idStr]: reorderEmployees(employees) }));
    setCustomers(prevCust => (prevCust || []).map(p => ({
      ...p,
      subCompanies: (p.subCompanies || []).map(sc => String(sc.id) === idStr ? ({ ...sc, employees: reorderEmployees(employees) }) : sc)
    })));
    return updated;
  });
};

const addContactToEmployee = (empIndex: number) => {
  setEditingCustomer(prev => {
    if (!prev) return prev;

    const employees: Employee[] = (prev.employees || []).map((emp: Employee, i: number) => {
      if (i !== empIndex) return emp;

      const existing: Contact[] = Array.isArray(emp.contacts) ? (emp.contacts.slice() as Contact[]) : [];
      existing.push({ contactType: '', contactValue: '', isDefault: existing.length === 0 } as Contact);

      // Ensure single default inside this employee
      const defIdx = existing.findIndex(c => c.isDefault);
      if (defIdx >= 0) existing.forEach((c: any, i: number) => c.isDefault = i === defIdx);

      return { ...emp, contacts: existing } as Employee;
    });

    const updated = { ...prev, employees };

    // Sync into shared maps / customers for the currently editing child (best-effort)
    try {
      const idStr = String(prev.id);
      setContactPointsMap(mp => ({ ...(mp || {}), [idStr]: reorderEmployees(employees) }));
      setCustomers(prevCust => (prevCust || []).map(p => ({
        ...p,
        subCompanies: (p.subCompanies || []).map(sc =>
          String(sc.id) === idStr ? ({ ...sc, employees: reorderEmployees(employees) }) : sc
        )
      })));
    } catch (e) {
      console.warn('addContactToEmployee sync failed', e);
    }

    return updated;
  });
};
// <-- end insert -->

  // --- ADD/REPLACE: reorderEmployees helper (DO NOT append surname to displayed name) ---
  function reorderEmployees(input: any[] | Employee[] | undefined): Employee[] {
    const list = Array.isArray(input) ? input : [];
    const normalized = list.map((raw: any) => {
      const emp: any = { ...(raw || {}) };

      // ensure contacts is an array of Contact-like objects
      let contacts: any[] = Array.isArray(emp.contacts) ? emp.contacts.slice() : [];
      // Accept legacy top-level email/tel
      if (emp.email && !contacts.some(c => String(c.contactType).toLowerCase() === 'email' && c.contactValue)) {
        contacts.unshift({ contactType: 'email', contactValue: String(emp.email), isDefault: false });
      }
      if (emp.tel && !contacts.some(c => String(c.contactType).toLowerCase() === 'telephone' && c.contactValue)) {
        contacts.push({ contactType: 'telephone', contactValue: String(emp.tel), isDefault: false });
      }

      // normalize contact fields
      contacts = contacts.map((c: any) => ({
        contactType: String(c.contactType ?? c.type ?? c.contact_type ?? '').trim(),
        contactValue: String(c.contactValue ?? c.value ?? c.contact_value ?? c.content ?? '').trim(),
        isDefault: !!(c.isDefault ?? c.default ?? c.is_default),
      })).filter((c: any) => c.contactValue !== '');

      // compute display name / position (DO NOT concatenate surname)
      const rawName = String(emp.name ?? emp.fullname ?? emp.contact_name ?? '').trim();
      const surname = String(emp.surname ?? emp.lastName ?? emp.family ?? '').trim();
      // prefer rawName (do not append surname). If rawName contains surname at end, strip it.
      const displayName = stripSurnameIfPresent(rawName || (emp.fullname ? String(emp.fullname).trim() : ''), surname) || 'No Name';
      const displayPosition = String(emp.position ?? emp.job ?? emp.role ?? emp.contact_position ?? emp.title ?? '').trim() || 'Unknown Position';

      const out: Employee = {
        contact_id: String(emp.contact_id ?? emp.contactId ?? emp.id ?? '') || '',
        id: String(emp.id ?? emp.contact_id ?? emp.contactId ?? '') || '',
        name: displayName, // <-- name stored without surname for UI
        position: displayPosition,
        email: String(emp.email ?? contacts.find((c: any) => String(c.contactType).toLowerCase() === 'email')?.contactValue ?? '') ?? '',
        tel: String(emp.tel ?? contacts.find((c: any) => String(c.contactType).toLowerCase() === 'telephone')?.contactValue ?? '') ?? '',
        contacts: contacts as Contact[],
      };
      try { (out as any).surname = surname || undefined; } catch {}
      return out;
    });

    // dedupe by contact_id if present, otherwise by name|position
    const map = new Map<string, Employee>();
    for (const e of normalized) {
      const key = (e.contact_id && String(e.contact_id).trim()) || `${String(e.name).trim()}||${String(e.position).trim()}`;
      if (!map.has(key)) map.set(key, e);
      else {
        // merge missing contacts if duplicate
        const existing = map.get(key)!;
        existing.contacts = Array.from(
          new Map((existing.contacts || []).concat(e.contacts || []).map((c: any) => [String(c.contactType || '') + '||' + String(c.contactValue || ''), c])).values()
        );
        // ensure per-employee default preserved (keep one if exists)
        if (!existing.contacts.some((c: any) => !!c.isDefault) && existing.contacts.length > 0) existing.contacts[0].isDefault = true;
        map.set(key, existing);
      }
    }

    const result = Array.from(map.values());

    // --- ENFORCE: only one default across ALL employees in this subCompany ---
    // Find first employee that has any contact marked default
    let firstDefaultFound = false;
    for (let ei = 0; ei < result.length; ei++) {
      const emp = result[ei];
      if (!firstDefaultFound) {
        const defIdx = (emp.contacts || []).findIndex((c: any) => !!c.isDefault);
        if (defIdx >= 0) {
          // keep only that contact as default within this employee (already ensured), and mark that we've found the single default
          emp.contacts = (emp.contacts || []).map((c: any, i: number) => ({ ...c, isDefault: i === defIdx }));
          firstDefaultFound = true;
        } else {
          // no default in this employee ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â ensure all false
          emp.contacts = (emp.contacts || []).map((c: any) => ({ ...c, isDefault: false }));
        }
      } else {
        // after the first default has been found, unset all defaults in subsequent employees
        emp.contacts = (emp.contacts || []).map((c: any) => ({ ...c, isDefault: false }));
      }
    }
    // Note: if no employee had any isDefault=true, we intentionally do NOT auto-assign one here.

    // sort: employees with a default contact come first
    result.sort((a, b) => {
      const aDef = Array.isArray(a.contacts) && a.contacts.some(c => !!c.isDefault) ? 1 : 0;
      const bDef = Array.isArray(b.contacts) && b.contacts.some(c => !!c.isDefault) ? 1 : 0;
      return bDef - aDef;
    });

    return result;
  }
  // --- end replace ---

  // <-- INSERT: renderReviewRow helper (small reusable row renderer used in Review popup) -->
const renderReviewRow = (label: string, value: React.ReactNode) => (
  <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' }}>
    <div style={{ width: 110, fontWeight: 700, color: '#234' }}>{label}</div>
    <div style={{ flex: 1, color: '#111', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{value ?? '-'}</div>
  </div>
);

// <-- INSERT: submitAddContactPointToSubCompany (fix "Cannot find name 'submitAddContactPointToSubCompany'") -->
const submitAddContactPointToSubCompany = async (): Promise<void> => {
  if (!editingSubCompany) {
    displayAlert('No Sub-Company selected');
    return;
  }

  const empErrors = validateEmployee(newEmployee);
  setEmployeeErrors(empErrors);
  setHasSubmitted(true);
  if (Object.keys(empErrors).length > 0) {
    displayAlert('Please complete all required fields before submitting');
    return;
  }

  const childId = String(editingSubCompany.id);
  const contacts = buildContactsForCreate();
  if (!Array.isArray(contacts) || contacts.length === 0) {
    displayAlert('Please provide at least one contact method (email or telephone)');
    return;
  }

  try {
    const res = await handleAddContactPoint(childId, newEmployee.name || '', newEmployee.position || '', contacts, setContactPointsMap);
    if (!res || !res.success) {
      displayAlert('Unable to add Contact Point');
      return;
    }

    let updated: any[] = Array.isArray((res as any).contactPoints) ? (res as any).contactPoints : [];
    if (!Array.isArray(updated) || updated.length === 0) {
      updated = await fetchContactListWithRetry(childId, 6, 400).catch(() => []);
    }
    updated = Array.isArray(updated) ? updated : [];

    const normalized: Employee[] = (updated.length > 0 && typeof (updated[0] as any).contact_id === 'undefined')
      ? normalizeContactList(updated)
      : (updated as Employee[]);

    const ordered = reorderEmployees(normalized || []);

    setContactPointsMap(prev => ({ ...(prev || {}), [childId]: ordered }));
    setCustomers(prev => (prev || []).map(p => ({ ...p, subCompanies: (p.subCompanies || []).map(sc => (String(sc.id) === childId ? { ...sc, employees: ordered } : sc)) })));
    
    setExpandedCustomerId(childId);
    setShowSubCompanyPopup(false);
    setNewEmployee(initialEmployeeState);
    displayAlert('Contact Point added successfully');
  } catch (err) {
    console.error('submitAddContactPointToSubCompany error:', err);
    displayAlert('An error occurred while adding the Contact Point');
  }
};
// <-- end insert -->

  // <-- INSERT: helper to resolve a detail field preferring child, then grouped parent, then authoritative parent in customers[] -->
const resolveFieldValue = (field: string, subCompany: Customer, parentFromGroup?: Customer): string => {
  try {
    const aliases: Record<string, string[]> = {
      detail: ['detail', 'description', 'info', 'note', 'remark', 'customer_description', 'customer_note'],
      tax_id: ['tax_id', 'taxId', 'vat', 'registration_no', 'taxnumber'],
      addr: ['addr', 'address', 'address_line', 'address_line1'],
      postcode: ['postcode', 'post_code', 'zip', 'postal_code', 'pcode'],
      name: ['name', 'customer_name', 'company', 'customer'],
    };

    const keysToCheck = aliases[field] ?? [field];

    // 1) child value (try aliases)
    for (const k of keysToCheck) {
      const val = (subCompany as any)?.[k];
      if (val !== null && val !== undefined) {
        const s = String(val).trim();
        if (s !== '') return s;
      }
    }

    // 2) parent from grouped map (try aliases)
    if (parentFromGroup) {
      for (const k of keysToCheck) {
        const val = (parentFromGroup as any)[k];
        if (val !== null && val !== undefined) {
          const s = String(val).trim();
          if (s !== '') return s;
        }
      }
    }

    // 3) search authoritative customers for a parent that has that company name and non-empty alias for requested field
    const companyKey = String(subCompany.company || '').trim();
    if (companyKey && Array.isArray(customers)) {
      // find any parent record whose company matches and which has a non-empty alias for requested field
      for (const parent of customers) {
        if (String(parent.company || '').trim() !== companyKey) continue;
        for (const k of keysToCheck) {
          const val = (parent as any)[k];
          if (val !== null && val !== undefined) {
            const s = String(val).trim();
            if (s !== '') return s;
          }
        }
      }
    }

    // 4) final fallback: if subCompany has nested objects where value might exist, try stringifying small candidates
    for (const k of keysToCheck) {
      const candidate = (subCompany as any)[k];
      if (candidate && typeof candidate === 'object') {
        try {
          const text = JSON.stringify(candidate);
          if (text && text !== '{}' && text !== '[]') return text;
        } catch { /* ignore */ }
      }
    }
  } catch (err) {
    console.warn('resolveFieldValue error', err);
  }
  return '';
};
// <-- end insert -->

  // === à¸à¸²à¸£ render JSX ===
return (
<div className={styles.container}>
  <Navbar />
  {/* ensure main uses full width so right side is not blank due to CSS constraints */}
  <div className={styles.main} style={{ width: '100%', maxWidth: 'none', boxSizing: 'border-box' }}>
    {/* Header */}
    {/*à¸ªà¹ˆà¸§à¸™à¸«à¸±à¸§ */}
    <div className={styles.header} style={{ width: '100%', maxWidth: 'none' }}>
      <div className={styles.searchContainer}>
        <button className={styles.menuButton} title="Search" />
        <input type="text" placeholder="Search" className={styles.searchInput} />
        <button className={styles.searchButton} title="Search">
          <img src="/search.png" alt="Search" />
        </button>
      </div>
      <div className={styles.headerButtons}>
        <button type="button" className={styles.addButton} onClick={() => { console.log('Create button clicked'); openCreatePopup(); }} title="Create New Customer">
          <img src="/create-list.png" alt="create" />
        </button>
      </div>
    </div>

    {/* Customer List */}
    {/* à¸£à¸²à¸¢à¸à¸²à¸£à¸¥à¸¹à¸à¸„à¹‰à¸² */}
    <div className={styles.centerContent} style={{ width: '100%', maxWidth: 'none' }}>
      <div className={styles.customerListContainer} style={{ width: '100%', maxWidth: 'none' }}>
        <div className={styles.customerList}>
          {Object.keys(groupedCustomers).length > 0 ? (
            currentCompanyKeys
              // Sort company names (A-Z, à¸-à¸®)
              .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
              .map((companyKey, companyIndex) => {
                const group = groupedCustomers[companyKey];
                if (!group) return null; // à¸ªà¹ˆà¸§à¸™à¸à¸±à¸™ error
                const { parent, subCompanies } = group;
                // Sort subCompanies by name (A-Z, à¸-à¸®)
                const sortedSubCompanies = [...subCompanies].sort((a, b) =>
                  (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
                );
                return (
                  <div key={`${companyKey}-${companyIndex}`} className={styles.companyItem}>
                    {/* Company Name (bold) */}
                    <div className={styles.companyHeader}>
                      <strong className={styles.boldText}>
                        {parent?.company || companyKey || 'Unnamed Company'}
                      </strong>
                    </div>
                    {/* SubCompanies */}
                    {sortedSubCompanies.length > 0 ? (
                      <div className={styles.subCompaniesContainer}>
                        {sortedSubCompanies.map((subCompany, subIndex) => (
                          <div key={subCompany.id || `subCompany-${subIndex}`} className={styles.customerItem}>
                            {/* Sub Company name in box */}
                            <div className={styles.customerHeader}>
                              <span className={styles.subCompanyBox}>
                                {subCompany?.name || 'Unnamed Child'}
                              </span>
                              <div className={styles.actions}>
                                <button
                                  className={styles.editButton}
                                  title="Add Contact Point"
                                  onClick={() => {
                                    setEditingSubCompany(subCompany);
                                    setShowSubCompanyPopup(true);
                                  }}
                                >
                                  <img src="/user.png" alt="Add Contact Point" />
                                </button>
                                <button
                                  className={styles.editButton}
                                  title="Edit "
                                  onClick={() =>
                                    openEditCustomerPopup({
                                      ...subCompany,
                                      company: parent.company,
                                      subCompanies: [],
                                    })
                                  }
                                >
                                  <img src="/pen.png" alt="Edit" />
                                </button>
                                {hasCaseManagerRole && (
                                  <button
                                    className={styles.deleteButton}
                                    title="Delete"
                                    onClick={() => handleDeleteSubCompanyApi(subCompany.id)}
                                  >
                                    <img src="/recycle-bin.png" alt="Delete SubCompany" />
                                  </button>
                                )}
                                <button
                                  className={`${styles.expandButton} ${String(expandedCustomerId) === String(subCompany.id) ? styles.expanded : ''}`}
                                  title="View Details"
                                  onClick={() => toggleExpandCustomer(subCompany.id)}
                                >
                                  <img src="/arrow.png" alt="View" />
                                </button>
                              </div>
                            </div>

                            {String(expandedCustomerId) === String(subCompany.id) && (
                              <div className={styles.detailsContainer}>
                                <div className={styles.customerDetailsWrapper}>
                                  <div className={styles.detailItem}>
                                    <strong className={styles.detailLabel}>Details:</strong>
                                    <span>
                                      {(() => {
                                        const v = resolveFieldValue('detail', subCompany, parent);
                                        return v || 'No details available';
                                      })()}
                                    </span>
                                  </div>
                                  <div className={styles.detailItem}>
                                    <strong className={styles.detailLabel}>Tax Number:</strong>
                                    <span>
                                      {(() => {
                                        const v = resolveFieldValue('tax_id', subCompany, parent);
                                        return v || 'N/A';
                                      })()}
                                    </span>
                                  </div>
                                  <div className={styles.detailItem}>
                                    <strong className={styles.detailLabel}>Address:</strong>
                                    <span>
                                      {(() => {
                                        const v = resolveFieldValue('addr', subCompany, parent);
                                        return v || 'N/A';
                                      })()}
                                    </span>
                                  </div>
                                  <div className={styles.detailItem}>
                                    <strong className={styles.detailLabel}>Postcode:</strong>
                                    <span>
                                      {(() => {
                                        const v = resolveFieldValue('postcode', subCompany, parent);
                                        return v || 'N/A';
                                      })()}
                                    </span>
                                  </div>
                                </div>

                                <div className={styles.contactPointsContainer}>
  
  <div className={styles.contactPointsWrapper}>
    <button className={styles.arrowLeft} onClick={() => scrollContacts('left')}>
      <img src="/arrow_left.png" alt="Scroll Left" />
    </button>
    <div
      className={styles.contactPointsScroller}
      ref={scrollerRef}
      style={{
        width: '100%',
        maxWidth: 'none',
        // hide native scrollbars but keep element scrollable programmatically
        overflowX: 'hidden',
        overflowY: 'hidden',
        msOverflowStyle: 'none' as any,   // IE/Edge
        scrollbarWidth: 'none' as any,    // Firefox
         display: 'flex',           // arrange cards in a horizontal row
         gap: 12,                   // spacing between cards
         alignItems: 'flex-start',  // align cards to top of scroller
         justifyContent: 'flex-start', // make cards start from the left
         paddingLeft: 8,            // slight inset from left edge
       }}
    >
      {renderContactPoints(subCompany)}
    </div>
    <button className={styles.arrowRight} onClick={() => scrollContacts('right')}>
      <img src="/arrow_right.png" alt="Scroll Right" />
    </button>
  </div>
</div>

                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className={styles.noSubCompaniesMessage}>No Sub-Companies</div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className={styles.noCustomersMessage}>No customers found</div>
              )}
            </div>
          </div>
        </div>

        {/* Pagination Controls */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, margin: '18px 0' }}>
          <button
            onClick={handlePrevPage}
            disabled={currentPage === 1}
            aria-label="Previous page"
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #d6d6d6',
              background: currentPage === 1 ? '#f4f6f4' : '#fff',
              cursor: currentPage === 1 ? 'not-allowed' : 'pointer'
            }}
          >
            &lt; Prev
          </button>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div style={{ fontWeight: 700 }}>{`Page ${currentPage} / ${totalPages}`}</div>
            <div style={{ fontSize: 12, color: '#666' }}>{`${Object.keys(groupedCustomers).length} parent(s), ${companiesPerPage} per page`}</div>
          </div>

          <button
            onClick={handleNextPage}
            disabled={currentPage === totalPages}
            aria-label="Next page"
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #d6d6d6',
              background: currentPage === totalPages ? '#f4f6f4' : '#fff',
              cursor: currentPage === totalPages ? 'not-allowed' : 'pointer'
            }}
          >
            Next &gt;
          </button>
        </div>

        {/* Popups (à¸ªà¹ˆà¸§à¸™à¸«à¸±à¸§) */}
        {/* <ContactForm
          isOpen={showCreatePopup}
          onClose={() => setShowCreatePopup(false)}
          onSubmit={handleCreateCustomerProcess}
          customer={newCustomer}
          employee={newEmployee}
          onCustomerChange={setNewCustomer}
          onEmployeeChange={setNewEmployee}
          errors={customerErrors}
          setErrors={setCustomerErrors}
          hasSubmitted={hasSubmitted}
          setHasSubmitted={setHasSubmitted}
        /> */}
        {/* Create Customer popup (re-enabled) */}
        {showCreatePopup && (
          <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="create-customer-title">
            <div style={modalStyle} role="document" aria-describedby="create-customer-desc">
              <div style={headerStyle}>
                <h3 id="create-customer-title" style={titleStyle}>Create Customer / Sub-Company</h3>
                <button aria-label="Close" style={closeBtnStyle} onClick={() => setShowCreatePopup(false)}>X</button>
              </div>

              <div style={bodyStyle}>
                {/* changed: open review modal instead of directly creating */}
                <form onSubmit={(e) => { e.preventDefault(); setShowReviewPopup(true); }} aria-describedby="create-customer-desc">
                  <div id="create-customer-desc" style={{ display: 'none' }}>
                    Provide parent company, sub-company details and initial contact point.
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                    {/* Left column: Company / Sub-company */}
                    <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
                      <legend style={{ display: 'none' }}>Company details</legend>

                      <div style={{ marginBottom:  12 }}>
                        <label htmlFor="parent-company" style={labelStyle}>Parent Company</label>
                        <select id="parent-company" value={newCustomer.company} onChange={(e) => setNewCustomer(prev => ({ ...prev, company: e.target.value }))} style={inputStyle}>
                          <option value="">-- Select --</option>
                          {companies.map((c, i) => <option key={i} value={c}>{c}</option>)}
                          <option value="Add New Company">Add New Company</option>
                        </select>
                        {newCustomer.company === 'Add New Company' && (
                          <div style={{ marginTop: 8 }}>
                            <label htmlFor="create-new-company-name" style={labelStyle}>New company name</label>
                            <input id="create-new-company-name" placeholder="New company name" value={newCompanyName} onChange={e => setNewCompanyName(e.target.value)} style={inputStyle} />
                          </div>
                        )}
                      </div>

                      <div style={{ marginBottom: 12 }}>
                        <label htmlFor="create-subcompany-name" style={labelStyle}>Sub-Company Name</label>
                        <input id="create-subcompany-name" value={subCustomerName} onChange={e => setSubCustomerName(e.target.value)} placeholder="Sub company name" style={inputStyle} />
                      </div>

                      <div style={{ marginBottom: 12 }}>
                        <label htmlFor="create-detail" style={labelStyle}>Detail</label>
                        <input id="create-detail" value={newCustomer.detail} onChange={e => setNewCustomer(prev => ({ ...prev, detail: e.target.value }))} style={inputStyle} />
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                        <div>
                          <label htmlFor="create-tax-id" style={labelStyle}>Tax ID</label>
                          <input id="create-tax-id" value={newCustomer.tax_id} onChange={e => setNewCustomer(prev => ({ ...prev, tax_id: e.target.value }))} style={inputStyle} />
                        </div>
                        <div>
                          <label htmlFor="create-postcode" style={labelStyle}>Postcode</label>
                          <input id="create-postcode" value={newCustomer.postcode} onChange={e => setNewCustomer(prev => ({ ...prev, postcode: e.target.value }))} style={inputStyle} />
                        </div>
                      </div>


                      <div style={{ marginBottom: 12 }}>
                        <label htmlFor="create-address" style={labelStyle}>Address</label>
                        <input id="create-address" value={newCustomer.addr} onChange={e => setNewCustomer(prev => ({ ...prev, addr: e.target.value }))} style={inputStyle} />
                      </div>
                    </fieldset>

                    {/* Right column: Initial Contact Point */}
                    <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
                      <legend style={{ display: 'none' }}>Initial contact point</legend>

                      <div style={{ marginBottom: 8 }}>
                        <label htmlFor="create-contact-name" style={labelStyle}>Name</label>
                        <input id="create-contact-name" placeholder="Full name" value={newEmployee.name} onChange={e => handleNewEmployeeChange('name', e.target.value)} style={inputStyle} />
                      </div>

                      <div style={{ marginBottom: 8 }}>
                        <label htmlFor="create-contact-position" style={labelStyle}>Position</label>
                        <input id="create-contact-position" placeholder="Position / Role" value={newEmployee.position} onChange={e => handleNewEmployeeChange('position', e.target.value)} style={inputStyle} />
                      </div>

                      <div style={{ marginBottom: 8 }}>
                        <label htmlFor="create-contact-email" style={labelStyle}>Email</label>
                        <input id="create-contact-email" placeholder="example@company.com" value={newEmployee.email} onChange={e => handleNewEmployeeChange('email', e.target.value)} style={inputStyle} />
                      </div>

                      <div style={{ marginBottom: 12 }}>
                        <label htmlFor="create-contact-tel" style={labelStyle}>Tel</label>
                        <input id="create-contact-tel" value={newEmployee.tel} onChange={e => handleNewEmployeeChange('tel', e.target.value)} style={inputStyle} />
                      </div>

                      {/* Default checkbox: always checked (disabled) to ensure created contact is default */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                        <input
                          type="checkbox"
                          id="create-contact-default"
                          checked={!!newEmployeeDefault}
                          disabled
                          aria-label="Default contact point (always set)"
                        />
                        <label htmlFor="create-contact-default" style={{ margin: 0, color: '#234', fontWeight: 600 }}>Default</label>
                      </div>

                      {/* Additional contacts (keeps data shape) */}
                      {(newEmployee.contacts || []).map((c, i) => (
                        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                          <select
                            aria-label={`extra-contact-type-${i}`}
                            value={c.contactType || ''}
                            onChange={e => handleNewEmployeeContactChange(i, 'contactType', e.target.value)}
                            style={{ ...inputStyle, width: 140, padding: '6px 8px' }}
                          >
                            <option value="">Select</option>
                            <option value="email">Email</option>
                            <option value="telephone">Telephone</option>
                          </select>
                          <input
                            aria-label={`extra-contact-value-${i}`}
                            placeholder="value"
                            value={c.contactValue}
                            onChange={e => handleNewEmployeeContactChange(i, 'contactValue', e.target.value)}
                            style={{ ...inputStyle, flex: 1 }}
                          />
                          <button type="button" onClick={() => removeNewEmployeeContactField(i)} style={{ background: '#f5f5f5', border: '1px solid #ddd', borderRadius: 6, padding: '6px 8px', cursor: 'pointer' }}>Del</button>
                        </div>
                      ))}

                      <div style={{ marginTop: 6 }}>
                        <button type="button" onClick={addNewEmployeeContactField} style={{ background: 'transparent', border: 'none', color: modalGreen, cursor: 'pointer' }}>+ Add extra contact</button>
                      </div>
                    </fieldset>
                  </div>

                  {/* Footer actions */}
                  <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <button type="button" style={cancelBtnStyle} onClick={() => setShowCreatePopup(false)}>Cancel</button>
                    <button type="submit" style={okBtnStyle}>Create</button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}

       {/* Review Popup (shown before actual create) */}
      {showReviewPopup && (
        <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="review-title">
          <div style={{ ...modalStyle, width: 700 }} role="document">
            <div style={headerStyle}>
              <h3 id="review-title" style={titleStyle}>Review Information</h3>
              <button aria-label="Close review" style={closeBtnStyle} onClick={() => setShowReviewPopup(false)}>&times;</button>
            </div>
            <div style={{ ...bodyStyle, padding: 20 }}>
              <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 50%', minWidth: 260 }}>
                  <h4 style={{ marginTop: 0, marginBottom: 12 }}>Company</h4>
                  {renderReviewRow('Company:', newCustomer.company === 'Add New Company' ? newCompanyName : newCustomer.company)}
                  {renderReviewRow('Sub-Company:', subCustomerName)}
                  {newCustomer.detail && renderReviewRow('Detail:', newCustomer.detail)}
                  {renderReviewRow('Tax ID:', newCustomer.tax_id)}
                  {renderReviewRow('Address:', newCustomer.addr)}
                  {renderReviewRow('Postcode:', newCustomer.postcode)}
                </div>

                <div style={{ flex: '1 1 50%', minWidth: 260 }}>
                  <h4 style={{ marginTop: 0, marginBottom: 12 }}>Contact Point</h4>
                  {renderReviewRow('Name:', newEmployee.name)}
                  {renderReviewRow('Position:', newEmployee.position)}
                  <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 6, background: '#fff', border: '1px solid #e6f4ea' }}>
                    {(() => {
                      const list = buildContactsForCreate();
                      if (!list || list.length === 0) {
                        return <div style={{ color: '#666' }}>No contact methods provided</div>;
                      }
                      return (
                        <>
                          {list.map((m, mi) => (
                            <div key={mi} style={{ display: 'flex', gap: 12, marginBottom: 6 }}>
                              <div style={{ width: 90, fontWeight: 600, color: '#234' }}>{m.contactType || 'Type'}:</div>
                              <div style={{ flex: 1 }}>{m.contactValue || '-'}</div>
                            </div>
                          ))}
                          <div style={{ display: 'flex', gap: 12, marginTop: 6 }}>
                            <div style={{ width: 90, fontWeight: 700, color: '#234' }}>Default:</div>
                            <div>{newEmployeeDefault ? 'Yes' : 'No'}</div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>
            <div style={footerStyle}>
              <button style={cancelBtnStyle} onClick={() => { setShowReviewPopup(false); /* return to form */ }}>Edit</button>
              <button style={okBtnStyle} onClick={async () => {
                setHasSubmitted(true);
                const custErrors = validateCustomer(newCustomer);
                const empErrors = validateEmployee(newEmployee);
                setCustomerErrors(custErrors);
                setEmployeeErrors(empErrors);
                if (Object.keys(custErrors).length || Object.keys(empErrors).length) {
                  displayAlert('Please complete all required fields before submitting');
                  return;
                }
                try {
                  await handleCreateCustomerProcess();
                  setShowReviewPopup(false);
                  setShowCreatePopup(false);
                } catch (err) {
                  console.error('Create via review failed', err);
                  displayAlert('An error occurred while creating data');
                }
              }}>Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Modal (replaced old simple popup) */}
      {isAlertVisible && (
        <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="alert-title">
          <div style={{ ...modalStyle, width: 420 }}>
            <div style={headerStyle}>
              <h3 id="alert-title" style={titleStyle}>Notification</h3>
              <button aria-label="Close alert" style={closeBtnStyle} onClick={closeAlertPopup}>&times;</button>
            </div>
            <div style={bodyStyle}>
              <div style={{ padding: 8 }}>{alertMessage}</div>
              <div style={footerStyle}>
                <button style={okBtnStyle} onClick={closeAlertPopup} autoFocus>OK</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Contact Point Popup (improved layout) */}
      {showSubCompanyPopup && editingSubCompany && (
        <div className={styles.alertOverlay} role="dialog" aria-modal="true" aria-labelledby="add-contact-title">
          <div className={`${styles.alertBox} ${styles.contactModal}`} role="document">
            <div className={styles.alertHeader}>
              <h3 id="add-contact-title" className={styles.alertTitle}>Add Contact Point - {editingSubCompany.name}</h3>
              <button className={styles.alertCloseIcon} type="button" onClick={() => setShowSubCompanyPopup(false)} aria-label="Close">X</button>
            </div>

            <div className={styles.alertBody}>
              <form
                className={styles.modalForm}
                onSubmit={async (e) => { e.preventDefault(); await submitAddContactPointToSubCompany(); }}
              >
                <div className="full" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="contact-name">Name</label>
                  <input id="contact-name" className={styles.modalInput} aria-label="New contact name" type="text" value={newEmployee.name} onChange={e => handleNewEmployeeChange('name', e.target.value)} placeholder="Full name" />
                </div>


                <div>
                  <label htmlFor="contact-position">Position</label>
                  <input id="contact-position" className={styles.modalInput} aria-label="New contact position" type="text" value={newEmployee.position} onChange={e => handleNewEmployeeChange('position', e.target.value)} placeholder="Position" />
                </div>

                <div>
                  <label htmlFor="contact-email">Email</label>
                  <input id="contact-email" className={styles.modalInput} aria-label="New contact email" type="email" value={newEmployee.email} onChange={e => handleNewEmployeeChange('email', e.target.value)} placeholder="example@company.com" />
                </div>

                <div className="full" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="contact-tel">Telephone</label>
                  <input id="contact-tel" className={styles.modalInput} aria-label="New contact telephone" type="tel" value={newEmployee.tel} onChange={e => handleNewEmployeeChange('tel', e.target.value)} placeholder="0812345678" />
                </div>

                {/* Optional: show any validation messages */}
                {(employeeErrors && Object.keys(employeeErrors).length > 0) && (
                  <div style={{ gridColumn: '1 / -1', color: 'red', fontSize: '0.9rem' }}>
                    Please check the highlighted fields.
                  </div>
                )}
              </form>
            </div>

            <div className={styles.alertFooter}>
              <button type="button" className={styles.alertCancelButton} onClick={() => setShowSubCompanyPopup(false)}>Cancel</button>
              <button type="button" className={styles.alertOkButton} onClick={submitAddContactPointToSubCompany}>Add</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer / SubCompany Popup (remains after Add Contact popup) */}
      {showEditPopup && editingCustomer && (
        <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="edit-customer-title">
          <div style={{ ...modalStyle, width: 600 }}>
            <div style={headerStyle}>
              <h3 id="edit-customer-title" style={titleStyle}>Edit Customer / Sub-Company</h3>
              <button aria-label="Close" style={closeBtnStyle} onClick={() => { setShowEditPopup(false); setEditingCustomer(null); }}>X</button>
            </div>
            <div style={bodyStyle}>
              <form
                onSubmit={e => { e.preventDefault(); handleEditCustomerClick(); }}
              >
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                  {/* Left column: Customer fields */}
                  <div style={{ flex: '1 1 60%', minWidth: 260 }}>
                    <div style={{ marginBottom: 12 }}>
                      <label htmlFor="edit-company-name" style={labelStyle}>Company Name</label>
                      <input
                        id="edit-company-name"
                        value={editingCustomer.company}
                        onChange={e => setEditingCustomer(prev => prev ? { ...prev, company: e.target.value } : prev)}
                        style={inputStyle}
                        disabled
                      />
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label htmlFor="edit-subcompany-name" style={labelStyle}>Sub-Company Name</label>
                      <input
                        id="edit-subcompany-name"
                        value={editingCustomer.name}
                        onChange={e => setEditingCustomer(prev => prev ? { ...prev, name: e.target.value } : prev)}
                        style={inputStyle}
                      />
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label htmlFor="edit-detail" style={labelStyle}>Detail</label>
                      <input
                        id="edit-detail"
                        value={editingCustomer.detail}
                        onChange={e => setEditingCustomer(prev => prev ? { ...prev, detail: e.target.value } : prev)}
                        style={inputStyle}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
                      <div>
                        <label htmlFor="edit-tax-id" style={labelStyle}>Tax ID</label>
                        <input
                          id="edit-tax-id"
                          value={editingCustomer.tax_id}
                          onChange={e => setEditingCustomer(prev => prev ? { ...prev, tax_id: e.target.value } : prev)}
                          style={inputStyle}
                        />
                      </div>
                      <div>
                        <label htmlFor="edit-postcode" style={labelStyle}>Postcode</label>
                        <input
                          id="edit-postcode"
                          value={editingCustomer.postcode}
                          onChange={e => setEditingCustomer(prev => prev ? { ...prev, postcode: e.target.value } : prev)}
                          style={inputStyle}
                        />
                      </div>
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label htmlFor="edit-address" style={labelStyle}>Address</label>
                      <input
                        id="edit-address"
                        value={editingCustomer.addr}
                        onChange={e => setEditingCustomer(prev => prev ? { ...prev, addr: e.target.value } : prev)}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  {/* Right column: Contacts */}
                  <div style={{ flex: '1 1 38%', minWidth: 260 }}>
                    <h4 style={{ margin: '0 0 8px 0', color: '#234', fontSize: '0.95rem' }}>Contact Points</h4>
                    <div className={styles.editContactList}>
                      {(editingCustomer.employees || []).map((emp, ei) => (
                        <div key={emp.contact_id || emp.id || ei} className={styles.employeeBlock}>
                          <div className={styles.employeeHeader}>
                            <div>
                              <label htmlFor={`emp-name-${ei}`}>Employee</label>
                              <input
                                id={`emp-name-${ei}`}
                                className={styles.modalInput}
                                value={emp.name || ''}
                                onChange={e => handleEmployeeFieldChange(ei, 'name', e.target.value)}
                                disabled={!hasCaseManagerRole}
                                placeholder="Full name"
                              />
                            </div>
                            <div>
                              <label htmlFor={`emp-position-${ei}`}>Position</label>
                              <input
                                id={`emp-position-${ei}`}
                                className={styles.modalInput}
                                value={emp.position || ''}
                                onChange={e => handleEmployeeFieldChange(ei, 'position', e.target.value)}
                                disabled={!hasCaseManagerRole}
                                placeholder="Position"
                              />
                            </div>
                          </div>

                          <div className={styles.contactRows}>
                            {(emp.contacts || []).map((c: Contact, ci: number) => (
                              <div key={ci} className={styles.contactRow}>
                                <select
                                  id={`contact-type-${ei}-${ci}`}
                                  className={styles.contactType}
                                  value={c.contactType || ''}
                                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                                    handleEmployeeContactChange(ei, ci, 'contactType', e.target.value)
                                  }
                                >
                                  <option value="">Select</option>
                                  <option value="email">Email</option>
                                  <option value="telephone">Telephone</option>
                                </select>
                                <input
                                  id={`contact-value-${ei}-${ci}`}
                                  className={styles.contactValue}
                                  placeholder="Value"
                                 
                                  value={c.contactValue || ''}
                                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    handleEmployeeContactChange(ei, ci, 'contactValue', e.target.value)
                                  }
                                />
                                <button
                                  type="button"
                                  className={styles.ghostButton}
                                  onClick={() => removeContactFromEmployee(ei, ci)}
                                  aria-label={`Delete contact ${ei}-${ci}`}
                                >
                                  Del
                                </button>
                              </div>
                            ))}
                            <div className={styles.addContactCenter}>
                              <button type="button" className={styles.secondaryButton} onClick={() => addContactToEmployee(ei)} aria-label={`Add contact for employee ${ei}`}>+ Add Contact</button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </form>
            </div>

            <div className={`${styles.alertFooter} ${styles.editModalFooter}`}>
              <button
                type="button"
                className={styles.alertCancelButton}
                onClick={() => { setShowEditPopup(false); setEditingCustomer(null); }}
              >
                Cancel
              </button>
              <button
                type="button"

                className={styles.alertOkButton}
                onClick={handleEditCustomerClick}
                disabled={savingEdit}
              >
                {savingEdit ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  </div>
);
};

export default withAuth(CustomerComponent);
