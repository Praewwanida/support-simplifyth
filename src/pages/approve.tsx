import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/router';
import { CaseData as PageCaseData } from '../components/types';
import Navbar from '../components/navbar';
import styles from '../styles/approve.module.css';
import { CaseType } from '../components/types';
import { CaseDetails } from '../components/types';
import ReactModal from 'react-modal';
import withAuth from '../components/withAuth';
import {
  getCaseInfo,
  getCaseList,
  reopenCase,
  closeCase,
  pendingCase,
  requestForApproveCase,
  updateHwcCase,
  updateRrCase,
  updateRcaCase,
  updateImplementCase,
  rejectCase,
  getImage,
  API_BASE, // <-- added
} from '../utils/api';

interface CaseItem {
  id: string;
  subcompany: string;
  description: string;
  typeCase: string;
  status: string;
  opened_date: string;
  days_open: number;
}

export interface ModalCaseDataType {
  caseId?: string;
  _id?: string;
  typeCase?: string;
  case_type?: string;
  status?: string;
  openDate?: string;
  open_day?: string;
  opened_day?: number | string;     // <-- added fallback
  openedDay?: number | string;      // <-- added alternate
  companyName?: string;
  addr?: string;
  tax_id?: string;
  postcode?: string;
  contactName?: string;
  contactPosition?: string;
  contactPhone?: string;
  contactemail?: string;
  new_serial_number?: string;
  update_info?: string;
  response?: string;
  problem?: string;
  cause?: string;
  solution?: string;
  updated_remark?: string;
  subject?: string;
  hardwareModel?: string;
  hardware_model?: string;          // <-- added fallback
  serialNumber?: string;
  serial_number?: string;           // <-- added fallback
  symptom?: string;
  symtom?: string;                  // <-- accept misspelling from backend
  request?: string;
  remark?: string;
  assigned_engineer?: string;       // <-- added fallback
  assignedEngineer?: string;
  // allow any extra fields backend may include
  [key: string]: any;
}

const ApprovePage = () => {
  const router = useRouter();
  const [selectedType, setSelectedType] = useState("All");
  const [selectedCase, setSelectedCase] = useState<PageCaseData | undefined>(undefined);
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [newSerialNumber, setNewSerialNumber] = useState('');
  const [newSymptom, setNewSymptom] = useState('');
  const [remark, setRemark] = useState('');
  const [showAlert, setShowAlert] = useState(false);
  const [supportTeam, setSupportTeam] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isFromApprovePage, setIsFromApprovePage] = useState(false);
  const [cases, setCases] = useState<PageCaseData[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalCase, setModalCase] = useState<ModalCaseDataType | null>(null);
  const [modalImages, setModalImages] = useState<{ url: string; description?: string; image_for?: string }[]>([]);
  const [causeImages, setCauseImages] = useState<{ url: string; description?: string }[]>([]);
  const [solutionImages, setSolutionImages] = useState<{ url: string; description?: string }[]>([]);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [isFitToScreen, setIsFitToScreen] = useState<boolean>(true);
  // Pan/drag state for preview (pointer events)
  const [isPanning, setIsPanning] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

  const rejectInputRef = useRef<HTMLInputElement | null>(null);

  const resetPan = () => setPan({ x: 0, y: 0 });

  const onPointerDownPreview = (e: React.PointerEvent) => {
    if (previewZoom <= 1) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setIsPanning(true);
    lastPointer.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMovePreview = (e: React.PointerEvent) => {
    if (!isPanning || !lastPointer.current) return;
    const dx = e.clientX - lastPointer.current.x;
    const dy = e.clientY - lastPointer.current.y;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    setPan(p => ({ x: p.x + dx, y: p.y + dy }));
  };
  const onPointerUpPreview = (e: React.PointerEvent) => {
    try { (e.target as Element).releasePointerCapture?.(e.pointerId); } catch {}
    setIsPanning(false);
    lastPointer.current = null;
  };

  // normalize various backend image_for values to canonical keys used by UI
  const normalizeImageFor = (raw: any) => {
    if (!raw && raw !== 0) return '';
    const s = String(raw).trim().toLowerCase();
    if (!s) return '';
    if (s.includes('update') || s.includes('info')) return 'updateInfo';
    if (s.includes('resp') || s === 'response') return 'response';
    if (s.includes('problem') || s.includes('prob')) return 'problem';
    if (s.includes('cause')) return 'cause';
    if (s.includes('solution') || s.includes('solu')) return 'solution';
    return s;
  };

  // helper: derive a previewable URL from various image item shapes
  const buildImageUrlFromItem = (it: any): { url: string; description?: string; image_for?: string; _base64?: string; _mime?: string } | null => {
    if (!it) return null;

    // If item is a plain string, it may be:
    // - an absolute URL (https://...)
    // - a relative path (/get_image/...)
    // - a data:... URI
    // - a raw base64 payload (no data: prefix)
    if (typeof it === 'string' && it.trim()) {
      const s = it.trim();

      // already a data URI
      if (/^data:/i.test(s)) return { url: s, description: '', image_for: '' };

      // absolute URL
      if (/^https?:\/\//i.test(s)) return { url: s, description: '', image_for: '' };

      // relative path to get_image on FastAPI host
      if (s.startsWith('/get_image/') || s.includes('/get_image/')) {
        const path = s.startsWith('/') ? s : '/' + s;
        const abs = `${API_BASE}${path}`;
        return { url: abs, description: '', image_for: '' };
      }

      // Heuristic: if looks like raw base64 (long, only base64 chars), wrap with data:...;base64,
      const cleaned = s.replace(/\s+/g, '');
      const base64Like = cleaned.length > 100 && /^[A-Za-z0-9+/=._-]+$/.test(cleaned);
      if (base64Like) {
        // guess mime from prefix bytes
        let mime = 'image/png';
        if (cleaned.startsWith('iVBOR')) mime = 'image/png';
        else if (cleaned.startsWith('/9j/')) mime = 'image/jpeg';
        else if (cleaned.startsWith('R0lG')) mime = 'image/gif';
        const dataUrl = `data:${mime};base64,${cleaned}`;
        return { url: dataUrl, description: '', image_for: '', _base64: cleaned, _mime: mime };
      }

      // fallback: treat as path relative to API_BASE
      if (!/^\/|https?:\/\//i.test(s)) {
        // e.g. "get_image/123" -> prefix API_BASE
        if (s.includes('get_image')) return { url: `${API_BASE}/${s.replace(/^\/+/, '')}`, description: '', image_for: '' };
      }

      // otherwise return as-is (might be a CDN token etc.)
      return { url: s, description: '', image_for: '' };
    }

    // normalise potential image_for key
    const rawImageFor = (it.image_for ?? it.imageFor ?? it.type ?? it.category ?? it.image_for_type ?? '') as string;
    const image_for = normalizeImageFor(rawImageFor);

    // If contains full URL properties
    const url = it.url ?? it.path ?? it.fileUrl ?? it.file_path ?? null;
    if (url && typeof url === 'string' && String(url).trim()) {
      let u = String(url).trim();
      // convert relative get_image to absolute
      if (!/^https?:\/\//i.test(u) && u.includes('/get_image/')) {
        u = `${API_BASE}${u.startsWith('/') ? u : '/' + u}`;
      }
      return { url: u, description: it.description ?? it.caption ?? '', image_for };
    }

    // If backend returned base64 content with mime_type / content fields
    // Also accept several common property names and nested shapes
    const contentCandidate = it.content ?? it.base64 ?? it.data?.content ?? it.data?.base64 ?? null;
    if (contentCandidate) {
      try {
        let contentStr = String(contentCandidate || '');
        // remove whitespace/newlines
        contentStr = contentStr.replace(/\s+/g, '');
        // if already a full data URI, extract mime + payload
        const dataMatch = contentStr.match(/^data:([^;]+);base64,(.+)$/i);
        let mime = it.mime_type ?? it.mimeType ?? it.mimetype ?? '';
        if (dataMatch) {
          mime = mime || dataMatch[1];
          contentStr = dataMatch[2];
        }
        // fix URL-safe base64 variants
        contentStr = contentStr.replace(/-/g, '+').replace(/_/g, '/');
        // ensure padding
        while (contentStr.length % 4 !== 0) contentStr += '=';
        // quick heuristic for mime when missing
        if (!mime) {
          if (contentStr.startsWith('iVBOR')) mime = 'image/png';
          else if (contentStr.startsWith('/9j/')) mime = 'image/jpeg';
          else if (contentStr.startsWith('R0lG')) mime = 'image/gif';
          else mime = 'image/png';
        }
        const dataUrl = `data:${mime};base64,${contentStr}`;
        // helpful debug
        console.debug('buildImageUrlFromItem -> created data URL (len):', dataUrl.length, 'for image_for:', image_for);
        return { url: dataUrl, description: it.description ?? it.caption ?? '', image_for, _base64: contentStr, _mime: mime };
      } catch (e) {
        console.warn('buildImageUrlFromItem: failed to build data url for item', e);
      }
    }

    // Some backends return object with data.url
    if (it.data && (it.data.url || it.data.path)) {
      const u = it.data.url ?? it.data.path;
      if (u) {
        let uu = String(u);
        if (!/^https?:\/\//i.test(uu) && uu.includes('/get_image/')) uu = `${API_BASE}${uu.startsWith('/') ? uu : '/' + uu}`;
        return { url: uu, description: it.description ?? '', image_for };
      }
    }

    return null;
  };

  // track created object URLs so we can revoke them on modal close/unmount
  const objectUrlsRef = useRef<string[]>([]);

  // helper to convert base64 -> Blob (sync)
  const base64ToBlob = (base64: string, mime = 'application/octet-stream') => {
    try {
      const byteChars = atob(base64);
      const byteNumbers = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNumbers[i] = byteChars.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      return new Blob([byteArray], { type: mime });
    } catch (e) {
      console.warn('base64ToBlob failed', e);
      return null;
    }
  };

  // fallback: fetch url as blob and return object URL
  const fetchUrlToObjectUrl = async (url: string) => {
    try {
      const resp = await fetch(url, { mode: 'cors' });
      if (!resp.ok) throw new Error('fetch failed ' + resp.status);
      const blob = await resp.blob();
      const obj = URL.createObjectURL(blob);
      objectUrlsRef.current.push(obj);
      return obj;
    } catch (e) {
      console.warn('fetchUrlToObjectUrl failed for', url, e);
      return null;
    }
  };

  // onError handler for thumbnail <img> elements: try blob/objectURL fallback if base64 payload is available or fetchable
  const handleThumbError = async (ev: React.SyntheticEvent<HTMLImageElement>, imgEntry: any) => {
    try {
      const el = ev.currentTarget;
      if ((el as any).__triedBlob) return;
      // try base64 first
      const b64 = imgEntry._base64 || imgEntry.base64 || null;
      const mime = imgEntry._mime || imgEntry.mime || 'image/png';
      if (b64) {
        const blob = base64ToBlob(b64, mime);
        if (blob) {
          const objUrl = URL.createObjectURL(blob);
          objectUrlsRef.current.push(objUrl);
          (el as any).__triedBlob = true;
          el.src = objUrl;
          return;
        }
      }
      // then try fetching the original url as blob (use normalized url if present)
      const candidateUrl = imgEntry.url;
      if (candidateUrl && !candidateUrl.startsWith('data:')) {
        const obj = await fetchUrlToObjectUrl(candidateUrl);
        if (obj) {
          (el as any).__triedBlob = true;
          el.src = obj;
          return;
        }
      }
      console.warn('Image failed to load and no fallback available for', imgEntry);
    } catch (e) {
      console.warn('handleThumbError fallback failed', e);
    }
  };

  // preview img onError fallback
  const handlePreviewError = async (ev: React.SyntheticEvent<HTMLImageElement>) => {
    try {
      const el = ev.currentTarget;
      const current = el.src;
      if ((el as any).__triedPreviewBlob) return;
      (el as any).__triedPreviewBlob = true;
      if (current && !current.startsWith('data:')) {
        const obj = await fetchUrlToObjectUrl(current);
        if (obj) {
          setPreviewImage(obj);
        }
      }
    } catch (e) { console.warn('handlePreviewError failed', e); }
  };

  // revoke any object URLs when closing modal or on unmount
  const revokeObjectUrls = () => {
    try {
      (objectUrlsRef.current || []).forEach(u => { try { URL.revokeObjectURL(u); } catch {} });
    } finally {
      objectUrlsRef.current = [];
    }
  };

  useEffect(() => {
    return () => { revokeObjectUrls(); };
  }, []);

  // Group modalImages by canonical image_for produced by buildImageUrlFromItem
  const groupedModalImages = useMemo(() => {
    const groups: Record<string, any[]> = {};
    (modalImages || []).forEach(img => {
      const key = String(img.image_for || '').trim() || 'other';
      groups[key] = groups[key] || [];
      // keep full entry (so we can access _base64/_mime later)
      groups[key].push(img);
    });
    return groups;
  }, [modalImages]);

  // NEW: return images for a requested canonical key.
  // Fallbacks: match by description or url content if image_for was not provided by backend.
  const getImagesForKey = (key?: string) => {
    const wish = String(key || '').trim().toLowerCase();
    const byKey = (wish && groupedModalImages[wish]) ? groupedModalImages[wish].slice() : [];
    // also include images that have no image_for but whose description/url includes the key word
    const fallbacks = (modalImages || []).filter(img => {
      const imgFor = String(img.image_for || '').trim().toLowerCase();
      if (imgFor) return false; // already accounted by group
      const desc = String(img.description || '').toLowerCase();
      const u = String(img.url || '').toLowerCase();
      if (!wish) return false;
      return desc.includes(wish) || u.includes(wish) || u.includes(`/get_image/${wish}`) || u.includes(wish);
    });
    // dedupe by url
    const map = new Map<string, any>();
    for (const it of [...byKey, ...fallbacks]) {
      if (it && it.url && !map.has(it.url)) map.set(it.url, it);
    }
    return Array.from(map.values());
  };

  // helper: normalize various API list shapes into an array
  const normalizeList = (raw: any): any[] => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (Array.isArray(raw.data)) return raw.data;
    if (Array.isArray(raw.content)) return raw.content;
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.results)) return raw.results;
    // some backends wrap case list under caseDetails or cases
    if (Array.isArray(raw.caseDetails)) return raw.caseDetails;
    if (Array.isArray(raw.cases)) return raw.cases;
    // fallback: attempt to find first array property
    for (const k of Object.keys(raw)) {
      if (Array.isArray((raw as any)[k])) return (raw as any)[k];
    }
    console.debug('normalizeList: unexpected list shape', raw);
    return [];
  };

  // helper: flatten nested caseDetails (or data.caseDetails) into top-level object
  const flattenCase = (item: any) => {
    if (!item || typeof item !== 'object') return item;
    // prefer existing top-level props but promote nested ones if missing
    const nested = item.caseDetails ?? item.case_details ?? item.data?.caseDetails ?? item.data?.case_details ?? null;
    // also read customer/contact nested buckets (common API shape)
    const cust = item.data?.customerDetails ?? item.customerDetails ?? item.customer_details ?? null;
    const contact = item.data?.contactPointDetails ?? item.contactPointDetails ?? item.contact_point_details ?? null;

    // if no nested caseDetails and no customers, return original (but still allow contact/customer promotion below)
    if ((!nested || typeof nested !== 'object') && !cust && !contact) return item;

    // base merge: nested (preferred), then item (metadata)
    const merged: any = { ...(nested || {}), ...(item || {}) };

    // promote canonical fields with fallbacks
    merged.typeCase = (nested?.typeCase ?? nested?.case_type) ?? item.typeCase ?? item.case_type ?? merged.typeCase;
    merged.status = nested?.status ?? item.status ?? merged.status;
    merged.subject = nested?.subject ?? item.subject ?? merged.subject;
    merged.symptom = (nested?.symptom ?? nested?.symtom) ?? item.symptom ?? merged.symptom;
    merged.serialNumber = nested?.serial_number ?? nested?.serialNumber ?? item.serialNumber ?? item.serial_number ?? merged.serialNumber;

    // promote customer details into predictable top-level keys used by the UI
    if (cust && typeof cust === 'object') {
      merged.companyName = merged.companyName ?? cust.customer_name ?? cust.companyName ?? cust.name ?? '';
      merged.addr = merged.addr ?? cust.address ?? cust.details ?? '';
      merged.tax_id = merged.tax_id ?? cust.taxNumber ?? cust.tax_id ?? '';
      merged.postcode = merged.postcode ?? cust.postalCode ?? cust.postcode ?? '';
      // also provide legacy keys some UI code might check
      merged.customerDetails = merged.customerDetails ?? cust;
    }

    // promote contact point details
    if (contact && typeof contact === 'object') {
      merged.contactName = merged.contactName ?? contact.contactName ?? contact.name ?? contact.contact_name ?? '';
      merged.contactPosition = merged.contactPosition ?? contact.contactPosition ?? contact.position ?? '';
      merged.contactPhone = merged.contactPhone ?? contact.contactPhone ?? contact.phone ?? contact.tel ?? '';
      merged.contactemail = merged.contactemail ?? contact.contactemail ?? contact.email ?? '';
      merged.contactPointDetails = merged.contactPointDetails ?? contact;
    }

    return merged;
  };

  // fetch cases that are in "approving" status
  const fetchCasesFromAPIUtil = useCallback(async () => {
    try {
      const raw = await getCaseList({ status: 'approving', queryPerPage: 200 });
      // normalize then flatten nested caseDetails so UI finds status/type/subject reliably
      const list = normalizeList(raw).map(flattenCase);
      // optionally filter by selectedType if not "All"
      const filtered = list.filter((c:any) =>
        selectedType === 'All' ? true : (String(c.typeCase || c.case_type || c.caseType || '').toUpperCase() === String(selectedType).toUpperCase())
      );
      setCases(filtered as any[]);
      setShowAlert(false);
    } catch (err) {
      console.error('fetchCasesFromAPIUtil error:', err);
      setCases([]);
    }
  }, [selectedType, setCases, setShowAlert]);

  useEffect(() => { fetchCasesFromAPIUtil(); }, [fetchCasesFromAPIUtil]);

  const handleTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedType(e.target.value);
  };

  const getStatusClass = (status: string) => {
    const s = String(status || '').toLowerCase();
    if (s === 'approving') return styles.statusApproving;
    if (s === 'pending' || s === '') return styles.statusPending;
    return '';
  };

  const goToCaseDetails = (caseId: string) => {
    router.push(`/case-details/${caseId}`);
  };

  const openCaseModalHandler = async (caseItem: PageCaseData) => {
    try {
      setIsLoading(true);
      // try to resolve caseId from various fields
      const caseId = String(caseItem.caseId ?? (caseItem as any)._id ?? (caseItem as any).case_id ?? '').trim();
      if (!caseId) {
        // fallback: open basic modal with provided caseItem
        setModalCase(flattenCase(caseItem) as any);
        setModalOpen(true);
        return;
      }
      const detail = await getCaseInfo(caseId);
      // unify modal payload (keep any fallback to caseItem)
      // merge and flatten nested caseDetails from detail (and preserve caseItem metadata)
      const mergedRaw = { ...(caseItem as any), ...(detail || {}) };
      const merged = flattenCase(mergedRaw);
      setModalCase(merged);
      setModalOpen(true);

      // Build images from merged payload (look in many candidate arrays)
       const imgsMap = new Map<string, { url: string; description?: string; image_for?: string }>();
       const candidateArraysAny = [
         merged?.images, merged?.attachments, merged?.case_images, merged?.files, merged?.content,
         merged?.data?.images, detail?.images, detail?.attachments, detail?.case_images, detail?.data?.images, detail?.content,
         merged?.update_info_images, merged?.response_images, merged?.cause_images, merged?.solution_images
       ];
       for (const arr of candidateArraysAny) {
         if (!Array.isArray(arr)) continue;
         for (const it of arr) {
           const entry = buildImageUrlFromItem(it);
           if (!entry || !entry.url) continue;
           // dedupe by url
           if (!imgsMap.has(entry.url)) imgsMap.set(entry.url, entry);
         }
       }
 
      // Also fetch via API helper (safe) and merge results (dedup)
      try {
        const apiImgs = await fetchImagesForCase(caseId);
        for (const entry of apiImgs) {
          if (!entry || !entry.url) continue;
          if (!imgsMap.has(entry.url)) imgsMap.set(entry.url, entry);
        }
      } catch (e) { /* ignore */ }
 
       const imgs = Array.from(imgsMap.values());
       setModalImages(imgs);
       setCauseImages(imgs.filter(i => (i.image_for || '').toLowerCase().includes('cause')));
       // fixed syntax here (was missing parentheses in original)
      setSolutionImages(imgs.filter(i => (i.image_for || '').toLowerCase().includes('solution')));
    } catch (err) {
      console.error('openCaseModalHandler error:', err);
      // fallback: open with minimal info
      setModalCase(caseItem as any);
      setModalOpen(true);
    } finally {
      setIsLoading(false);
    }
  };

  // ADD: closeCaseModal helper (was missing) - used by modal close and redirects
  const closeCaseModal = () => {
    setModalOpen(false);
    revokeObjectUrls();
  };

  const processCaseApproval = useCallback(async (
    modalCaseData: ModalCaseDataType | null,
    setModalOpen: (open: boolean) => void,
    setModalCase: (caseData: ModalCaseDataType | null) => void,
    setModalImages: (images: { url: string; description?: string; image_for?: string }[]) => void,
    setIsLoading: (loading: boolean) => void,
    router: any,
    selectedType: string | undefined // Allow undefined
  ) => {
    if (!modalCaseData) return;

    const caseId = modalCaseData.caseId || modalCaseData._id;
    setIsLoading(true);

    try {
      // Close the case (set status closed) and then navigate to scoring page
      const res = await closeCase(String(caseId));
      console.log('closeCase result:', res);
      setModalOpen(false);
      setModalCase(null);
      setModalImages([]);
      // refresh list
      fetchCasesFromAPIUtil();
      // navigate to scoring page
      try { router.push('/scoring'); } catch { /* ignore navigation errors */ }
    } catch (error) {
      console.error('Error during case approval:', error);
      alert('Error during case approval: ' + error);
    } finally {
      setIsLoading(false);
    }
  }, [fetchCasesFromAPIUtil, selectedType, router]);

  const filteredCases = cases.filter((caseItem) => {
        if (selectedType === "All") {
            return true;
        } else {
            return caseItem.typeCase === selectedType;
        }
    });

  const handleRequestApproval = async () => {
    const caseId = modalCase?.caseId || modalCase?._id || (modalCase as any)?.case_id;
    if (!caseId) { alert('Case ID is missing.'); return; }
    try { 
      await requestForApproveCase(String(caseId));
      alert('Approval requested successfully!');
      // refresh list & close modal
      fetchCasesFromAPIUtil();
      closeCaseModal();
    } catch (error) {
      console.error('requestForApproveCase failed:', error);
      alert('Failed to request approval.');
    }
  };

  // Prevent background scrolling when modal is open
	useEffect(() => {
		if (typeof document === 'undefined') return;
		const prev = document.body.style.overflow;
		document.body.style.overflow = modalOpen ? 'hidden' : prev;
		return () => {
			document.body.style.overflow = prev || '';
		};
	}, [modalOpen]);

  // focus reject input when it becomes visible
  useEffect(() => {
    if (showRejectInput) {
      // small timeout to ensure element is present in DOM
      setTimeout(() => {
        try { rejectInputRef.current?.focus(); } catch { /* ignore */ }
      }, 50);
    }
  }, [showRejectInput]);

  // reset preview zoom/mode whenever a new image is opened
  useEffect(() => {
    // when previewImage changes, reset zoom and fit-to-screen to defaults
    setPreviewZoom(1);
    setIsFitToScreen(true);
  }, [previewImage]);

  // keyboard shortcuts for preview modal: Esc, +, -, 0
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!previewImage) return;
      if (e.key === 'Escape') {
        setPreviewImage(null);
        return;
      }
      if (e.key === '+' || e.key === '=') {
        setPreviewZoom(z => Math.min(3, +(Math.round((z + 0.25) * 100) / 100).toFixed(2)));
        return;
      }
      if (e.key === '-') {
        setPreviewZoom(z => Math.max(0.25, +(Math.round((z - 0.25) * 100) / 100).toFixed(2)));
        return;
      }
      if (e.key === '0') {
        setPreviewZoom(1);
        setIsFitToScreen(true);
        return;
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewImage]);

  // Add small date helpers used in Overview
  const formatDate = (d?: string | null) => {
    if (!d) return '-';
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString();
  };

  const daysSince = (d?: string | null) => {
    if (!d) return '-';
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return '-';
    const msPerDay = 24 * 60 * 60 * 1000;
    return Math.floor((Date.now() - date.getTime()) / msPerDay);
  };

  // Helper: safely get nested value by path (e.g. "customer.contact.name" or ["customer","contact","name"])
  const getNested = (obj: any, path: string | string[]) => {
    if (!obj) return undefined;
    const parts = Array.isArray(path) ? path : String(path).split('.');
    let cur: any = obj;
    for (const p of parts) {
      if (cur == null) return undefined;
      // if current is array and p is numeric index string
      if (Array.isArray(cur) && /^\d+$/.test(String(p))) {
        cur = cur[Number(p)];
      } else {
        cur = cur[p];
      }
    }
    return cur;
  };

  // New: resolve a reasonable display value for a case list row from many possible keys/paths
  const resolveRowField = (item: any, candidates: Array<string | string[]>, fallback = '-') => {
    if (!item) return fallback;
    for (const cand of candidates) {
      try {
        const val = getNested(item, cand as any);
        if (val !== undefined && val !== null) {
          if (typeof val === 'string') {
            const s = val.trim();
            if (s.length) return s;
          } else if (typeof val === 'number') {
            return String(val);
          } else if (Array.isArray(val) && val.length > 0) {
            // prefer first non-empty string element
            for (const e of val) {
              if (typeof e === 'string' && e.trim()) return e.trim();
              if (e && (e.name || e.fullname)) return String(e.name ?? e.fullname);
            }
          } else if (typeof val === 'object') {
            if (val.name || val.company || val.customer_name) return String(val.name ?? val.company ?? val.customer_name);
            try { return JSON.stringify(val); } catch {}
          }
        }
      } catch (e) { /* ignore invalid path */ }
    }
    return fallback;
  };

  // New: resolve field values from the current modalCase (used by modal UI / contact resolver)
  const resolveModalField = (candidates: Array<string | string[]>, fallback = '-') => {
    if (!modalCase) return fallback;
    for (const cand of candidates) {
      try {
        const val = getNested(modalCase, cand as any);
        if (val !== undefined && val !== null) {
          if (typeof val === 'string') {
            const s = val.trim();
            if (s.length) return s;
          } else if (typeof val === 'number') {
            return String(val);
          } else if (Array.isArray(val) && val.length > 0) {
            for (const e of val) {
              if (typeof e === 'string' && e.trim()) return e.trim();
              if (e && (e.name || e.fullname)) return String(e.name ?? e.fullname);
            }
          } else if (typeof val === 'object') {
            if (val.name || val.company || val.customer_name) return String(val.name ?? val.company ?? val.customer_name);
            try { return JSON.stringify(val); } catch {}
          }
        }
      } catch (e) { /* ignore invalid path */ }
    }
    return fallback;
  };

  // Convenience resolver for contact details (name/phone/email/position)
  const resolveContactField = (type: 'name' | 'phone' | 'email' | 'position') => {
    if (!modalCase) return '-';
    const map: Record<string, Array<string | string[]>> = {
      name: [
        'contactName',
        'contact_name',
        'contact.name',
        'contact.fullname',
        'customer.contactName',
        'customer.contact_name',
        'assigned_engineer_name',
        'assignedEngineer',
        'assigned_engineer',
        ['employees', '0', 'name'],
        ['employees', '0', 'fullname'],
      ],
      phone: [
        'contactPhone',
        'contact_phone',
        'contact_tel',
        'contact.tel',
        'tel',
        'phone',
        'customer.tel',
        'customer.phone',
        ['employees', '0', 'tel'],
        ['employees', '0', 'phone'],
      ],
      email: [
        'contactemail',
        'contact_email',
        'email',
        'customer.email',
        ['employees', '0', 'email'],
      ],
      position: [
        'contactPosition',
        'position',
        'contact.position',
        'customer.position',
        ['employees', '0', 'position'],
        ['employees', '0', 'job'],
      ],
    };
    return resolveModalField(map[type], '-');
  };

  const [lastRejectPayload, setLastRejectPayload] = useState<any>(null);
  const [lastRejectResponse, setLastRejectResponse] = useState<any>(null);

  // add shared sleep helper used in various places below
  const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

  // NEW: robust wrapper to call getImage(caseId) and normalize various response shapes
  const fetchImagesForCase = async (caseId: string): Promise<{ url: string; description?: string; image_for?: string; _base64?: string; _mime?: string }[]> => {
    if (!caseId) return [];
    try {
      const raw: any = await getImage(caseId).catch(() => null);
      console.debug('fetchImagesForCase raw response:', raw);
      if (!raw) return [];

      let arr: any[] = [];
      if (Array.isArray(raw)) {
        arr = raw;
      } else if (typeof raw === 'string') {
        const s = raw.trim();
        // try to parse JSON string that might wrap content
        try {
          const parsed = JSON.parse(s);
          if (Array.isArray(parsed)) arr = parsed;
          else if (Array.isArray(parsed.content)) arr = parsed.content;
          else arr = [s];
        } catch {
          arr = [s];
        }
      } else if (raw && typeof raw === 'object') {
        if (Array.isArray(raw.content)) arr = raw.content;
        else if (Array.isArray(raw.data)) arr = raw.data;
        else if (Array.isArray(raw.images)) arr = raw.images;
        else {
          // fallback: take the first array property found
          for (const k of Object.keys(raw)) {
            if (Array.isArray((raw as any)[k])) { arr = (raw as any)[k]; break; }
          }
        }
      }

      const out = new Map<string, any>();
      for (const it of arr || []) {
        const entry = buildImageUrlFromItem(it);
        if (!entry || !entry.url) continue;
        if (!out.has(entry.url)) out.set(entry.url, entry);
      }
      return Array.from(out.values());
    } catch (err) {
      console.warn('fetchImagesForCase failed:', err);
      return [];
    }
  };

  // helper: sanitize display values (treat null/undefined/placeholder tokens as "no value")
  const sanitizeDisplay = (v: any, fallback = '-') => {
    try {
      if (v === null || v === undefined) return fallback;
      let s = typeof v === 'string' ? v : String(v);
      s = s.replace(/\r?\n+/g, ' ').trim();
      if (!s) return fallback;
      // filter common placeholder tokens the backend sometimes returns
      if (/^<.*>$/.test(s)) return fallback;               // "<string>" etc
      if (/^(null|none|undefined|n\/a|na|no personinfo)$/i.test(s)) return fallback;
      // strip excessive whitespace
      s = s.replace(/\s+/g, ' ').trim();
      return s.length ? s : fallback;
    } catch (e) {
      return fallback;
    }
  };

  return (
    <div className={styles.container}>
      <Navbar />
      <div className={styles.content}>
        <h1 className={styles.h1}>Approve Cases</h1>
        <div className={styles.filterSection}>
          <div>
            <label htmlFor="typeCase">Type Case :</label>
            <select
              id="typeCase"
              name="typeCase"
              className={styles.select}
              value={selectedType}
              onChange={handleTypeChange}
            >
              <option value="All">All Types</option>
              <option value="RR">RR</option>
              <option value="RCA">RCA</option>
            </select>
          </div>
        </div>
        <div className={styles.tableSection}>
          <table>
            <thead>
              <tr>
                <th>Case ID</th>
                <th>Company</th>
                <th>Subject</th>
                <th>Type Case</th>
                <th>Status</th>
                <th>Open Date</th>
                <th>Days</th>
              </tr>
            </thead>
            <tbody>
              {filteredCases.length > 0 ?
                filteredCases.map((caseItem: PageCaseData, index: number) => {
                  // try to find raw status from many possible backend keys (including nested objects)
                  const statusCandidates = [
                    'status','case_status','state','caseStatus','workflow_status','status_text','case_status_text',
                    'data.status','caseDetails.status','case_details.status','attributes.status','workflow.state',
                    'meta.status','case.status','payload.status'
                  ];
                  let rawStatus: any = '';
                  for (const cand of statusCandidates) {
                    const v = getNested(caseItem, cand);
                    if (v !== undefined && v !== null && String(v).trim().length) { rawStatus = v; break; }
                  }
                  // final fallback to any top-level status-like props
                  if (!rawStatus && (caseItem as any).status) rawStatus = (caseItem as any).status;
                  const statusNormalized = (rawStatus === null || rawStatus === undefined) ? '' : String(rawStatus).trim().toLowerCase();
  
                   // display label (uppercase) or fallback '-' and apply CSS class by normalized status
                   const statusLabel = statusNormalized ? statusNormalized.toUpperCase() : '-';
  
                   return (
                   <tr
                     key={index}
                     onClick={() => openCaseModalHandler(caseItem)}
                     className={styles.clickableRow}
                   >
                     <td>{caseItem.caseId || (caseItem as any)._id}</td>
                     <td>{resolveRowField(caseItem, ['companyName','company','customer_name','customer.name','customer.company','company'])}</td>
                     <td>{resolveRowField(caseItem, ['subject','description','title','issue'])}</td>
                     <td>{String(resolveRowField(caseItem, ['typeCase','case_type','type','caseType'], '-')).toUpperCase()}</td>
                     <td className={getStatusClass(statusNormalized)}>{statusLabel}</td>
                     <td>{resolveRowField(caseItem, ['openDate','opened_date','open_date','createdAt','created_at','open_day'])}</td>
                     <td>{resolveRowField(caseItem, ['days','opened_day','open_day','days_open','days_opened'], '-')}</td>
                   </tr>
                 )})
                :
                <tr>
                  <td colSpan={7}>No cases found for the selected filter.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>
      <ReactModal
        isOpen={modalOpen}
        onRequestClose={closeCaseModal}
        contentLabel="Case Details"
        ariaHideApp={false}
        className={styles.caseModal}
        overlayClassName={styles.caseModalOverlay}
      >
        {modalOpen && (
          <span
            onClick={closeCaseModal}
            className={styles.closeModalBtn}
            aria-label="Close"
            tabIndex={0}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') closeCaseModal();
            }}
          >
            &times;
          </span>
        )}
        {modalCase && (
          <div
            className={styles.caseModalContent}
            // เพิ่ม padding ภายใน modal เพื่อให้เนื้อหาห่างจากกรอบด้านนอก
            style={{ padding: '22px 28px' }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                // เพิ่มช่องว่างด้านล่างของ header เพื่อให้แยกจากข้อมูลด้านล่าง
                paddingBottom: 12,
                // borderBottom: '1px solid rgba(0,0,0,0.04)'  <-- removed to eliminate the thin line
              }}
            >
              <h2 className={styles.caseModalTitle} style={{ margin: 0 }}>Case Details</h2>
              <div
                aria-hidden="true"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 10,
                  background: '#f5f5f5',
                  padding: '6px 12px',
                  borderRadius: 20,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
                  fontSize: 14,
                  color: '#222',
                  whiteSpace: 'nowrap',
                }}
                title={`Assigned: ${modalCase?.assigned_engineer || modalCase?.assignedEngineer || '-'}`}
              >
                <span style={{ fontWeight: 600, color: '#333' }}>Assigned</span>
                <span style={{ padding: '2px 8px', background: '#fff', borderRadius: 12, fontWeight: 700, color: '#2e7d32' }}>
                  {modalCase?.assigned_engineer || modalCase?.assignedEngineer || '-'}
                </span>
              </div>
            </div>

            <div className={styles.modalGrid} style={{ marginTop: 16 }}>
              {/* Customer/Contact on the left */}
              <section className={styles.customerCard}>
                <h4 className={styles.cardTitle}>Customer / Contact</h4>
                <div className={styles.kv}><span className={styles.kvKey}>Company</span><span className={styles.kvVal}>{resolveModalField(['companyName','company','customer_name','customer.name','customer.company','companyName','customer'])}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Address</span><span className={styles.kvVal}>{resolveModalField(['addr','address','customer.addr','customer.address','location'])}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Tax ID</span><span className={styles.kvVal}>{resolveModalField(['tax_id','vat','customer.tax_id'])}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Postcode</span><span className={styles.kvVal}>{resolveModalField(['postcode','post_code','zip','customer.postcode'])}</span></div>
                 <hr className={styles.cardSep}/>
                <div className={styles.kv}><span className={styles.kvKey}>Contact</span><span className={styles.kvVal}>{resolveContactField('name')}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Position</span><span className={styles.kvVal}>{resolveContactField('position')}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Phone</span><span className={styles.kvVal}>{resolveContactField('phone')}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Email</span><span className={styles.kvVal}>{resolveContactField('email')}</span></div>
              </section>

              {/* Overview on the right */}
              <section className={styles.overviewCard}>
                <h4 className={styles.cardTitle}>Overview</h4>

                {/* Add requested fields */}
                <div className={styles.kv}><span className={styles.kvKey}>Case ID</span><span className={styles.kvVal}>{modalCase.caseId || modalCase._id}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Case Type</span><span className={styles.kvVal}>{String(modalCase.typeCase || modalCase.case_type || '-').toUpperCase()}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Status</span><span className={styles.kvVal}>{modalCase.status || '-'}</span></div>

                <div className={styles.kv}><span className={styles.kvKey}>Subject</span><span className={styles.kvVal}>{sanitizeDisplay(modalCase.subject)}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Hardware Model</span><span className={styles.kvVal}>{sanitizeDisplay(modalCase.hardwareModel ?? modalCase.hardware_model)}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Serial No.</span><span className={styles.kvVal}>{sanitizeDisplay(modalCase.serialNumber ?? modalCase.serial_number)}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Symptom</span><span className={styles.kvVal}>{sanitizeDisplay(modalCase.symptom ?? modalCase.symtom)}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Remark</span><span className={styles.kvVal}>{sanitizeDisplay(modalCase.remark)}</span></div>

                

                <div className={styles.kv}><span className={styles.kvKey}>Reject</span>
                  <span className={styles.kvVal}>
                    { sanitizeDisplay(modalCase.updated_remark ?? (modalCase as any).reject_reason ?? modalCase.remark) }
                  </span>
                </div>

                <div className={styles.kv}><span className={styles.kvKey}>Open Date</span><span className={styles.kvVal}>{modalCase.openDate || modalCase.open_day || modalCase.opened_day || modalCase.openedDay || '-'}</span></div>
                <div className={styles.kv}><span className={styles.kvKey}>Opened Day</span><span className={styles.kvVal}>{modalCase.opened_day ?? modalCase.open_day ?? modalCase.days ?? '-'}</span></div>

                <hr className={styles.cardSep}/>
                {/* (duplicates removed) */}
              </section>
            </div>

            <h3 className={styles.caseModalSubTitle}>Update Case Information</h3>
            <div className={styles.updateGrid}>
              {(() => {
                const t = String((modalCase.typeCase || modalCase.case_type || '').toUpperCase() || '').toUpperCase();
                type Row = { label: string; value: any; image_for?: string };
                let rows: Row[] = [];

                if (t === 'HWC') {
                  rows = [
                    { label: 'New Serial Number', value: modalCase.new_serial_number || '-', image_for: '' },
                    { label: 'Update Info', value: modalCase.update_info || '-', image_for: 'updateInfo' },
                  ];
                } else if (t === 'RR') {
                  rows = [
                    { label: 'Request', value: modalCase.request || '-', image_for: '' },
                    { label: 'Response', value: modalCase.response || '-', image_for: 'response' },
                  ];
                } else {
                 // For RCA/IMPLEMENT show only Cause and Solution (remove Problem)
                 rows = [
                    { label: 'Cause', value: modalCase.cause || '-', image_for: 'cause' },
                    { label: 'Solution', value: modalCase.solution || '-', image_for: 'solution' },
                  ];
                }

                rows.push({ label: 'Updated Remark', value: modalCase.updated_remark ?? '-', image_for: '' });

                return rows.map((r, i) => (
                   <div key={i} className={styles.updateCard}>
                     <div className={styles.updateLabel}>{r.label}</div>
                     <div className={styles.updateValue}>{sanitizeDisplay(r.value)}</div>
                     {/* render images for this row: prefer explicit image_for, fall back to matching by label/description/url */}
                     {(() => {
                       const imgsForRow = getImagesForKey(r.image_for || r.label);
                       if (!imgsForRow || imgsForRow.length === 0) return null;
                       return (
                         <div className={styles.imageGrid} style={{ marginTop: 8 }}>
                           {imgsForRow.map((img: any, idx: number) => (
                             <div
                               key={idx}
                               className={styles.imageThumb}
                               onClick={() => setPreviewImage(img.url)}
                               role="button"
                               tabIndex={0}
                             >
                               <img
                                 src={img.url}
                                 alt={img.description || ''}
                                 className={styles.image}
                                 crossOrigin="anonymous"
                                 onError={(e) => handleThumbError(e, img)}
                               />
                               <div className={styles.imageDesc}>{img.description || ''}</div>
                             </div>
                           ))}
                         </div>
                       );
                     })()}
                   </div>
                 ));
              })()}
            </div>

            <div className={styles.caseModalBtnGroup}>
              <button className={styles.approveBtn} onClick={() => processCaseApproval(modalCase, setModalOpen, setModalCase, setModalImages, setIsLoading, router, selectedType)}>Approve</button>
              <button className={styles.rejectBtn} onClick={() => { if (modalCase) setShowRejectInput(true); }}>Reject</button>
            </div>

            {showRejectInput && modalCase && (
              <div className={styles.rejectSection}>
                <div className={styles.rejectTitle}>Reason for Reject</div>
                <input
                  ref={rejectInputRef}
                  type="text"
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder="Please specify a reason for rejection (so the engineer can fix it)"
                  className={styles.rejectInput}
                  aria-required="true"
                />
                <div className={styles.rejectBtnGroup}>
                  <button className={styles.confirmRejectBtn} onClick={async () => {
                    if (!modalCase) return;
                    if (!rejectReason.trim()) { alert("Please enter a reason for rejection."); return; }
                    const caseId = modalCase.caseId || modalCase._id || '';
                    if (!caseId) { alert("Case ID is missing."); return; }

                    // preferred payload shape for /reject
                    const payload = { case_id: caseId, rejected_reason: rejectReason };
                    try { setLastRejectPayload(payload); } catch {}

                    try {
                      // persist reject text locally BEFORE calling API so other tabs/pages update immediately
                      try {
                        if (typeof window !== 'undefined') {
                          const idsToWrite = [
                            String(modalCase?.caseId || '').trim(),
                            String(modalCase?._id || '').trim(),
                            String((modalCase as any)?.case_id || '').trim(),
                            String(caseId || '').trim()
                          ].filter(s => s && s.length > 0);
                          idsToWrite.forEach(id => {
                            try { localStorage.setItem(`rejected_${id}`, String(rejectReason || '')); } catch {}
                          });
                          try { window.dispatchEvent(new Event('casesUpdated')); } catch {}
                          try { window.dispatchEvent(new Event('myCaseUpdated')); } catch {}
                        }
                      } catch (e) { /* ignore storage errors */ }

                      // 1) call /reject endpoint
                      const rc = await rejectCase({ case_id: caseId, rejected_reason: rejectReason }).catch(err => err || null);
                      setLastRejectResponse(rc);

                      // basic success detection
                      const isSuccess = !!(rc && (rc.success === true || String(rc.message ?? '').toLowerCase().includes('success') || String(rc.status ?? '').toLowerCase() === 'ok'));

                      // fallback POST if needed (unchanged logic)
                      if (!isSuccess) {
                        try {
                          const fallbackBody = { case_id: caseId, rejected_reason: rejectReason };
                          const resp = await fetch(`${API_BASE}/reject`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                            body: JSON.stringify(fallbackBody),
                          }).catch(() => null);
                          const parsed = resp ? await (resp.json().catch(() => null)) : null;
                          setLastRejectResponse(parsed ?? resp);
                          const fbOk = !!(parsed && (parsed.success === true || String(parsed.message ?? '').toLowerCase().includes('success')));
                          if (!fbOk) {
                            alert('Reject failed: server did not accept the payload. See console / debug area.');
                            return;
                          }
                        } catch (fbErr) {
                          console.warn('Fallback reject POST failed', fbErr);
                          alert('Reject failed: network or server error. See console for details.');
                          return;
                        }
                      }

                      // 2) call reopenCase with reason to ensure backend marks case reopened
                      // Call reopenCase with caseId string (utils/api expects single string)
                      let reopenRes = null;
                      try {
                        reopenRes = await reopenCase(String(caseId)).catch(() => null);
                        console.debug('reopenCase result:', reopenRes);
                      } catch (e) {
                        console.warn('reopenCase call failed:', e);
                        reopenRes = null;
                      }

                      // update modalCase in-memory immediately so modal shows the reason and reopen status
                      try {
                        setModalCase(prev => prev ? ({ ...prev, updated_remark: String(rejectReason), remark: String(rejectReason), reject_reason: String(rejectReason), status: 'reopen' }) : prev);
                        setCases(prev => Array.isArray(prev) ? prev.map(c => ((c.caseId || (c as any)._id || '').toString() === String(caseId)) ? ({ ...c, updated_remark: String(rejectReason), rejectReason: String(rejectReason), status: 'reopen' }) : c) : prev);
                      } catch (e) { /* ignore */ }

                      // poll server briefly for authoritative status (best-effort)
                      const pollCaseStatus = async (tries = 6, delayMs = 700) => {
                        for (let i = 0; i < tries; i++) {
                          try {
                            const info = await getCaseInfo(caseId).catch(() => null);
                            if (info) {
                              const serverStatus = String(info.status ?? info.case_status ?? info.workflow_status ?? '').toLowerCase();
                              if (serverStatus && (serverStatus.includes('reopen') || serverStatus.includes('open') || serverStatus.includes('reopened'))) {
                                return info;
                              }
                              if (serverStatus) return info;
                            }
                          } catch (e) { /* ignore */ }
                          await sleep(delayMs);
                        }
                        return null;
                      };

                      const serverInfo = await pollCaseStatus(6, 700);

                      if (serverInfo) {
                        try {
                          const updatedFlat = flattenCase(serverInfo);
                          setModalCase(prev => ({ ...(prev || {}), ...(updatedFlat || {}) }));
                          setCases(prev => Array.isArray(prev) ? prev.map(c => {
                            const idMatch = ((c.caseId || (c as any)._id || '').toString() === String(caseId));
                            return idMatch ? ({ ...c, ...(updatedFlat || {}) }) : c;
                          }) : prev);
                        } catch (e) { /* ignore */ }
                      } else {
                        // ensure client shows reopened
                        setModalCase(prev => prev ? ({ ...prev, status: 'reopen', updated_remark: String(rejectReason) }) : prev);
                        setCases(prev => Array.isArray(prev) ? prev.map(c => {
                          const idMatch = ((c.caseId || (c as any)._id || '').toString() === String(caseId));
                          return idMatch ? ({ ...c, status: 'reopen', updated_remark: String(rejectReason) }) : c;
                        }) : prev);
                      }

                      // notify other tabs/pages
                      try { localStorage.setItem('casesUpdatedAt', String(Date.now())); } catch {}
                      try { window.dispatchEvent(new Event('casesUpdated')); } catch {}
                      try { window.dispatchEvent(new Event('myCaseUpdated')); } catch {}

                      setShowAlert(true);

                      // short delay then navigate user to My Case list with reopen status
                      setTimeout(async () => {
                        setShowAlert(false);
                        closeCaseModal();
                        fetchCasesFromAPIUtil();
                        try { localStorage.setItem('casesUpdatedAt', String(Date.now())); } catch {}
                        try { window.dispatchEvent(new Event('casesUpdated')); } catch {}
                        try { window.dispatchEvent(new Event('myCaseUpdated')); } catch {}
                        try {
                          const sidFromStorage = typeof window !== 'undefined'
                            ? (sessionStorage.getItem('sid') || localStorage.getItem('sid') || '')
                            : '';
                          await sleep(700);
                          router.replace({
                            pathname: '/my_case',
                            query: { status: 'reopen', sid: sidFromStorage || undefined, reject_reason: rejectReason || undefined, t: Date.now() }
                          });
                        } catch (e) { /* ignore redirect errors */ }
                        setRejectReason('');
                        setShowRejectInput(false);
                      }, 600);

                      return;
                    } catch (err) {
                      console.error('Reject flow failed:', err);
                      alert('An error occurred while rejecting the case. Please try again.');
                    }
                  }}>Confirm Reject</button>
                   
                  
                  <button className={styles.cancelRejectBtn} onClick={() => setShowRejectInput(false)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}
      </ReactModal>
      {previewImage && (
        <ReactModal
          isOpen={!!previewImage}
          onRequestClose={() => setPreviewImage(null)}
          shouldCloseOnOverlayClick={true}
          contentLabel="Image Preview"
          ariaHideApp={false}
          style={{
            overlay: { zIndex: 22000, backgroundColor: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(3px)' },
            content: { zIndex: 22001, inset: 0, border: 'none', background: 'transparent', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }
          }}
          className={styles.imagePreviewModal}
          overlayClassName={styles.imagePreviewOverlay}
        >
          <div style={{ width: '100%', maxWidth: 1400, maxHeight: '100%', padding: 20, boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Toolbar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <button aria-label="Zoom out" onClick={() => { setPreviewZoom(z => Math.max(0.25, +(Math.round((z - 0.25) * 100) / 100).toFixed(2))); }} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}>−</button>
                <button aria-label="Fit" onClick={() => { setPreviewZoom(1); resetPan(); setIsFitToScreen(true); }} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}>Fit</button>
                <button aria-label="Zoom in" onClick={() => { setPreviewZoom(z => Math.min(3, +(Math.round((z + 0.25) * 100) / 100).toFixed(2))); }} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.06)', color: '#fff', cursor: 'pointer' }}>+</button>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <a href={previewImage} download style={{ color: '#fff', textDecoration: 'none', padding: '8px 10px', borderRadius: 8, background: 'rgba(255,255,255,0.04)' }}>Download</a>
                <button aria-label="Close preview" onClick={() => setPreviewImage(null)} style={{ padding: '8px 12px', borderRadius: 8, border: 'none', background: '#e74c3c', color: '#fff', cursor: 'pointer' }}>Close</button>
              </div>
            </div>

            {/* Image stage: center + pan support */}
            <div
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 10, background: 'rgba(0,0,0,0.45)', position: 'relative' }}
            >
              <div
                onPointerDown={onPointerDownPreview}
                onPointerMove={onPointerMovePreview}
                onPointerUp={onPointerUpPreview}
                onPointerCancel={onPointerUpPreview}
                onPointerLeave={onPointerUpPreview}
                style={{
                  cursor: previewZoom > 1 ? (isPanning ? 'grabbing' : 'grab') : 'auto',
                  touchAction: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '100%',
                  height: '100%',
                  userSelect: 'none',
                }}
              >
                <img
                  src={previewImage}
                  alt="Preview"
                  draggable={false}
                  crossOrigin="anonymous"
                  onError={handlePreviewError}
                  onDoubleClick={() => { setIsFitToScreen(prev => !prev); if (!isFitToScreen) { setPreviewZoom(1); resetPan(); } }}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${previewZoom})`,
                    transition: isPanning ? 'none' : 'transform 160ms ease',
                    maxWidth: isFitToScreen ? '90%' : 'none',
                    maxHeight: isFitToScreen ? '82vh' : 'none',
                    boxShadow: '0 18px 40px rgba(0,0,0,0.6)',
                    borderRadius: 8,
                    display: 'block',
                    margin: '0 auto',
                    background: '#fff'
                  }}
                />
              </div>
            </div>

            {/* hint line */}
            <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.75)', fontSize: 13 }}>
              Tip: Double-click to toggle fit. Use + / - keys to zoom. Drag to pan when zoomed.
            </div>
          </div>
        </ReactModal>
      )}
    </div>
  );
};
 
export default withAuth(ApprovePage);
