import React, { useState, useEffect, useCallback } from 'react';
import withAuth from '../components/withAuth';
import Navbar from '../components/navbar';
import styles from '../styles/scoringpage.module.css';
import * as api from '../utils/api';

// --- API wrapper helpers (try utils/api exports first, then fallback to HTTP)
const apiBase = 'https://fastapi.simplifyth.com:8083';

const getCaseListForScoring = async (payload?: any) => {
  try {
    const m = api as any;
    // prefer utils/api implementation but ensure we DO NOT send SID fields
    const base = payload ?? { status: 'closed', queryPerPage: 200 };
    // strip common sid fields if present to avoid accidental owner-filtering
    const sanitized: any = { ...base };
    delete sanitized.object_id;
    delete sanitized.object_sid;
    delete sanitized.objectSid;
    delete sanitized.case_owner_sid;
    delete sanitized.sid;
    if (typeof m.getCaseList === 'function') return await m.getCaseList(sanitized);
    if (typeof m.get_case_list === 'function') return await m.get_case_list(sanitized);
    if (typeof m.getCaseListForScoring === 'function') return await m.getCaseListForScoring(sanitized);
  } catch (e) { console.warn('api.getCaseList* threw', e); }
  try {
    // use same sanitized payload for the direct fetch fallback
    const fetchPayload = payload ?? { status: 'closed', queryPerPage: 200 };
    const sanitizedFetch: any = { ...fetchPayload };
    delete sanitizedFetch.object_id;
    delete sanitizedFetch.object_sid;
    delete sanitizedFetch.objectSid;
    delete sanitizedFetch.case_owner_sid;
    delete sanitizedFetch.sid;
    const res = await fetch(`${apiBase}/get_case_list`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sanitizedFetch) });
    return await res.json().catch(() => null);
  } catch { return null; }
};

const getCaseInfoRaw = async (caseId: string) => {
  try {
    const m = api as any;
    if (typeof m.getCaseInfo === 'function') return await m.getCaseInfo(caseId);
    if (typeof m.getCaseInfoRaw === 'function') return await m.getCaseInfoRaw(caseId);
    if (typeof m.get_case_info === 'function') return await m.get_case_info(caseId);
  } catch (e) { console.warn('api.getCaseInfo* threw', e); }
  try {
    const res = await fetch(`${apiBase}/get_case_info/${encodeURIComponent(caseId)}`);
    return await res.json().catch(() => null);
  } catch { return null; }
};

const getImages = async (caseId: string) => {
  try {
    const m = api as any;
    let res: any = null;
    if (typeof m.getImage === 'function') res = await m.getImage(caseId);
    else if (typeof m.getImages === 'function') res = await m.getImages(caseId);
    else if (typeof m.get_image === 'function') res = await m.get_image(caseId);

    // normalize many shapes into an array
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.content)) return res.content;
    if (Array.isArray(res.data?.content)) return res.data.content;
    if (Array.isArray(res.images)) return res.images;
    if (Array.isArray(res.data?.images)) return res.data.images;
    // sometimes API returns an object representing a single image
    if (res && typeof res === 'object') {
      // if object has properties resembling an image, wrap it
      if ('content' in res || 'url' in res || 'image_for' in res || 'image_url' in res || 'path' in res || 'file_path' in res) {
        return [res];
      }
    }
    return [];
  } catch (e) {
    console.warn('api.getImage* threw', e);
  }
  try {
    const res = await fetch(`${apiBase}/get_images/${encodeURIComponent(caseId)}`);
    const json = await res.json().catch(() => null);
    if (!json) return [];
    if (Array.isArray(json)) return json;
    if (Array.isArray(json.content)) return json.content;
    if (Array.isArray(json.data?.content)) return json.data.content;
    if (Array.isArray(json.images)) return json.images;
    if (json && typeof json === 'object') {
      if ('content' in json && Array.isArray(json.content)) return json.content;
      if ('image' in json && Array.isArray((json as any).image)) return (json as any).image;
      if ('url' in json || 'path' in json || 'file_path' in json || 'content' in json) return [json];
    }
    return [];
  } catch {
    return [];
  }
};

const setScore = async (caseIdOrPayload: any, score?: number) => {
  try {
    const m = api as any;
    // try call shapes: setScore(caseId, score) or setScore({ case_id, score })
    if (typeof m.setScore === 'function') {
      try { return await m.setScore(caseIdOrPayload, score); } catch { /* continue */ }
    }
    if (typeof m.set_score === 'function') {
      return await m.set_score({ case_id: typeof caseIdOrPayload === 'string' ? caseIdOrPayload : (caseIdOrPayload?.case_id || ''), score: score ?? caseIdOrPayload?.score });
    }
  } catch (e) { console.warn('api.setScore* threw', e); }
  // fallback POST
  try {
    const payload = typeof caseIdOrPayload === 'string' ? { case_id: caseIdOrPayload, score } : caseIdOrPayload;
    const res = await fetch(`${apiBase}/set_score`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload || {}) });
    return await res.json().catch(() => null);
  } catch { return null; }
};

const submitScore = async (caseId: string, score: number) => {
  try {
    const m = api as any;
    if (typeof m.submitScore === 'function') return await m.submitScore(caseId, score);
    if (typeof m.submit_score === 'function') return await m.submit_score({ case_id: caseId, score });
  } catch (e) { console.warn('api.submitScore* threw', e); }
  // fallback attempt to legacy endpoint then to set_score
  try {
    const res = await fetch(`${apiBase}/submit_score`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ case_id: caseId, score }) });
    const json = await res.json().catch(() => null);
    if (json) return json;
  } catch { /* ignore */ }
  return await setScore(caseId, score);
};

interface UploadedImage {
  imageUrl: string;
  description: string;
  image_for: string;
}

interface CustomerData {
  companyName: string;
  detail: string;
  taxNumber: string;
  address: string;
  postalCode: string;
}

interface ContactPointData {
  name: string;
  position: string;
  email?: string;
  phone?: string;
}

interface OriginalCaseDetails {
  subject?: string;
  hardwareModel?: string;
  serialNumber?: string;
  symptom?: string;
  remark?: string;
  assignedEngineer?: string;
}

// This represents the "approved" information that the engineer submitted and was approved.
interface UpdateCaseInformation {
  new_serial_number?: string;
  update_info?: string; // For HWC
  response?: string;    // For RR
  problem?: string;     // For RCA/IMPLEMENT
  cause?: string;       // For RCA/IMPLEMENT
  solution?: string;    // For RCA/IMPLEMENT
  updated_remark?: string;
}

interface CaseForScoring {
  _id: string;
  case_id?: string;
  case_type: string; // HWC, RR, RCA, IMPLEMENT
  customerDetails: CustomerData;
  contactPointDetails: ContactPointData;
  originalCaseDetails: OriginalCaseDetails;
  updateCaseInformation: UpdateCaseInformation; // The "approved" data to be scored
  images: {
    problem?: UploadedImage[];
    cause?: UploadedImage[];
    solution?: UploadedImage[];
    updateInfo?: UploadedImage[]; // For HWC images
    response?: UploadedImage[];   // For RR images
  };
  status: string;
  scoreTimestamp?: string; // <-- add this line
}

// Define interfaces for nested objects
interface CustomerDetailsSubObject {
  customer_name?: string;
  email?: string; // Company's email
  address?: string;
  tax_id?: string;
  postcode?: string; // Added postcode
  // Add other fields if they come from item.customer_details
}

interface ContactPointDetailsSubObject {
  name?: string;
  position?: string;
  phone?: string;
  email?: string; // Contact person's email
  // Add other fields if they come from item.contact_point_details
}

interface Case {
  caseId: string;
  typeCase: string; // Or a more specific enum/type if available e.g., "HWC" | "RR" | "RCA" | "IMPLEMENT"
  subject?: string;
  hardwareModel?: string;
  serialNumber?: string;
  assignedEngineer?: string;
  status?: string;
  symptom?: string;
  request?: string;
  remark?: string;
  images?: Array<{ imageUrl: string; description: string; image_for: string }>; // Assuming images structure
  score?: number | null | string; // Score can be a number or null if not yet scored
  scoreTimestamp?: string | null; // Add scoreTimestamp property
  // Add any other relevant fields for a case
  // For example, fields from the API response for get_case_list or get_case_info
  customer_name?: string;
  case_owner_name?: string;
  issue?: string;
  open_day?: string;
  note?: string;
  _id?: string; // If your API uses _id
}

const ScoringPage = () => {
	const [casesToScore, setCasesToScore] = useState<CaseForScoring[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [selectedScores, setSelectedScores] = useState<Record<string, string>>({});
	const [submittingScores, setSubmittingScores] = useState<Record<string, boolean>>({});
	const [previewImage, setPreviewImage] = useState<string | null>(null);
	const [expandedCases, setExpandedCases] = useState<Record<string, boolean>>({}); // State for expanded cards
	const [hoveredScores, setHoveredScores] = useState<Record<string, number | null>>({}); // For star hover effect
	const [cases, setCases] = useState<Case[]>([]);
	const [expandedCaseId, setExpandedCaseId] = useState<string | null>(null);
	const [submittingScore, setSubmittingScore] = useState(false);

	// Function to toggle expand/collapse state for a case
	const toggleExpandCase = (caseId: string) => {
		setExpandedCases(prev => ({
			...prev,
			[caseId]: !prev[caseId]
		}));
	};

	const processRawImages = (rawImageArray: any[]): CaseForScoring['images'] => {
		// new: robust normalization of image entries into our grouped shape
		const groupedImages: CaseForScoring['images'] = { problem: [], cause: [], solution: [], updateInfo: [], response: [] };
		if (!Array.isArray(rawImageArray)) return groupedImages;

		rawImageArray.forEach((item: any) => {
			// allow simple string entries (URL or base64)
			if (typeof item === 'string' && item.trim()) {
				const s = item.trim();
				let url = s;
				// treat long base64 as data URI
				if (!/^https?:\/\//i.test(s) && /^[A-Za-z0-9+/=\s]+$/.test(s.replace(/\s+/g, '')) && s.length > 100) {
					// guess png/jpeg
					const head = s.slice(0, 8);
					const mime = head.startsWith('iVBOR') ? 'image/png' : (head.startsWith('/9j/') ? 'image/jpeg' : 'image/png');
					url = `data:${mime};base64,${s.replace(/\s+/g, '')}`;
				} else if (!/^https?:\/\//i.test(s) && s.startsWith('/')) {
					url = `${apiBase}${s}`;
				}
				// unknown category for plain strings -> put into updateInfo as fallback
				groupedImages.updateInfo!.push({ imageUrl: url, description: '', image_for: 'updateInfo' });
				return;
			}

			// collect possible fields that indicate the "image_for" category
			const candidateFields = [
				item.image_for, item.imageFor, item.type, item.image_type, item.imageType,
				item.category, item.for, item.kind, item.image_category, item.file_type
			].filter(Boolean).map((v: any) => String(v).trim().toLowerCase());

			const rawFor = candidateFields.length ? candidateFields[0] : '';

			let key: keyof CaseForScoring['images'] | undefined;

			// exact matches first
			if (["updateinfo", "update_info", "update-info", "updateinfofield", "updateinfo_field", "updateinfofield"].includes(rawFor)) key = "updateInfo";
			else if (["response", "resp", "reply"].includes(rawFor)) key = "response";
			else if (["problem", "problems"].includes(rawFor)) key = "problem";
			else if (["cause", "causes"].includes(rawFor)) key = "cause";
			else if (["solution", "solutions"].includes(rawFor)) key = "solution";
			// fallback: keyword contains
			else if (rawFor.includes("update") || rawFor.includes("info")) key = "updateInfo";
			else if (rawFor.includes("resp")) key = "response";
			else if (rawFor.includes("prob")) key = "problem";
			else if (rawFor.includes("cause")) key = "cause";
			else if (rawFor.includes("solu")) key = "solution";

			// if still unknown, try to guess from description/filename/url
			if (!key) {
				const txt = ((item.description || item.desc || item.caption || item.title || item.name || item.filename || '') + '').toLowerCase();
				if (txt.includes('cause')) key = 'cause';
				else if (txt.includes('solution') || txt.includes('solu')) key = 'solution';
				else if (txt.includes('problem') || txt.includes('prob')) key = 'problem';
				else if (txt.includes('response') || txt.includes('resp')) key = 'response';
				else key = 'updateInfo';
			}

			// description fallback fields
			const description = (item.description || item.desc || item.caption || item.title || item.name || item.filename || "").toString();

			// determine image URL: prefer explicit URL fields (and normalize relative paths)
			let imageUrl = "";
			const maybeUrl = (item.image_url || item.url || item.path || item.file_url || item.src || item.source || item.file_path);
			if (maybeUrl && typeof maybeUrl === "string" && maybeUrl.trim() !== "") {
				let u = maybeUrl.trim();
				if (u.startsWith('/')) u = `${apiBase}${u}`;
				else if (!/^https?:\/\//i.test(u) && u.includes('get_image')) u = `${apiBase}/${u.replace(/^\/+/, '')}`;
				imageUrl = u;
			} else if (typeof item.content === "string" && item.content.trim() !== "") {
				// base64 content -> detect mime
				let base = item.content.replace(/\s/g, "");
				// if content is a data: URI already, use it
				if (/^data:/i.test(base)) {
					imageUrl = base;
				} else {
					let mime = (item.mime_type || item.mime || item.mimetype || "").toString();
					if (!mime) {
						const head = base.slice(0, 8);
						if (head.startsWith('/9j/') || head.charCodeAt(0) === 0xff) mime = "image/jpeg";
						else if (head.startsWith('iVBOR')) mime = "image/png";
						else if (head.startsWith('R0lGOD')) mime = "image/gif";
						else mime = "image/png";
					}
					imageUrl = base.startsWith("data:") ? base : `data:${mime};base64,${base}`;
				}
			} else if (item.file && typeof item.file === "object" && item.file.url) {
				let u = String(item.file.url);
				if (u.startsWith('/')) u = `${apiBase}${u}`;
				imageUrl = u;
			} else if (item && typeof item === 'object' && (item.dataUrl || item.data_url)) {
				imageUrl = String(item.dataUrl || item.data_url);
			} else {
				// no usable image content -> skip
				return;
			}

			(groupedImages[key] as UploadedImage[]).push({
				imageUrl,
				description: description || "",
				image_for: key,
			});
		});

		return groupedImages;
	};

	useEffect(() => {
		console.log("[ScoringPage] Component mounted. Calling loadCases.");
		loadCases();
	}, []); // Empty dependency array, so loadCases runs once on mount

	// ADD: helper to merge localStorage backups into cases array (applies only when server hasn't returned a score)
	const mergeLocalScoreBackups = (casesArr: CaseForScoring[]): CaseForScoring[] => {
		if (typeof window === 'undefined') return casesArr;
		try {
			return casesArr.map(c => {
				const key = `scored_${c._id}`;
				// If server already has a score, remove local backup
				const hasServerScore = (c as any).scoreValue !== undefined && (c as any).scoreValue !== null;
				if (hasServerScore) {
					try { localStorage.removeItem(key); } catch { /* ignore */ }
					return c;
				}
				// try read backup
				try {
					const raw = localStorage.getItem(key);
					if (!raw) return c;
					const obj = JSON.parse(raw);
					if (!obj || typeof obj.score === 'undefined') return c;
					const scoreNum = Number(obj.score);
					if (isNaN(scoreNum)) return c;
					// optional: respect backup age (24h)
					const ts = obj.ts ? Date.parse(obj.ts) : NaN;
					if (!isNaN(ts)) {
						const ageMs = Date.now() - ts;
						const maxAge = 1000 * 60 * 60 * 24; // 24h
						if (ageMs > maxAge) {
							// too old -> don't apply
							return c;
						}
					}
					// apply backup as temporary authoritative UI value
					const copy: any = { ...c };
					copy.scoreValue = scoreNum;
					copy.scoreTimestamp = obj.ts || new Date().toISOString();
					return copy as CaseForScoring;
				} catch (e) {
					return c;
				}
			});
		} catch (e) {
			return casesArr;
		}
	};

	const loadCases = async () => {
		console.log("[loadCases] Starting to load cases (via API helpers)...");
		setLoading(true);
		setError(null);
		try {
			// use API helpers (utils/api.ts). apiFetch inside them performs proxy fallback if needed.
			const listData = await getCaseListForScoring({ status: 'closed', queryPerPage: 200 });

			console.log("[loadCases] Case list data:", listData);
			// normalize list shape: accept array, case_list, data.case_list, content, cases
			const casesFromListRaw: any[] = Array.isArray(listData)
  ? listData
  : (listData && (listData.case_list || listData.data?.case_list || listData.content || listData.cases)) || [];

			// Deduplicate by id to avoid repeated fetches and reduce log noise
			const seen = new Set<string>();
			const casesFromList: any[] = [];
			for (const it of casesFromListRaw) {
				const id = (it && (it._id || it.case_id || it.id || it.caseId || '')).toString();
				if (!id) continue;
				if (seen.has(id)) continue;
				seen.add(id);
				casesFromList.push(it);
			}

			if (casesFromListRaw.length !== casesFromList.length) {
				console.info(`[loadCases] Deduplicated case list: ${casesFromListRaw.length} -> ${casesFromList.length}`);
			}

			if (casesFromList.length === 0) {
				console.log("[loadCases] No cases to score from the list.");
				setCasesToScore([]);
				// setLoading(false); // This will be handled by finally
				return; // Return here, finally will still execute
			}

			console.log(`[loadCases] Found ${casesFromList.length} cases. Fetching details for each with concurrency limit...`);
			
			// concurrency-limited processing (batching)
			const concurrency = 5;
			const results: (CaseForScoring | null)[] = [];

			for (let i = 0; i < casesFromList.length; i += concurrency) {
				const batch = casesFromList.slice(i, i + concurrency);
				const promises = batch.map(async (briefCase: any, index: number) => {
					const caseId = (briefCase._id || briefCase.case_id || '').toString();
					if (!caseId) return null;
					try {
						// fetch case info via utils/api
						const rawData = await getCaseInfoRaw(caseId);

						// If diagnostic error object returned, log it and skip this case
						if (rawData && rawData.__error) {
							console.warn(`[loadCases] [Case ${caseId}] getCaseInfoRaw diagnostic:`, rawData);
							// Helpful hint: network/CORS failures show up here (detail/message/status)
							return null;
						}

						// Normalize different payload shapes into a usable mainData object
						let mainData: any = rawData?.data ?? rawData?.caseDetails ?? rawData;
						if (mainData && mainData.caseDetails && typeof mainData.caseDetails === 'object') {
							mainData = { ...mainData, ...mainData.caseDetails };
						}
						if (!mainData || typeof mainData !== 'object') {
							console.warn(`[loadCases] [Case ${caseId}] mainData invalid or missing after normalization - skipping`);
							return null;
						}

						// get images via utils/api (proxy fallback is centralized in apiFetch)
						const imageArray = await getImages(caseId).catch(() => []);
const processedImages = processRawImages(Array.isArray(imageArray) ? imageArray : (imageArray?.content || imageArray?.data?.content || imageArray?.images || []));
						
						// use normalized mainData to read nested details (support multiple key variants)
						const customerDetailsData = mainData.customerDetails || mainData.customer_details || {};
						const contactPointDetailsData = mainData.contactPointDetails || mainData.contact_point_details || {};
 
     // ADD: robust extractor for saved score (handles many possible key names/locations)
     const extractSavedScore = (raw: any, main: any, brief: any): number | null => {
       const candidates: any[] = [
         main?.score,
         main?.score_value,
         main?.rating,
         main?.scoreValue,
         main?.scored,
         main?.score_number,
         raw?.score,
         raw?.data?.score,
         raw?.data?.caseDetails?.score,
         raw?.data?.data?.score,
         raw?.score_value,
         raw?.data?.score_value,
         brief?.score,
         brief?.score_value,
         brief?.rating,
         main?.result?.score,
         main?.scoring?.score,
       ];
       for (const c of candidates) {
         if (c === undefined || c === null || c === '') continue;
         const n = Number(c);
         if (!isNaN(n)) return n;
       }
       return null;
     };
 
    // ADD: flexible field picker that tries multiple possible paths
    const pickNestedString = (sources: any[], ...paths: string[]) => {
      for (const p of paths) {
        const parts = p.split('.');
        for (const src of sources) {
          try {
            let cur: any = src;
            let ok = true;
            for (const part of parts) {
              if (cur == null) { ok = false; break; }
              cur = cur[part];
            }
            if (!ok || cur === undefined || cur === null) continue;
            const s = String(cur).trim();
            if (s !== '' && s.toLowerCase() !== 'n/a') return s;
          } catch {}
        }
      }
      return '';
    };

    const mappedCase = {
       _id: caseId,
      case_id: mainData.case_id || caseId,
      case_type: (mainData.typeCase || mainData.type_case || "UNKNOWN").toUpperCase(),
      status: mainData.status,
      customerDetails: {
        companyName: customerDetailsData.customer_name || customerDetailsData.companyName || mainData.customer_name || "N/A",
        detail: customerDetailsData.detail || "N/A",
        taxNumber: customerDetailsData.taxNumber || customerDetailsData.tax_id || "N/A",
        address: customerDetailsData.addr || customerDetailsData.address || "N/A",
        postalCode: customerDetailsData.postalCode || customerDetailsData.postcode || "N/A",
      },
      contactPointDetails: {
        name: contactPointDetailsData.contactName || contactPointDetailsData.name || "N/A",
        position: contactPointDetailsData.contactPosition || contactPointDetailsData.position || "N/A",
        email: contactPointDetailsData.contactEmail || contactPointDetailsData.email || "N/A",
        phone: contactPointDetailsData.contactPhone || contactPointDetailsData.phone || contactPointDetailsData.tel || "N/A",
      },
      originalCaseDetails: {
        subject: mainData.subject || "N/A",
        hardwareModel: mainData.hardware_model || mainData.hardwareModel || "N/A",
        serialNumber: mainData.serial_number || "N/A",
        symptom: mainData.symptom || mainData.symtom || "N/A",
        remark: mainData.remark || "N/A",
        assignedEngineer: mainData.assigned_engineer || mainData.assignedEngineer || "N/A",
      },
      // CHANGED: use flexible picker to find approved update fields from many possible keys
      updateCaseInformation: {
        new_serial_number: pickNestedString([mainData, rawData, briefCase],
          'update_case_information.new_serial_number',
          'updateCaseInformation.new_serial_number',
          'new_serial_number',
          'approved_update.new_serial_number',
          'newSerialNumber'
        ) || '',
        update_info: pickNestedString([mainData, rawData, briefCase],
          'update_info',
          'updateCaseInformation.update_info',
          'update_case_information.update_info',
          'approved_update.update_info',
          'updateInfo'
        ) || '',
        response: pickNestedString([mainData, rawData, briefCase],
          'response',
          'updateCaseInformation.response',
          'update_case_information.response',
          'approved_update.response'
        ) || '',
        problem: pickNestedString([mainData, rawData, briefCase],
          'problem',
          'updateCaseInformation.problem',
          'update_case_information.problem',
          'approved_update.problem',
          'resolution.problem'
        ) || '',
        cause: pickNestedString([mainData, rawData, briefCase],
          'cause',
          'updateCaseInformation.cause',
          'update_case_information.cause',
          'approved_update.cause'
        ) || '',
        solution: pickNestedString([mainData, rawData, briefCase],
          'solution',
          'updateCaseInformation.solution',
          'update_case_information.solution',
          'approved_update.solution'
        ) || '',
        updated_remark: pickNestedString([mainData, rawData, briefCase],
          'updated_remark',
          'updatedRemark',
          'updateCaseInformation.updated_remark',
          'update_case_information.updated_remark',
          'approved_update.updated_remark',
          'remark'
        ) || '',
      },

      images: processedImages,
      // NEW: extract saved score using robust extractor so refresh shows persisted value
      scoreValue: extractSavedScore(rawData, mainData, briefCase),
      scoreTimestamp: (mainData.score_timestamp || mainData.scoreTimestamp || mainData.scored_at || rawData?.data?.score_timestamp || null),
     } as CaseForScoring;

    // decide inclusion same as before
     const statusLower = (mappedCase.status || "").toString().toLowerCase();
     const scoringStatuses = ["closed","close","approval","approving","approved","pending","scoring","ready_for_scoring","awaiting_scoring"];
     const hasApprovedUpdate = Boolean(mappedCase.updateCaseInformation && (
       (mappedCase.updateCaseInformation.update_info || "").toString().trim() ||
       (mappedCase.updateCaseInformation.response || "").toString().trim() ||
       (mappedCase.updateCaseInformation.problem || "").toString().trim() ||
       (mappedCase.updateCaseInformation.cause || "").toString().trim() ||
       (mappedCase.updateCaseInformation.solution || "").toString().trim()
     ));
     if (!scoringStatuses.includes(statusLower) && !hasApprovedUpdate) {
       return null;
     }
     return mappedCase;
   } catch (individualCaseError) {
     console.error(`[loadCases] [Case ${caseId}] Error processing individual case:`, individualCaseError);
     // skip this case but continue processing others
     return null;
   }
});

				// run this batch and collect results
				// eslint-disable-next-line no-await-in-loop
				const batchResults = await Promise.all(promises);
				results.push(...batchResults);
			}

			const resolvedCases = results.filter(Boolean) as CaseForScoring[];
			console.log(`[loadCases] All promises resolved. ${resolvedCases.length} cases successfully processed.`);

			// Merge any local score backups so freshly-submitted scores persist across refreshes
			const withLocalBackups = mergeLocalScoreBackups(resolvedCases);
			setCasesToScore(withLocalBackups);

			// Initialize all cases as collapsed
			const initialExpansionState: Record<string, boolean> = {};
			resolvedCases.forEach(c => {
				initialExpansionState[c._id] = false;
			});
			setExpandedCases(initialExpansionState);

			console.log("[loadCases] Successfully set cases to score and initialized expansion state.");
		} catch (err) {
			console.error("[loadCases] CRITICAL ERROR in loadCases try block:", err);
			setError(err instanceof Error ? err.message : 'An unknown error occurred while loading cases.');
			setCasesToScore([]); // Clear cases on error
		} finally {
			console.log("[loadCases] Entering finally block. Setting loading to false.");
			setLoading(false);
		}
	};

	const handleScoreChange = (caseId: string, score: string) => {
		setSelectedScores(prev => ({ ...prev, [caseId]: score }));
	};

	const handleScoreSubmit = async (caseId: string) => {
		const scoreStr = selectedScores[caseId];
		if (!scoreStr) {
			alert("Please select a score before submitting.");
			return;
		}
		const scoreNum = parseInt(scoreStr, 10);
		if (isNaN(scoreNum)) {
			alert("Invalid score value.");
			return;
		}

		setSubmittingScores(prev => ({ ...prev, [caseId]: true }));
		try {
			// Try new /set_score endpoint first
			let res: any = null;
			try {
				res = await setScore(caseId, scoreNum).catch(() => null);
			} catch (e) {
				res = null;
			}

			// Fallback to older submitScore if setScore did not return a usable response
			if (!res) {
				try {
					res = await submitScore(caseId, scoreNum).catch(() => null);
				} catch (e) {
					res = null;
				}
			}

			const ok = !!(
				res &&
				(
					res === true ||
					res.success === true ||
					(typeof res === 'object' && (String(res.message || '').toLowerCase().includes('success') || res.updated === true || !!res.data)) ||
					(typeof res === 'string' && String(res).toLowerCase().includes('success'))
				)
			);

			if (!ok) {
				throw new Error(`Failed to submit score: ${JSON.stringify(res)}`);
			}

			// SUCCESS: update local UI immediately
			const timestamp = new Date().toISOString();
			setCasesToScore(prev => prev.map(c => {
				if (c._id !== caseId) return c;
				return { ...c, scoreValue: scoreNum, scoreTimestamp: timestamp } as any;
			}));

			// remove selected score (UI)
			setSelectedScores(prev => {
				const copy = { ...prev };
				delete copy[caseId];
				return copy;
			});

			// Persist a short-lived local backup in case backend response shape is delayed
			try {
				localStorage.setItem(`scored_${caseId}`, JSON.stringify({ score: scoreNum, ts: timestamp }));
			} catch (e) { /* ignore */ }

			// REFRESH authoritative data for this case from backend so subsequent refresh shows saved value
			try {
				const raw = await getCaseInfoRaw(caseId);
				if (raw && !raw.__error) {
					// Normalize mainData similar to loadCases logic
					let mainData: any = raw?.data ?? raw?.caseDetails ?? raw;
					if (mainData && mainData.caseDetails && typeof mainData.caseDetails === 'object') {
						mainData = { ...mainData, ...mainData.caseDetails };
					}
					// try to extract saved score from returned payload (same heuristic as loadCases)
					const savedScoreCandidates = [
						mainData?.score,
						mainData?.score_value,
						mainData?.rating,
						mainData?.scoreValue,
						mainData?.scored,
						mainData?.score_number,
						raw?.score,
						raw?.data?.score,
						raw?.data?.caseDetails?.score,
						raw?.data?.data?.score,
						raw?.score_value,
						raw?.data?.score_value,
						null
					];
					let savedScore: number | null = null;
					for (const cand of savedScoreCandidates) {
						if (cand === undefined || cand === null || cand === '') continue;
						const n = Number(cand);
						if (!isNaN(n)) { savedScore = n; break; }
					}
					const savedTs = mainData?.score_timestamp ?? mainData?.scoreTimestamp ?? mainData?.scored_at ?? null;

					// Update the case in state with authoritative values if available
					setCasesToScore(prev => prev.map(c => {
						if (c._id !== caseId) return c;
						const updated: any = { ...c };
						if (savedScore !== null) updated.scoreValue = savedScore;
						if (savedTs) updated.scoreTimestamp = savedTs;
						return updated;
					}));
					// remove local backup if server now has the score
					if (savedScore !== null) {
						try { localStorage.removeItem(`scored_${caseId}`); } catch (e) {}
					}
				} else {
					// If diagnostic error or server didn't return score, keep local UI and backup until next load
					console.warn(`[handleScoreSubmit] getCaseInfoRaw did not return authoritative data for case ${caseId}`, raw);
				}
			} catch (refreshErr) {
				console.warn('[handleScoreSubmit] Failed to refresh case after scoring:', refreshErr);
			}

			alert('Score submitted successfully!');
		} catch (err) {
			console.error('submit score error:', err);
			alert(err instanceof Error ? err.message : 'Failed to submit score. Please try again.');
		} finally {
			setSubmittingScores(prev => ({ ...prev, [caseId]: false }));
		}
	};
 
	// Component to render the "Update Case Information" (approved data) section
	const RenderUpdateContent = ({ caseItem }: { caseItem: CaseForScoring }) => {
		const { case_type, updateCaseInformation, images } = caseItem;
		let fieldsToDisplay: { label: string; value?: string; image_for?: keyof CaseForScoring['images'] }[] = [];

		// Determine which fields to show based on case_type
		// These fields represent the "approved" resolution details
		switch (case_type) {
			case 'HWC':
				fieldsToDisplay = [
					{ label: 'New Serial Number', value: updateCaseInformation.new_serial_number },
					{ label: 'Update Info', value: updateCaseInformation.update_info, image_for: 'updateInfo' },
					{ label: 'Updated Remark', value: updateCaseInformation.updated_remark },
				];
				break;
			case 'RR':
				// New Serial Number is NOT shown for RR
				fieldsToDisplay = [
					{ label: 'Response', value: updateCaseInformation.response, image_for: 'response' },
					{ label: 'Updated Remark', value: updateCaseInformation.updated_remark },
				];
				break;
			case 'RCA':
			case 'IMPLEMENT':
				// New Serial Number is NOT shown for RCA/IMPLEMENT
				fieldsToDisplay = [
					{ label: 'Problem', value: updateCaseInformation.problem, image_for: 'problem' },
					{ label: 'Cause', value: updateCaseInformation.cause, image_for: 'cause' },
					{ label: 'Solution', value: updateCaseInformation.solution, image_for: 'solution' },
					{ label: 'Updated Remark', value: updateCaseInformation.updated_remark },
				];
				break;
			default:
				return <div className={styles.detailItem}><span className={styles.detailLabel}>Error:</span> <span className={styles.detailValue}>Unknown case type ({case_type}) for rendering update content.</span></div>;
		}

		return (
			<>
				{fieldsToDisplay.map(field => {
					const imageList = field.image_for ? images[field.image_for] : undefined;
					// Render if there's a value or images; always render "Updated Remark" row (show '-' if empty)
					const isUpdatedRemark = field.label === 'Updated Remark';
					if (field.value || (imageList && imageList.length > 0) || isUpdatedRemark) {
						return (
							<div key={field.label} className={styles.detailItem}>
								<span className={styles.detailLabel}>{field.label}:</span>
								{/* show '-' when value missing or 'N/A' */}
								<span className={styles.detailValue}>{displayOrDash(field.value)}</span>
								{imageList && imageList.length > 0 && (
									<div className={styles.imageGallery}>
										<div className={styles.imageGrid}>
											{imageList.map((img, idx) => (
												<div key={`${field.label}-img-${idx}`} className={styles.imageContainer}>
													<img src={img.imageUrl} alt={img.description || `Image for ${field.label}`} onClick={() => setPreviewImage(img.imageUrl)} />
													<p className={styles.imageDescription}>{img.description}</p>
												</div>
											))}
										</div>
									</div>
								)}
							</div>
						);
					}
					return null;
				})}
			</>
		);
	};

	// ADD: helper to display '-' when value is missing or equals 'N/A'
	const displayOrDash = (v: any): string => {
		if (v === undefined || v === null) return '-';
		const s = String(v).trim();
		if (!s || s.toUpperCase() === 'N/A') return '-';
		return s;
	};

	// KEEP the error early-return (unchanged) OR you may keep as-is.
	// (No change to error handling in this patch)
	if (error) {
		console.log("[ScoringPage] Render: Error is present:", error);
		return (
			<>
				<Navbar />
				<div className={styles.pageErrorContainer}>
					<p className={styles.pageErrorText}>Error: {error}</p>
				</div>
			</>
		);
	}

	console.log("[ScoringPage] Render: Loading is false, no error. Rendering page content.");
	return (
		<>
			<Navbar />

			{/* non-blocking loading overlay (uses CSS module) */}
			{loading && (
				<div className={styles.loadingOverlay} aria-hidden="true" role="status" aria-live="polite">
					<div className={styles.loadingOverlayInner}>Loading...</div>
				</div>
			)}

			<div className={styles.scoringPageContainer}>
				<h1 className={styles.pageTitle}>Case Scoring</h1>

				{/* ...existing list rendering ... */}
				{casesToScore.length === 0 ? (
					<p className={styles.noCasesMessage}>No cases are currently available for scoring.</p>
				) : (
					casesToScore.map((caseItem) => {
						// ประกาศตัวแปรก่อน return JSX
						let actualScoreFromCase: number | null = null;
						if (
							caseItem.updateCaseInformation &&
							caseItem.updateCaseInformation.new_serial_number !== undefined &&
							caseItem.updateCaseInformation.new_serial_number !== null
						) {
							const parsedScore = Number(caseItem.updateCaseInformation.new_serial_number);
							if (!isNaN(parsedScore)) {
								actualScoreFromCase = parsedScore;
							}
						}

						return (
							<div key={caseItem._id} className={styles.caseCard}>
								<div className={styles.cardHeader}>
									<div className={styles.caseIdAndTypeContainer}>
										<span className={styles.caseIdLabel}>Case ID : </span>
										<span className={styles.caseIdValue}>{caseItem.case_id || caseItem._id}</span>
										<span className={styles.caseType}>{caseItem.case_type}</span>
									</div>
									<button
										onClick={() => toggleExpandCase(caseItem._id)}
										className={styles.expandButton}
									>
										{expandedCases[caseItem._id] ? 'Collapse Details' : 'View Details'}
									</button>
								</div>

								{expandedCases[caseItem._id] && (
									<div className={styles.cardContent}> {/* Wrapper for collapsible content */}
										<div className={styles.section}>
											<h2 className={styles.sectionTitle}>Customer / Subcompany Details</h2>
											<div className={styles.detailGrid}>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Company Name :</span> <span className={styles.detailValue}>{caseItem.customerDetails.companyName}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Details :</span> <span className={styles.detailValue}>{(caseItem.customerDetails as any).detail ?? 'N/A'}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Tax Number :</span> <span className={styles.detailValue}>{caseItem.customerDetails.taxNumber}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Postal Code :</span> <span className={styles.detailValue}>{caseItem.customerDetails.postalCode}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Address :</span> <span className={styles.detailValue}>{caseItem.customerDetails.address}</span></div>
											</div>
										</div>

										<div className={styles.section}>
											<h2 className={styles.sectionTitle}>Contact Point Details</h2>
											<div className={styles.detailGrid}>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Name :</span> <span className={styles.detailValue}>{caseItem.contactPointDetails.name}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Position :</span> <span className={styles.detailValue}>{caseItem.contactPointDetails.position}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Email :</span> <span className={styles.detailValue}>{caseItem.contactPointDetails.email}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Phone :</span> <span className={styles.detailValue}>{caseItem.contactPointDetails.phone}</span></div>
											</div>
										</div>

										<div className={styles.section}>
											<h2 className={styles.sectionTitle}>Case Details</h2>
											<div className={styles.detailGrid}>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Case Type :</span> <span className={styles.detailValue}>{caseItem.case_type}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Status :</span> <span className={styles.detailValue}>{caseItem.status ?? 'N/A'}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Subject :</span> <span className={styles.detailValue}>{caseItem.originalCaseDetails.subject}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Hardware Model :</span> <span className={styles.detailValue}>{caseItem.originalCaseDetails.hardwareModel}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Original S/N :</span> <span className={styles.detailValue}>{caseItem.originalCaseDetails.serialNumber}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Symptom :</span> <span className={styles.detailValue}>{caseItem.originalCaseDetails.symptom}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Remark :</span> <span className={styles.detailValue}>{displayOrDash(caseItem.originalCaseDetails.remark)}</span></div>
												<div className={styles.detailItem}><span className={styles.detailLabel}>Assigned Engineer :</span> <span className={styles.detailValue}>{caseItem.originalCaseDetails.assignedEngineer}</span></div>
											</div>
										</div>

										<div className={styles.section}>
											<h2 className={styles.sectionTitle}>Approved Update Information </h2>
											<RenderUpdateContent caseItem={caseItem} />
										</div>

										<div className={styles.scoringSection}>
											<label className={styles.scoringSectionLabel}>Your Score :</label>
											<div className={styles.starRatingContainer}>
												{[1,2,3,4,5].map((starValue) => {
													const caseId = caseItem._id;
													const alreadyScored = (caseItem as any).scoreValue !== undefined && (caseItem as any).scoreValue !== null;
													const selectedForCase = selectedScores[caseId] !== undefined ? Number(selectedScores[caseId]) : null;
													const savedScore = (caseItem as any).scoreValue ?? null;
													const currentDisplayScore = (selectedForCase !== null ? selectedForCase : (savedScore !== null ? savedScore : actualScoreFromCase)) as number | null;
													const hoveredForCase = hoveredScores[caseId] ?? null;
													const scoreForFillingVisual = (hoveredForCase !== null ? hoveredForCase : (currentDisplayScore ?? 0));
													const isFilled = scoreForFillingVisual >= starValue;

													return (
														<span
															key={starValue}
															className={`${styles.star} ${isFilled ? styles.starFilled : styles.starEmpty}`}
															onClick={() => {
																if (alreadyScored) return;
																const newScore = (starValue === currentDisplayScore) ? null : starValue;
																setSelectedScores(prev => {
																	const copy = { ...prev };
																	if (newScore === null) delete copy[caseId];
																	else copy[caseId] = String(newScore);
																	return copy;
																});
															}}
															onMouseEnter={() => {
																if (alreadyScored) return;
																setHoveredScores(prev => ({ ...prev, [caseId]: starValue }));
															}}
															onMouseLeave={() => {
																if (alreadyScored) return;
																setHoveredScores(prev => ({ ...prev, [caseId]: null }));
															}}
															role="button"
															tabIndex={0}
															onKeyDown={(e) => {
																if (alreadyScored) return;
																if (e.key === 'Enter' || e.key === ' ') {
																	const newScore = (starValue === currentDisplayScore) ? null : starValue;
																	setSelectedScores(prev => {
																		const copy = { ...prev };
																		if (newScore === null) delete copy[caseId];
																		else copy[caseId] = String(newScore);
																		return copy;
																	});
																}
															}}
															aria-label={`Rate ${starValue} star`}
														>
															{isFilled ? '★' : '☆'}
														</span>
													);
												})}
											</div>

											<button
												className={styles.submitScoreButton}
												onClick={() => handleScoreSubmit(caseItem._id)}
												// disable only when submitting OR scoreValue is present (not null/undefined) OR user hasn't selected a score
												disabled={
													submittingScores[caseItem._id] ||
													((caseItem as any).scoreValue != null) ||
													!selectedScores[caseItem._id]
												}
											>
												{submittingScores[caseItem._id] ? 'Submitting...' : 'Submit Score'}
											</button>

											{caseItem.scoreTimestamp && (
												<div className={styles.scoreTimestamp}>
													Last scored: {caseItem.scoreTimestamp}
												</div>
											)}
										</div>
									</div>
								)}
							</div>
						);
					})
				)}
			</div>
			{/* ...existing preview modal ... */}
		</>
	);

	// ...existing code...
};

export default withAuth(ScoringPage);

/* Note:
- Removed inline/style-jsx CSS that was previously inside this file.
- The styling is now provided by src/styles/scoringpage.module.css (already updated).
*/
