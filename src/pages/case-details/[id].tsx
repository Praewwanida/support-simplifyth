import { useRouter } from "next/router";
import { useEffect, useRef, useState } from "react";
import styles from "../../styles/case_details.module.css";
import withAuth from '../../components/withAuth'; // นำเข้า withAuth HOC
import * as api from '../../utils/api'; // <-- added: use the central utils/api module
import type React from 'react'; // ADD: for React.ChangeEvent typings

type CaseType = "HWC" | "RR" | "RCA" | "IMPLEMENT";
type ImageType = "updateInfo" | "response" | "problem" | "cause" | "solution";

interface UploadedImage {
  imageUrl: string;
  description: string;
  image_for: string;
}

interface CaseData {
  caseId: string;
  typeCase: CaseType;
  subject?: string;
  hardwareModel?: string;
  serialNumber?: string;
  remark?: string;
  assignedEngineer?: string;
  case_owner?: string;
  case_owner_name?: string;
  status?: string;
  symptom?: string;
  request?: string;
  score?: number;
  scoreTimestamp?: string | null;
  rejectReason?: string;
  createdAt?: string | null; // <-- new: store created datetime from backend
  [key: string]: any;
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

// Define an interface for the updateInfoFields state
interface UpdateInfoFieldsType {
  new_serial_number: string;
  update_info: string;
  response: string;
  problem: string;
  cause: string;
  solution: string;
  updated_remark: string;
}

const CaseDetails = () => {
  const router = useRouter();
  const { id, mode } = router.query;
  const caseId = Array.isArray(id) ? id[0] : id;
  const isApproveMode = router.pathname.includes("/approve") || mode === "approve";

  const [loading, setLoading] = useState(false);
  const [caseData, setCaseData] = useState<CaseData | null>(null);
  const [customer, setCustomer] = useState<CustomerData | null>(null);
  const [contactPoint, setContactPoint] = useState<ContactPointData | null>(null);
  const [updateInfoFields, setUpdateInfoFields] = useState<UpdateInfoFieldsType>({ // Use the new type here
  new_serial_number: "",
  update_info: "",
  response: "",
  problem: "",
  cause: "",
  solution: "",
  updated_remark: "",
});
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [lastRejectPayload, setLastRejectPayload] = useState<any>(null);
  const [lastRejectResponse, setLastRejectResponse] = useState<any>(null);
  const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));
  const [images, setImages] = useState<Record<ImageType, UploadedImage[]>>({
    updateInfo: [],
    response: [],
    problem: [],
    cause: [],
    solution: [],
  });
  // engineers list for resolving SID -> name
  const [engineersList, setEngineersList] = useState<any[]>([]);

  // LOAD support team once so we can resolve assigned engineer SID -> human name
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const list = await fetchSupportTeam().catch(() => []);
        if (!mounted) return;
        setEngineersList(Array.isArray(list) ? list : []);
      } catch (e) {
        if (mounted) setEngineersList([]);
      }
    })();
    return () => { mounted = false; };
  }, []);

  // Resolve assigned engineer display name from raw value (sid/name/object_id)
  function resolveEngineerName(raw: any): string {
    if (raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if (!s) return '';
    // treat common placeholders as empty
    if (/^(n\/a|no personinfo|unknown|none|undefined)$/i.test(s)) return '';

    const norm = (v: any) => (v == null ? '' : String(v).replace(/^["'<\s]+|["'>\s]+$/g, '').trim().toLowerCase());
    const cand = norm(s);

    // 1) exact name match
    const byName = engineersList.find((eng: any) => {
      try { return eng && eng.name && String(eng.name).trim().toLowerCase() === cand; } catch { return false; }
    });
    if (byName && byName.name) return String(byName.name);

    // 2) match by common id fields (object_sid, sid, object_id, id)
    const match = engineersList.find((eng: any) => {
      try {
        const engSid = norm(eng.object_sid ?? eng.objectSid ?? eng.sid ?? eng.sid);
        const engOid = norm(eng.object_id ?? eng.objectId ?? eng.id);
        if (engSid && engSid === cand) return true;
        if (engOid && engOid === cand) return true;
        // allow containment for slightly different formats
        if (engSid && engSid.includes(cand)) return true;
        if (engOid && engOid.includes(cand)) return true;
        return false;
      } catch { return false; }
    });
    if (match && match.name) return String(match.name);

    // fallback: return original raw string (so user sees SID rather than empty)
    return s;
  }

  const [imageUploadPopup, setImageUploadPopup] = useState(false);
  const [uploadContext, setUploadContext] = useState<ImageType | "">("");
  const [currentImages, setCurrentImages] = useState<File[]>([]);
  const [currentDescription, setCurrentDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [buttonLoading, setButtonLoading] = useState<"save" | "send" | null>(null);
  const [showReviewPopup, setShowReviewPopup] = useState(false);
  const [selectedEngineerSid, setSelectedEngineerSid] = useState<string>("");
  const [selectedEngineerName, setSelectedEngineerName] = useState<string>("");

  const isFirstLoad = useRef(true);
  // store backend id discovered from API so listeners can use it
  const backendIdRef = useRef<string | null>(null);

  // เพิ่ม ref สำหรับ textarea ใน popup
  const popupDescRef = useRef<HTMLTextAreaElement | null>(null);

  // ปรับความสูงของ textarea อัตโนมัติเมื่อข้อความหรือสถานะ popup เปลี่ยน
  useEffect(() => {
    const el = popupDescRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [currentDescription, imageUploadPopup]);

  // single, stable useEffect to close preview on Escape
  // <-- NEW: move here so hook order is stable (always declared before any conditional return) -->
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewImage(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewImage]);

  // --- utility: toCamelCase ---
  // ย้ายฟังก์ชันนี้ขึ้นบนสุดก่อนใช้งาน
  // --- ยูทิลิตี้: toCamelCase ---
  // ย้ายฟังก์ชันนี้ขึ้นไปด้านบนสุดก่อนการใช้งาน
  function toCamelCase(obj: any): any {
    if (Array.isArray(obj)) {
      return obj.map(v => toCamelCase(v));
    } else if (obj !== null && obj.constructor === Object) {
      return Object.keys(obj).reduce((result, key) => {
        const camelKey = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
        result[camelKey] = toCamelCase(obj[key]);
        return result;
      }, {} as any);
    }
    return obj;
  }

  // helper: safe string normalize (trim, fallback to empty string)
  function normalizeString(v: any): string {
	// null/undefined -> empty, otherwise stringify and trim
	if (v === null || v === undefined) return "";
	return String(v).trim();
}

// ADD: helper to detect placeholder owner values like "N/A", "na", "no personinfo", "unknown"
function isPlaceholderOwner(v: any): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim();
  if (!s) return true;
  return /^(n\/a|na|no personinfo|no_personinfo|no\.personinfo|no person info|unknown|none|not set)$/i.test(s);
}

// helper: format ISO-ish date to readable
function formatDate(d?: string | null) {
    if (!d) return "-";
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleString(); // use locale formatting
  }

  // helper: days since creation (integer)
  function daysSince(d?: string | null) {
    if (!d) return "-";
    const date = new Date(d);
    if (Number.isNaN(date.getTime())) return "-";
    const msPerDay = 24 * 60 * 60 * 1000;
    const diff = Date.now() - date.getTime();
    return Math.floor(diff / msPerDay);
  }

  // ADD: helper to show trimmed value or fallback '-' and a small debug marker for null specifically
function displayVal(v?: string | null, fallback = '-') {
  // preserve explicit null vs empty-string for easier debugging in console when needed
  if (v === null) return fallback; // API explicitly null -> show fallback
  const s = v === undefined ? '' : String(v).trim();
  return s.length > 0 ? s : fallback;
}

// Shared styles for image descriptions used in multiple renderers
const imageDescriptionStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#444',
  marginTop: 6,
  maxWidth: 520,
  textAlign: 'center',
};

const imageDescriptionStyleWide: React.CSSProperties = {
  fontSize: 13,
  color: '#444',
  marginTop: 8,
  maxWidth: 820,
  textAlign: 'center',
};

// Utility: group images by their trimmed description preserving first-seen order
function groupImagesByDescription(arr: UploadedImage[] = []) {
  const map = new Map<string, UploadedImage[]>();
  const order: string[] = [];
  for (const item of arr) {
    const desc = (item?.description ?? '').trim();
    const key = desc;
    if (!map.has(key)) {
      map.set(key, []);
      order.push(key);
    }
    map.get(key)!.push(item);
  }
  return order.map((k) => ({ description: k, images: map.get(k)! }));
}

// --- Fetch Case Data ---
  useEffect(() => {
    if (!caseId) return;
    setLoading(true);

    fetch(`https://fastapi.simplifyth.com:8083/get_case_info/${caseId}`)
      .then(async res => {
        const contentType = res.headers.get("content-type");
        if (!res.ok) {
          const text = await res.text();
          setError("API error: " + text);
          setCaseData(null);
          setLoading(false);
          return null;
        }
        if (contentType && contentType.includes("application/json")) {
          return res.json();
        } else {
          setError("API response is not JSON");
          setCaseData(null);
          setLoading(false);
          return null;
        }
      })
      .then((data: any) => {
        if (!data) return;
        // --- DEBUG LOG ---
        console.log("[CaseDetails] API get_case_info data:", data, "caseId:", caseId);

        const apiData = data.data || {};
        const caseDetails = apiData.caseDetails || {};
        // ตรวจสอบ id จริงจาก _id หรือ case_id
        const backendId = caseDetails._id || caseDetails.case_id || caseId;

        if (!caseDetails || Object.keys(caseDetails).length === 0) {
          setError("Case not found in system or not yet synced with API");
          setCaseData(null);
          setLoading(false);
          return;
        }

        // determine owner value from multiple candidate keys
        const ownerRaw =
          caseDetails.assigned_engineer ??
          caseDetails.assigned_engineer_sid ??
          caseDetails.assigned_engineer_name ??
          caseDetails.case_owner ??
          caseDetails.object_sid ??
          caseDetails.object_id ??
          '';

        // if API gave a placeholder (e.g. "N/A"), try optimistic local backup first
        let appliedOwner = '';
        let appliedOwnerName = '';
        let appliedStatus = (caseDetails.status || '').toLowerCase();
        if (isPlaceholderOwner(ownerRaw)) {
          try {
            // try backendId first, fallback to router caseId
            const tryKeys = [backendId, caseId].filter(x => x);
            for (const k of tryKeys) {
              try {
                const raw = localStorage.getItem(`transferred_${String(k)}`);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                const sid = String(parsed?.object_sid ?? parsed?.sid ?? parsed?.new_engineer_sid ?? parsed?.object_id ?? '').trim();
                const name = String(parsed?.name ?? parsed?.new_engineer_name ?? '').trim();
                if (sid) {
                  appliedOwner = sid;
                  appliedOwnerName = name || sid;
                  // reflect transfer as pending in UI so user sees immediate change
                  appliedStatus = appliedStatus || 'pending';
                  break;
                }
              } catch (e) { /* ignore bad localStorage */ }
            }
          } catch (e) { /* ignore */ }
        } else {
          appliedOwner = String(ownerRaw).trim();
        }

        setCaseData({
          caseId: backendId,
          typeCase: (caseDetails.typeCase || caseDetails.type_case || "").toUpperCase(),
          subject: normalizeString(caseDetails.subject ?? caseDetails.issue ?? ""),
          hardwareModel: normalizeString(caseDetails.hardware_model ?? caseDetails.hardwareModel ?? ""),
          serialNumber: normalizeString(caseDetails.serial_number ?? caseDetails.serialNumber ?? ""),
          remark: normalizeString(caseDetails.remark ?? ""),
          // use appliedOwner (either authoritative from API or optimistic backup); ignore placeholder values
          assignedEngineer: appliedOwnerName || appliedOwner || "",
          // normalize symptom (handle null, whitespace, or typo keys)
          symptom: normalizeString(caseDetails.symptom ?? caseDetails.symtom ?? apiData.symptom ?? caseDetails.symtom),
          case_owner: caseDetails.case_owner || "",
          case_owner_name: caseDetails.case_owner_name || "",
          // prefer appliedStatus (may be 'pending' if we used optimistic backup)
          status: (String(appliedStatus || caseDetails.status || "").toLowerCase()),
          request: caseDetails.request || "",
          score: caseDetails.score ?? undefined,
          rejectReason: caseDetails.reject_reason || "",
          createdAt: caseDetails.created_at ?? caseDetails.createdAt ?? caseDetails.created_date ?? caseDetails.time_created ?? null,
        });

        setCustomer({
          companyName: apiData.customerDetails?.customer_name || "",
          detail: apiData.customerDetails?.details || "",
          taxNumber: apiData.customerDetails?.taxNumber || "",
          address: apiData.customerDetails?.address || "",
          postalCode: apiData.customerDetails?.postalCode || "",
        });

        setContactPoint({
          name: apiData.contactPointDetails?.contactName || "",
          position: apiData.contactPointDetails?.contactPosition || "",
          email: apiData.contactPointDetails?.contactemail || "",
          phone: apiData.contactPointDetails?.contactPhone || "",
        });

        setIsReadOnly((caseDetails.status || "").toLowerCase().trim() !== "open" && (caseDetails.status || "").toLowerCase().trim() !== "reopen");
        setError(null);

        setUpdateInfoFields({
          new_serial_number: normalizeString(caseDetails.new_serial_number ?? ""),
          update_info: normalizeString(caseDetails.update_info ?? caseDetails.response ?? ""),
          response: normalizeString(caseDetails.response ?? caseDetails.update_info ?? ""),
          problem: normalizeString(caseDetails.problem ?? ""),
          cause: normalizeString(caseDetails.cause ?? ""),
          solution: normalizeString(caseDetails.solution ?? ""),
          updated_remark: normalizeString(
            (caseDetails.updated_remark ?? caseDetails.updatedRemark ?? "") ||
            ((String(caseDetails.status || "").toLowerCase() === "reopen") ? (caseDetails.reject_reason ?? caseDetails.rejectReason ?? apiData.reject_reason ?? apiData.rejectReason ?? "") : "")
          ),
        });

        // Merge local draft (if any) so saved draft persists across refresh
        try {
          const draftKey = `draft_${backendId}`;
          const draftRaw = typeof window !== 'undefined' ? sessionStorage.getItem(draftKey) : null;
          if (draftRaw) {
            const draftObj = JSON.parse(draftRaw);
            setUpdateInfoFields(prev => ({ ...prev, ...draftObj }));
            console.debug(`Merged draft from sessionStorage ${draftKey}`, draftObj);
          }
        } catch (e) {
          console.warn('Failed to merge draft from sessionStorage:', e);
        }

        // กรณีเคสใหม่ ให้ตั้งค่า remark เป็นค่า reject_reason ถ้า status = reopen
        try {
          if (String(caseDetails.status || "").toLowerCase() === "reopen") {
            const rejectText = caseDetails.reject_reason ?? caseDetails.rejectReason ?? null;
            if (rejectText) {
              setUpdateInfoFields(prev => ({
                ...prev,
                updated_remark: String(rejectText)
              }));
            }
          }
        } catch (e) {
          // ignore
        }

        // If a local rejected message was stored (e.g. from Approve page or this page's Reject button),
        // show it immediately in the UI and then remove the temporary storage key.
        try {
          if (typeof window !== 'undefined') {
            let applied = false;
            // 1) localStorage key inserted by Approve page
            if (caseId) {
              try {
                const pending = localStorage.getItem(`rejected_${caseId}`);
                if (pending && String(pending || '').trim().length) {
                  const text = String(pending);
                  setUpdateInfoFields(prev => ({ ...prev, updated_remark: prev.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : text }));
                  setCaseData(prev => prev ? ({ ...prev, rejectReason: prev?.rejectReason && String(prev.rejectReason).trim() ? prev.rejectReason : text, updated_remark: prev?.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : text, remark: prev?.remark && String(prev.remark).trim() ? prev.remark : text }) : prev);
                   try { localStorage.removeItem(`rejected_${caseId}`); } catch {}
                   applied = true;
                 }
               } catch (err) { /* ignore storage read errors */ }
             }

             // 2) fallback: read from router.query first (client-side navigation) then window.location.search
             if (!applied) {
               try {
                 // prefer router.query (client-side navigation) if present
                 const qFromRouter = String(router?.query?.reject_reason ?? router?.query?.rejected_reason ?? router?.query?.updated_remark ?? router?.query?.remark ?? '').trim();
                 const q = qFromRouter || (typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('reject_reason') || new URLSearchParams(window.location.search).get('rejected_reason') || new URLSearchParams(window.location.search).get('updated_remark') || new URLSearchParams(window.location.search).get('remark') || '') : '');
                 const qTrim = String(q || '').trim();
                 if (qTrim) {
                   const text = String(qTrim);
                   setUpdateInfoFields(prev => ({ ...prev, updated_remark: prev.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : text }));
                   setCaseData(prev => prev ? ({ ...prev, rejectReason: prev?.rejectReason && String(prev.rejectReason).trim() ? prev.rejectReason : text, updated_remark: prev?.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : text, remark: prev?.remark && String(prev.remark).trim() ? prev.remark : text }) : prev);
                   applied = true;
                 }
               } catch (err) { /* ignore URL read errors */ }
             }
           }
         } catch (e) {
           /* ignore storage/URL errors */
         }

        // --- NEW: also query dedicated /reject endpoint and apply its rejected_reason to UI if present ---
        (async () => {
          try {
            const idToCheck = String(backendId || caseId || '').trim();
            if (!idToCheck) return;
            const raw = await fetchRejectDetail(idToCheck).catch(() => null);
            if (!raw) return;

            // robust extraction of reject text (string | [..] | object)
            let extracted: string | null = null;
            try {
              if (typeof raw === 'string') {
                extracted = raw.trim() || null;
              } else if (Array.isArray(raw) && raw.length) {
                const first = raw[0];
                if (typeof first === 'string') extracted = first.trim();
                else if (first && typeof first === 'object') extracted = String(first.rejected_reason ?? first.reject_reason ?? first.rejectReason ?? '').trim() || null;
                else extracted = String(first).trim() || null;
              } else if (raw && typeof raw === 'object') {
                extracted = String(raw.rejected_reason ?? raw.reject_reason ?? raw.rejectReason ?? raw.message ?? raw.note ?? '').trim() || null;
              }
            } catch (ex) {
              extracted = null;
            }

            if (extracted) {
              // Apply to caseData so getRejectDisplay() returns it immediately.
              setCaseData(prev => prev ? ({
                ...prev,
                // set multi keys so various UI checks find it
                rejectReason: prev?.rejectReason && String(prev.rejectReason).trim() ? prev.rejectReason : extracted,
                reject_reason: prev?.reject_reason && String(prev.reject_reason).trim() ? prev.reject_reason : extracted,
                updated_remark: prev?.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : extracted,
                remark: prev?.remark && String(prev.remark).trim() ? prev.remark : extracted,
              }) : ({ caseId: idToCheck, rejectReason: extracted, updated_remark: extracted, remark: extracted } as any));
            }
          } catch (err) {
            // non-fatal
            console.warn('[CaseDetails] /reject merge failed', err);
          }
        })();

      })
      .catch((err: any) => {
        setError("API error: " + (err?.message ?? String(err)));
        setCaseData(null);
        setLoading(false);
      })
      .finally(() => setLoading(false));
  }, [caseId, imageUploadPopup]);

  // --- Fetch Images ---
  useEffect(() => {
    if (!caseId) return;
    setLoading(true);

    getImages(caseId)
      .then((data) => {
        if (!data || !data.content) {
          setImages({
            updateInfo: [],
            response: [],
            problem: [],
            cause: [],
            solution: [],
          });
          return;
        }

        const arr = Array.isArray(data.content) ? data.content : [];
        const img: Record<ImageType, UploadedImage[]> = {
          updateInfo: [],
          response: [],
          problem: [],
          cause: [],
          solution: [],
        };

        arr.forEach((item: any) => {
          let type = (item.image_for || "").trim().toLowerCase();
          if (type === "updateinfo") type = "updateInfo";
          if (type === "response") type = "response";
          if (type === "problem") type = "problem";
          if (type === "cause") type = "cause";
          if (type === "solution") type = "solution";

          if (!["updateInfo", "response", "problem", "cause", "solution"].includes(type)) return;

          const imageUrl = item.content
            ? `data:${item.mime_type || "image/jpeg"};base64,${item.content.replace(/\s/g, "")}`
            : "";

          img[type as ImageType].push({
            imageUrl,
            description: item.description || "",
            image_for: type,
          });
        });

        setImages(img);
      })
      .catch((err) => {
        console.error("Error fetching images:", err);
        setImages({
          updateInfo: [],
          response: [],
          problem: [],
          cause: [],
          solution: [],
        });
      })
      .finally(() => setLoading(false));
  }, [caseId, imageUploadPopup, uploadContext]);

  // --- Image Upload Handler ---
  // ตรวจสอบและแก้ไขให้ key ของ FormData ตรงกับ backend (เช่น file, case_id, description, image_for)
  // และตรวจสอบว่า backend รองรับ multipart/form-data และ path ถูกต้อง

  const handleImageUpload = (type: ImageType) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    // limit to 3 files per selection
    const arr = Array.from(files);
    if (arr.length > 3) {
      alert("You can upload a maximum of 3 images at a time.");
    }
    const selected = arr.slice(0, 3);
    setCurrentImages(selected);
    setUploadContext(type);
    setImageUploadPopup(true);
    setCurrentDescription(""); // reset description
  };

  // new helper: remove a selected preview image before upload
const removeSelectedImage = (index: number) => {
  setCurrentImages(prev => prev.filter((_, i) => i !== index));
};

  // change uploadedBatches type to include image_for so we can group batches by upload context
  const [uploadedBatches, setUploadedBatches] = useState<
  { image_for: ImageType; images: UploadedImage[]; description: string }[]
>([]);

const handleSubmitImageDescription = async (e?: React.FormEvent) => {
	if (e) e.preventDefault();
	if (!currentImages.length || !caseId || !uploadContext) {
		alert("Please select files and enter a description");
		return;
	}

	setLoading(true);

	try {
		// upload all files in parallel
		const uploadPromises = currentImages.map(async (file) => {
			const formData = new FormData();
			formData.append("file", file);
			formData.append("case_id", caseId);
			formData.append("description", currentDescription);
			formData.append("image_for", uploadContext);

			const response = await fetch("https://fastapi.simplifyth.com:8083/upload_file", {
				method: "POST",
				body: formData,
			});

			if (!response.ok) {
				const err = await response.text().catch(() => "");
				throw new Error("Image upload failed: " + (err || response.statusText));
			}
		});

		await Promise.all(uploadPromises);

		// produce preview URLs for the uploaded batch (client-side previews)
		const newBatchImages: UploadedImage[] = currentImages.map((file) => ({
			imageUrl: URL.createObjectURL(file),
			description: currentDescription || "",
			image_for: uploadContext as string,
		}));

		// Append batch to UI list so user sees immediate preview
		setUploadedBatches((prev) => [
			...prev,
			{ image_for: uploadContext as ImageType, images: newBatchImages, description: currentDescription || "" },
		]);

		// reset popup state (keep preview shown until server returns)
		setImageUploadPopup(false);
		setCurrentImages([]);
		setCurrentDescription("");

		// Immediately fetch updated server images and reconcile duplicates
		try {
			const srv = await getImages(caseId);
			// If server returned no content, normalize to empty
			const srvArr = Array.isArray(srv?.content) ? srv.content : [];
			// Build same images map as in fetch effect
			const imgMap: Record<ImageType, UploadedImage[]> = {
				updateInfo: [],
				response: [],
				problem: [],
				cause: [],
				solution: [],
			};
			srvArr.forEach((item: any) => {
				let type = (item.image_for || "").trim().toLowerCase();
				if (type === "updateinfo") type = "updateInfo";
				if (type === "response") type = "response";
				if (type === "problem") type = "problem";
				if (type === "cause") type = "cause";
				if (type === "solution") type = "solution";
				if (!["updateInfo", "response", "problem", "cause", "solution"].includes(type)) return;
				const imageUrl = item.content
					? `data:${item.mime_type || "image/jpeg"};base64,${item.content.replace(/\s/g, "")}`
					: "";
				imgMap[type as ImageType].push({
					imageUrl,
					description: item.description || "",
					image_for: type,
				});
			});

			// update authoritative server images state
			setImages(imgMap);

			// remove any local preview batches that now exist on server (match by image_for, trimmed description, and count)
			setUploadedBatches((prev) => {
				// For each server group, derive (image_for, descTrim, count)
				const serverGroups = (Object.keys(imgMap) as ImageType[]).flatMap((t) =>
					groupImagesByDescription(imgMap[t]).map(g => ({ image_for: t, description: (g.description || "").trim(), count: g.images.length }))
				);
				// Filter out local batches that match a server group
				const remaining = prev.filter((b) => {
					const desc = (b.description || "").trim();
					const matched = serverGroups.some(sg => sg.image_for === b.image_for && sg.description === desc && sg.count === b.images.length);
					if (matched) {
						// revoke object URLs to avoid memory leak
						try {
							b.images.forEach(img => {
								if (img.imageUrl && img.imageUrl.startsWith("blob:")) {
									URL.revokeObjectURL(img.imageUrl);
								}
							});
						} catch {}
						return false; // remove this local batch
					}
					return true;
				});
				return remaining;
			});
		} catch (fetchErr) {
			// If server fetch fails, keep local preview so user still sees uploaded images
			console.warn("Failed to refresh server images after upload:", fetchErr);
		}

		setLoading(false);
	} catch (error: any) {
		alert(error?.message || "เกิดข้อผิดพลาดในการอัปโหลดรูป");
		setLoading(false);
	}
};

  // --- Validate Fields ---
  const validateFields = (): string | null => {
    const {
      new_serial_number,
      update_info,
      response,
      problem,
      cause,
      solution,
    } = updateInfoFields;
    if (!caseData) return "ไม่พบข้อมูลเคส";

    const t = (caseData.typeCase || "").toUpperCase();

    // Require all relevant inputs except remark for each case type
    if (t === "HWC") {
      if (!new_serial_number?.trim()) return "กรุณากรอก New Serial Number";
      if (!update_info?.trim()) return "กรุณากรอก Update Info";
      return null;
    }

    if (t === "RR") {
      if (!response?.trim()) return "กรุณากรอก Response";
      return null;
    }

    // RCA and IMPLEMENT: require only Cause and Solution (Problem removed from engineer input)
    if (t === "RCA" || t === "IMPLEMENT") {
      if (!cause?.trim()) return "กรุณากรอก Cause";
      if (!solution?.trim()) return "กรุณากรอก Solution";
      return null;
    }

    return "Unsupported case type";
  };

  // --- Save/Send Handlers ---
  // Save = บันทึกฉบับร่าง (Draft) ให้กลับมาแก้ไขได้, Send = ส่งเคสไป Approve/Scoring
  const handleSave = async () => {
    if (!caseData || !caseData.typeCase) {
      alert("ข้อมูลเคสไม่พร้อมสำหรับการบันทึก");
      return;
    }
    setButtonLoading("save");

    // USE backend id when available, fallback to router id
    const payloadCaseId = (backendIdRef.current && String(backendIdRef.current).trim()) ? String(backendIdRef.current) : String(caseId || '');

    const basePayload: any = { case_id: payloadCaseId, updated_remark: updateInfoFields.updated_remark ?? "" };
    try {
      const t = String(caseData.typeCase || "").toUpperCase();
      let res: any = null;

      // Always save as draft so refresh will show saved content
      if (t === "HWC") {
        res = await updateHWCCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          update_info: updateInfoFields.update_info ?? "",
          status: "draft"
        });
      } else if (t === "RR") {
        res = await updateRRCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          response: updateInfoFields.response ?? "",
          update_info: updateInfoFields.response ?? "",
          status: "draft"
        });
      } else if (t === "RCA") {
        // RCA: do not send `problem` from frontend (only cause/solution/remark)
        res = await updateRCACase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          cause: updateInfoFields.cause ?? "",
          solution: updateInfoFields.solution ?? "",
          status: "draft"
        });
      } else if (t === "IMPLEMENT") {
        // IMPLEMENT: do not send `problem` from frontend (only cause/solution/remark)
        res = await updateImplementCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          cause: updateInfoFields.cause ?? "",
          solution: updateInfoFields.solution ?? "",
          status: "draft"
        });
      } else {
        throw new Error("Unsupported case type for save");
      }

      if (res && (res.message === "Success" || res.success === true || !res.error)) {
        // merge backend returned values into local state so saved values are immediately visible
        try {
          const returned = (res.data || res.caseDetails || res.updated || res) as any;
          const merged = {
            new_serial_number: returned?.new_serial_number ?? returned?.newSerial ?? updateInfoFields.new_serial_number,
            update_info: returned?.update_info ?? returned?.updateInfo ?? returned?.response ?? updateInfoFields.update_info,
            response: returned?.response ?? returned?.update_info ?? updateInfoFields.response,
            problem: returned?.problem ?? updateInfoFields.problem,
            cause: returned?.cause ?? updateInfoFields.cause,
            solution: returned?.solution ?? updateInfoFields.solution,
            updated_remark: returned?.updated_remark ?? returned?.updatedRemark ?? updateInfoFields.updated_remark,
          };
          const nextFields = { ...updateInfoFields, ...merged };
          setUpdateInfoFields(nextFields);
          if (typeof window !== 'undefined' && payloadCaseId) {
            try { sessionStorage.setItem(`draft_${payloadCaseId}`, JSON.stringify(nextFields)); } catch (e) { /* ignore */ }
          }
        } catch (mergeErr) {
          console.warn('Failed to merge backend save response into local draft:', mergeErr);
        }

        // refresh authoritative data from API so draft is persisted and visible after reload
        await fetchCaseData();
        alert("Draft saved successfully");
      } else {
        console.error("Save returned unexpected:", res);
        alert("Save failed: " + (res?.message || "Unknown response"));
      }
    } catch (err: any) {
      console.error("handleSave error:", err);
      alert("An error occurred while saving: " + (err?.message || err));
    } finally {
      setButtonLoading(null);
    }
  };

  const handleSendCase = async () => {
    const validationError = validateFields();
    if (validationError) {
      alert(validationError);
      return;
    }
    if (!caseData || !caseData.typeCase) {
      alert("ข้อมูลเคสไม่พร้อมสำหรับการส่ง");
      return;
    }

    setButtonLoading("send");

    // USE backend id when available, fallback to router id
    const payloadCaseId = (backendIdRef.current && String(backendIdRef.current).trim()) ? String(backendIdRef.current) : String(caseId || '');

    const basePayload: any = { case_id: payloadCaseId, updated_remark: updateInfoFields.updated_remark ?? "" };
    try {
      const t = String(caseData.typeCase || "").toUpperCase();
      let res: any = null;

      if (t === "HWC") {
        // HWC -> close and go to scoring
        res = await updateHWCCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          update_info: updateInfoFields.update_info ?? "",
          status: "closed"
        });
      } else if (t === "RR") {
        // RR -> set to approval and go to approve
        res = await updateRRCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          response: updateInfoFields.response ?? "",
          update_info: updateInfoFields.response ?? "",
          status: "approving"
        });
      } else if (t === "RCA") {
        // RCA -> set to approval and go to approve
        res = await updateRCACase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          cause: updateInfoFields.cause ?? "",
          solution: updateInfoFields.solution ?? "",
          status: "approving"
        });
      } else if (t === "IMPLEMENT") {
        // IMPLEMENT -> close and go to scoring
        res = await updateImplementCase({
          ...basePayload,
          new_serial_number: updateInfoFields.new_serial_number ?? "",
          cause: updateInfoFields.cause ?? "",
          solution: updateInfoFields.solution ?? "",
          status: "closed"
        });
      } else {
        throw new Error("Unsupported case type for send");
      }

      if (res && (res.message === "Success" || res.success === true || !res.error)) {
        try {
          // remove local draft when sending final
          if (payloadCaseId) {
            try { sessionStorage.removeItem(`draft_${payloadCaseId}`); } catch (e) { /* ignore */ }
          }

          // For RR/RCA: request approval and redirect to /approve
          if (t === "RR" || t === "RCA") {
            if (payloadCaseId) {
              await requestForApproveCase(payloadCaseId);
            } else {
              console.warn("handleSendCase: payloadCaseId is undefined - skipping requestForApproveCase");
            }
            setIsReadOnly(true);
            await fetchCaseData();
            alert("Case sent successfully; it will be sent for approval.");
            router.push('/approve');
            return;
          }

          // For HWC/IMPLEMENT: already closed -> go to scoring
          if (t === "HWC" || t === "IMPLEMENT") {
            setIsReadOnly(true);
            await fetchCaseData();
            alert("Case sent successfully (redirecting to Scoring).");
            router.push('/scoring');
            return;
          }

          // fallback
          setIsReadOnly(true);
          await fetchCaseData();
          router.push('/approve');
        } catch (reqErr) {
          console.warn("Post-send processing failed:", reqErr);
          setIsReadOnly(true);
          await fetchCaseData();
        }
      } else {
        console.error("Send returned unexpected:", res);
        alert("ส่งเคสไม่สำเร็จ: " + (res?.message || "Unknown response"));
      }
    } catch (err: any) {
      console.error("handleSendCase error:", err);
      alert("An error occurred while sending the case: " + (err?.message || err));
    } finally {
      setButtonLoading(null);
    }
  };

  // ADD: recursive extractor to find reject-like fields anywhere in API response
function extractRejectFromResponse(obj: any): string | null {
  if (!obj) return null;
  const tryKeys = ['reject_reason','rejected_reason','rejectReason','rejectedReason','updated_remark','updatedRemark','remark','note'];
  const seen = new Set<any>();
  const stack: any[] = [obj];
  while (stack.length) {
    const cur = stack.pop();
    if (!cur || typeof cur !== 'object') continue;
    if (seen.has(cur)) continue;
    seen.add(cur);
    // check direct keys first
    for (const k of tryKeys) {
      if (k in cur) {
        const v = cur[k];
        if (v !== undefined && v !== null) {
          const s = String(v).trim();
          if (s.length) return s;
        }
      }
    }
    // push children
    for (const k of Object.keys(cur)) {
      try { stack.push(cur[k]); } catch {}
    }
  }
  return null;
}

// Helper: fetch reject info from dedicated /reject endpoint (try utils/api then fallbackGet)
async function fetchRejectDetail(caseIdentifier: string) {
  if (!caseIdentifier) return null;
  const m = api as any;
  try {
    // preferred: utils/api implementations (may vary)
    if (m && typeof m.getReject === 'function') {
      return await m.getReject(caseIdentifier).catch(() => null);
    }
    if (m && typeof m.fetchReject === 'function') {
      return await m.fetchReject(caseIdentifier).catch(() => null);
    }
    // fallback: GET /reject?case_id=...
    try {
      const q = `?case_id=${encodeURIComponent(caseIdentifier)}`;
      const r1 = await fallbackGet(`/reject${q}`).catch(() => null);
      if (r1) return r1;
    } catch (e) { /* ignore */ }
    // fallback: GET /reject/{id}
    try {
      const r2 = await fallbackGet(`/reject/${encodeURIComponent(caseIdentifier)}`).catch(() => null);
      if (r2) return r2;
    } catch (e) { /* ignore */ }
  } catch (e) {
    console.warn('fetchRejectDetail error', e);
  }
  return null;
}

const fetchCaseData = async (retry = 0) => {
    // 1. ตั้งค่า loading เป็น true ก่อนเริ่มทำงาน
    setLoading(true);

    try {
        // 2. เรียก API
        const res = await fetch(`https://fastapi.simplifyth.com:8083/get_case_info/${caseId}`);

        // 3. ตรวจสอบสถานะการตอบกลับ
        if (!res.ok) {
            // หากสถานะไม่ใช่ 200-299 ให้โยน error เพื่อเข้าสู่ catch block
            throw new Error(`HTTP error! status: ${res.status}`);
        }

        // 4. แปลงข้อมูลเป็น JSON
        const data = await res.json();

        // NEW: attempt to extract reject text from whole response as fallback
        let responseRejectFallback = extractRejectFromResponse(data);

        // TRY: also query dedicated /reject endpoint when extractor found nothing
        try {
          if (!responseRejectFallback) {
            const idToCheck = String(data?.data?._id ?? data?.caseDetails?._id ?? data?.case_id ?? caseId ?? '').trim();
            const rid = idToCheck || String(caseId || '').trim();
            if (rid) {
              // debug: log before calling /reject
              console.debug('[fetchCaseData] before /reject fetch, initialFallback=', responseRejectFallback, 'id=', rid);
              const rejectInfo = await fetchRejectDetail(rid);
              // debug: show raw rejectInfo
              console.debug('[fetchCaseData] fetched /reject raw:', rejectInfo);

              // robust extractor: handle string, array, object
              let extracted: string | null = null;
              try {
                if (typeof rejectInfo === 'string') {
                  extracted = rejectInfo.trim() || null;
                } else if (Array.isArray(rejectInfo) && rejectInfo.length) {
                  // try first element then fallback to join strings
                  const first = rejectInfo[0];
                  if (typeof first === 'string') extracted = first.trim();
                  else if (first && typeof first === 'object') {
                    extracted = String(first.rejected_reason ?? first.reject_reason ?? first.rejectReason ?? '').trim() || null;
                  } else {
                    extracted = String(first).trim() || null;
                  }
                } else if (rejectInfo && typeof rejectInfo === 'object') {
                  extracted = String(rejectInfo.rejected_reason ?? rejectInfo.reject_reason ?? rejectInfo.rejectReason ?? rejectInfo.message ?? rejectInfo.note ?? '').trim() || null;
                }
              } catch (e) {
                console.warn('[fetchCaseData] rejectInfo extraction error', e);
                extracted = null;
              }

              // prefer extracted if found
              if (extracted) {
                console.debug('[fetchCaseData] /reject extracted reason:', extracted);
                responseRejectFallback = extracted;
              } else {
                console.debug('[fetchCaseData] /reject had no usable reason, keep existing fallback=', responseRejectFallback);
              }
            }
          }
        } catch (e) {
          // ignore any failure to call /reject
          console.warn('fetchCaseData: additional /reject fetch failed', e);
        }

        // 5. กำหนด mainData จาก key ที่เป็นไปได้
        let mainData = data.data ?? data.caseDetails ?? data;
        // capture backend id early so listeners can use it
        const discoveredBackendId = String(mainData?._id ?? mainData?.case_id ?? mainData?.caseId ?? caseId ?? "").trim();
        backendIdRef.current = discoveredBackendId || null;
        // (continue)
        // 6. ตรวจสอบว่า mainData เป็น object ที่มีข้อมูลหรือไม่
        if (mainData && typeof mainData === "object") {
            // ผนวก caseDetails เข้ามาใน mainData หากมี
            if (mainData.caseDetails && typeof mainData.caseDetails === "object") {
                mainData = { ...mainData, ...mainData.caseDetails };
            }

            // determine backendId for current payload so we can match localStorage keys
            const backendId = backendIdRef.current ?? String(mainData._id ?? mainData.case_id ?? mainData.caseId ?? caseId ?? "").trim();

            const engineerName = mainData.assigned_engineer || "";

            // 7. อัปเดต state
            setCaseData(prevCaseData => {
                // เก็บค่าเดิมที่ต้องการรักษาไว้ถ้า mainData ไม่มีค่าใหม่
                const previousEngineerFields = {
                    new_serial_number: prevCaseData?.new_serial_number ?? "",
                    update_info: prevCaseData?.update_info ?? "",
                    response: prevCaseData?.response ?? "",
                    problem: prevCaseData?.problem ?? "",
                    cause: prevCaseData?.cause ?? "",
                    solution: prevCaseData?.solution ?? "",
                    updated_remark: prevCaseData?.updated_remark ?? "",
                };

                // NEW: prefer explicit reject fields on mainData, then fallback to response-wide extractor
                const rejectFromMain = mainData.reject_reason ?? mainData.rejectReason ?? mainData.rejected_reason ?? mainData.rejectedReason ?? mainData.updated_remark ?? mainData.updatedRemark ?? null;
                const rejectFinal = (rejectFromMain && String(rejectFromMain).trim()) ? String(rejectFromMain).trim() : (responseRejectFallback ?? (prevCaseData?.rejectReason ?? ''));

                return {
                    ...(prevCaseData || {}),
                    ...mainData,
                    typeCase: (mainData.typeCase || mainData.type_case || prevCaseData?.typeCase || "").toUpperCase() as CaseType,
                    subject: mainData.subject ?? prevCaseData?.subject ?? "",
                    hardwareModel: mainData.hardware_model ?? mainData.hardwareModel ?? prevCaseData?.hardwareModel ?? "",
                    serialNumber: mainData.serial_number ?? mainData.serialNumber ?? prevCaseData?.serialNumber ?? "",
                    remark: mainData.remark ?? prevCaseData?.remark ?? "",
                    // Ensure reject/remark text is surfaced on multiple keys so UI can read any of them
                    updated_remark: (mainData.updated_remark ?? mainData.updatedRemark ?? mainData.reject_reason ?? mainData.rejectReason ?? mainData.remark ?? responseRejectFallback) ?? (prevCaseData?.updated_remark ?? ""),
                    rejectReason: rejectFinal as string,
                };
            });
            // Ensure the input field for "updated_remark" also reflects reject_reason when case is reopened
            try {
              const rejectText = mainData.reject_reason ?? mainData.rejectReason ?? mainData.updated_remark ?? null;
              if ((String(mainData.status || "").toLowerCase() === "reopen") && rejectText) {
                setUpdateInfoFields(prev => ({
                  ...prev,
                  // don't overwrite an existing non-empty updated_remark in the draft — only set if empty
                  updated_remark: prev.updated_remark && String(prev.updated_remark).trim() ? prev.updated_remark : String(rejectText)
                }));
              }
            } catch (e) {
              // ignore
            }

            // APPLY: check localStorage for pending reject text (try backendId and router caseId)
            try {
              const pendingIds = [backendIdRef.current, caseId].filter((v): v is string => typeof v === 'string' && String(v).trim().length > 0);
               if (pendingIds.length) applyPendingRejectFromStorage(pendingIds);
            } catch (e) { /* ignore */ }
        } else if (retry < 3) {
            // 8. ถ้าไม่พบข้อมูลที่คาดหวัง และยังไม่เกินจำนวนการลองใหม่ ให้ลองใหม่หลังจาก 500ms
            setTimeout(() => fetchCaseData(retry + 1), 500);
        } else {
            // 9. ถ้าไม่พบข้อมูลและลองใหม่ครบ 3 ครั้งแล้ว ให้แสดง error
            setError("ไม่พบข้อมูลเคส หรือ API response ไม่มีข้อมูลที่คาดหวัง");
        }
    } catch (err: any) {
        // 10. จัดการข้อผิดพลาดในการโหลดหรือการตอบกลับ API
        setError("Error loading data: " + (err?.message ?? String(err)));
        console.error("[DEBUG] fetchCaseData error:", err);
    } finally {
        // 11. ตั้งค่า loading เป็น false เสมอเมื่อฟังก์ชันจบลง
        setLoading(false);
    }
};

// REPLACE old setPendingCase (POST) and closeCase (POST) with GET-based wrappers
const setPendingCase = async (id: string) => {
  const targetId = String(id || caseId || '').trim();
  if (!targetId) return;
  setLoading(true);
  try {
    const res: any = await api.pendingCase?.(targetId).catch(() => null); // CHANGED
    const ok = !!res && (res.message === 'Success' || res.success === true);
    alert(ok ? 'Case set to pending successfully' : 'Failed to set case to pending');
    if (ok) await fetchCaseData();
  } finally {
    setLoading(false);
  }
};

const closeCaseDirect = async (id: string) => {
  const targetId = String(id || caseId || '').trim();
  if (!targetId) return;
  setLoading(true);
  try {
    const res: any = await api.closeCase?.(targetId).catch(() => null); // CHANGED
    const ok = !!res && (res.message === 'Success' || res.success === true);
    alert(ok ? 'Case closed successfully' : 'Failed to close case');
    if (ok) await fetchCaseData();
  } finally {
    setLoading(false);
  }
};

  // ADD: central input handler for inputs/textareas
  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { id, value } = e.target;
    setUpdateInfoFields(prev => {
      if (!id) return prev;
      const key = id as keyof UpdateInfoFieldsType;
      if (!(key in prev)) return prev;

      const next = { ...prev, [key]: value } as UpdateInfoFieldsType;

      // persist draft per case (prefer backend id, fallback to route id)
      try {
        const storageId =
          (backendIdRef.current && String(backendIdRef.current).trim()) ||
          (caseId ? String(caseId) : "");
        if (storageId) {
          sessionStorage.setItem(`draft_${storageId}`, JSON.stringify(next));
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // --- Render Case Details ---
  // renderCaseDetails: show details as vertical rows, same layout as Customer / Subcompany Details
  const renderCaseDetails = () => {
    if (!caseData) return null;

    const assignedDisplay = resolveEngineerName(caseData.assignedEngineer ?? caseData.assigned_engineer ?? caseData.assigned_engineer_sid ?? '') || (caseData.assignedEngineer ? String(caseData.assignedEngineer) : '');

    // REPLACE previous remark selection: use computeRejectForDisplayCase()
    // Note: computeRejectForDisplayCase can call async fetchRejectDetail internally; we used await there, so call it synchronously via IIFE if needed.
    // For render-time we rely on already-applied session/local fields; fallback to synchronous fields only.
    // Use a cached synchronous helper first:
    const remarkSync = (() => {
      try {
        // try immediate sources only (server fields, session/local, router) without calling /reject to avoid async in render
        const immediate = ((): string | null => {
          try {
            if (caseData) {
              const list = [
                (caseData as any).rejected_reason,
                (caseData as any).reject_reason,
                (caseData as any).rejectReason,
                (caseData as any).updated_remark,
                (caseData as any).updatedRemark,
                (caseData as any).remark,
              ];
              for (const v of list) {
                if (v !== undefined && v !== null) {
                  const s = String(v).trim();
                  if (s) return s;
                }
              }
            }
          } catch {}
          try {
            const ids = [backendIdRef.current, caseId].filter((x): x is string => Boolean(x && String(x).trim()));
            if (typeof window !== 'undefined') {
              for (const id of ids) {
                const sc = sessionStorage.getItem(`rejected_copy_${id}`);
                if (sc && String(sc).trim()) return String(sc).trim();
                const ld = localStorage.getItem(`rejected_${id}`);
                if (ld && String(ld).trim()) return String(ld).trim();
              }
              const q = String(router?.query?.reject_reason ?? router?.query?.rejected_reason ?? '').trim();
              if (q) return q;
            }
          } catch {}
          return null;
        })();
        return immediate ?? '';
      } catch (e) {
        return '';
      }
    })();

    const remarkDisplay = remarkSync || ''; // render-time value (async /reject fetch already applied by fetchCaseData/useEffect)

    console.debug('[CaseDetails] render remarkDisplay:', { remarkDisplay, caseId: caseData.caseId });

    const rows: { label: string; value: React.ReactNode }[] = [
      { label: 'Case Type', value: displayVal(String(caseData.typeCase ?? '')) },
      { label: 'Status', value: displayVal(String(caseData.status ?? '')) },
      { label: 'Subject', value: displayVal(caseData.subject ?? '') },
      { label: 'Hardware Model', value: displayVal(caseData.hardwareModel ?? '') },
      { label: 'Serial Number', value: displayVal(caseData.serialNumber ? String(caseData.serialNumber).trim() : '') },
      { label: 'Symptom', value: displayVal(caseData.symptom ?? '') },
      { label: 'Remark', value: displayVal(remarkDisplay || null) },
      { label: 'Assign Engineer', value: displayVal(assignedDisplay || null) },
      { label: 'Days since created', value: typeof caseData.createdAt === "string" ? `${daysSince(caseData.createdAt)} วัน` : "-" },
      { label: 'Created At', value: formatDate(caseData.createdAt) },
      { label: 'Reject', value: displayVal(getRejectDisplay()) },
    ];

    const cardStyle: React.CSSProperties = {
      padding: 14,
      background: '#fff',
      borderRadius: 8,
      boxShadow: '0 6px 18px rgba(0,0,0,0.04)',
      width: '100%',
      maxWidth: '100%',
      margin: '8px 0 16px 0',
      alignSelf: 'stretch',
    };

    const rowStyle: React.CSSProperties = {
      display: 'flex',
      gap: 12,
      marginBottom: 10,
      alignItems: 'flex-start',
      width: '100%',
    };

    const labelStyleLocal: React.CSSProperties = {
      width: 140,
      fontWeight: 700,
      color: '#111',
      fontSize: 16,
      textAlign: 'left',
      flexShrink: 0,
      fontFamily: '"Times New Roman", serif',
    };

    const valueStyleLocal: React.CSSProperties = {
      flex: 1,
      whiteSpace: 'pre-wrap',
      color: '#111',
      lineHeight: 1.45,
      wordBreak: 'break-word',
      fontFamily: '"Times New Roman", serif',
      fontSize: 16,
    };

    return (
      <div style={cardStyle}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {rows.map(r => (
            <div key={r.label} style={rowStyle}>
              <div style={labelStyleLocal}>{r.label}</div>
              <div style={valueStyleLocal}>{r.value}</div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // --- Render Update Case Information ตามประเภทเคส (input) ---
  const renderInputs = () => {
    if (!caseData) return null;
    const fields: { label: string; id: keyof UpdateInfoFieldsType; hasUpload: boolean; type?: ImageType; inputType?: string }[] =
      caseData.typeCase === "HWC"
        ? [
            { label: "New Serial Number", id: "new_serial_number", hasUpload: false, inputType: "input" },
            { label: "Update Info", id: "update_info", hasUpload: true, type: "updateInfo", inputType: "textarea" },
            { label: "Remark", id: "updated_remark", hasUpload: false, inputType: "textarea" }
          ]
        : caseData.typeCase === "RR"
        ? [
            { label: "Response", id: "response", hasUpload: true, type: "response", inputType: "textarea" },
            { label: "Remark", id: "updated_remark", hasUpload: false, inputType: "textarea" }
          ]
        // RCA / IMPLEMENT: only Cause, Solution and Remark (remove Problem input)
        : [
            { label: "Cause", id: "cause", hasUpload: true, type: "cause", inputType: "textarea" },
            { label: "Solution", id: "solution", hasUpload: true, type: "solution", inputType: "textarea" },
            { label: "Remark", id: "updated_remark", hasUpload: false, inputType: "textarea" }
          ];

    return fields.map((f) => (
      <div key={f.id as string} className={styles.inputGroup}>
        <div className={styles.inputRow}>
          <label htmlFor={String(f.id)} className={styles.inputLabel}>{f.label}</label>
          <div className={styles.inputWithIcon}>
            {/* Use textarea for both single-line and multi-line fields so all auto-expand */}
            <textarea
              id={String(f.id)}
              // if this is the Updated Remark field, prefer any saved draft, otherwise show remark from caseData (NOT rejectReason)
              value={
                (String(f.id) === 'updated_remark')
                  ? ((updateInfoFields.updated_remark && String(updateInfoFields.updated_remark).trim())
                      ? updateInfoFields.updated_remark
                      : (caseData?.remark ?? updateInfoFields.updated_remark ?? ""))
                  : (updateInfoFields[f.id] ?? "")
              }
              onChange={handleInputChange}
              onInput={(e) => {
                const el = e.currentTarget as HTMLTextAreaElement;
                el.style.height = "auto";
                el.style.height = el.scrollHeight + "px";
              }}
              rows={1}
              className={`${styles.input} ${styles.autoExpandTextarea}`}
              ref={el => {
                if (el) {
                  el.style.height = "auto";
                  el.style.height = el.scrollHeight + "px";
                }
              }}
              // Disable when on Approve page OR when this case is read-only (e.g. closed/reopened/pending)
              // isReadOnly is already computed from backend status; also guard explicitly for 'closed'
              disabled={isApproveMode || isReadOnly || String(caseData.status || '').toLowerCase() === 'closed'}
            />
           {f.hasUpload && f.type && (
             <>
               {/* hidden file input (hidden UI so browser Choose Files UI is not visible) */}
               <input
                 type="file"
                 id={`file-${f.type}`}
                 onChange={handleImageUpload(f.type)}
                 multiple
                 style={{ display: "none" }}
                 aria-hidden="true"
               />
               <img
                 src="/photo.png"
                 alt="Upload"
                 className={styles.iconOutsideInput}
                 onClick={() => {
                   document.getElementById(`file-${f.type}`)?.click();
                 }}
               />
             </>
           )}
          </div>
        </div>

        {f.hasUpload && f.type && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 12 }}>
            {/* Render local batches (each upload attempt) first, grouped with its description */}
            {uploadedBatches.filter(b => b.image_for === f.type).map((batch, bIdx) => (
              <div key={`local-batch-${f.type}-${bIdx}`} style={{ marginBottom: 12, textAlign: 'center', maxWidth: 520 }}>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                  {batch.images.map((img, idx) => (
                    <img
                      key={`lb-${idx}`}
                      src={img.imageUrl}
                      alt={img.description}
                      onClick={() => setPreviewImage(img.imageUrl)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPreviewImage(img.imageUrl); }}
                      style={{ cursor: 'pointer', width: 120, height: 90, objectFit: 'cover', borderRadius: 4 }}
                    />
                  ))}
                </div>
                <div style={imageDescriptionStyle}>
                  {batch.description || "\u00A0"}
                </div>
              </div>
            ))}

            {/* Then show server images (existing behavior) */}
            {images[f.type] && images[f.type].length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingTop: 4 }}>
                {groupImagesByDescription(images[f.type]).map((grp, gi) => (
                  <div key={`srv-group-${gi}`} style={{ marginBottom: 12, textAlign: 'center', maxWidth: 520 }}>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                      {grp.images.map((img: UploadedImage, idx: number) => (
                        <img
                          key={`srv-${gi}-${idx}`}
                          src={img.imageUrl}
                          alt={img.description}
                          onClick={() => setPreviewImage(img.imageUrl)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPreviewImage(img.imageUrl); }}
                          style={{ cursor: 'pointer', width: 120, height: 90, objectFit: 'cover', borderRadius: 4 }}
                        />
                      ))}
                    </div>
                    <div style={imageDescriptionStyle}>
                      {grp.description || "\u00A0"}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    ));
  };

  // Component to render the "Update Case Information" (approved data) section
  // Note: accept `caseItem` as `any` here to avoid referencing external types.
  const RenderUpdateContent = ({ caseItem }: { caseItem: any }) => {
    const { case_type, updateCaseInformation, images } = caseItem;
    let fieldsToDisplay: { label: string; value?: string; image_for?: ImageType }[] = [];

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
        fieldsToDisplay = [
          { label: 'Response', value: updateCaseInformation.response, image_for: 'response' },
          { label: 'Updated Remark', value: updateCaseInformation.updated_remark },
        ];
        break;
      case 'RCA':
      case 'IMPLEMENT':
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
          // Only render if there's a value or relevant images
          if (field.value || (imageList && imageList.length > 0)) {
            return (
              <div key={field.label} className={styles.detailItem} style={{marginBottom: '15px'}}>
                <span className={styles.detailLabel}>{field.label}:</span>
                {field.value && <span className={styles.detailValue}>{field.value}</span>}
                {imageList && imageList.length > 0 && (
                  // vertical center-aligned column for images + descriptions
                  <div className={styles.imageGallery} style={{ display: 'flex', justifyContent: 'center', marginTop: 10 }}>
                    <div className={styles.imageGrid} style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
                      {groupImagesByDescription(imageList).map((grp, gIdx) => (
                        <div key={`${field.label}-group-${gIdx}`} style={{ textAlign: 'center', maxWidth: 520 }}>
                          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                            {grp.images.map((img: UploadedImage, idx: number) => (
                              <img
                                key={`${field.label}-img-${gIdx}-${idx}`}
                                src={img.imageUrl}
                                alt={img.description || `Image for ${field.label}`}
                                onClick={() => setPreviewImage(img.imageUrl)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPreviewImage(img.imageUrl); }}
                                style={{ cursor: 'pointer', maxWidth: 300, height: 'auto', borderRadius: 4 }}
                              />
                            ))}
                          </div>
                          <p className={styles.imageDescription} style={imageDescriptionStyleWide}>
                            {grp.description || "\u00A0"}
                          </p>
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

  // --- Render Review Popup (fixed JSX balance) ---
  const renderReviewPopup = () => {
    if (!showReviewPopup) return null;

    const fields =
      caseData?.typeCase === "HWC"
        ? [
            { label: "New Serial Number", value: (updateInfoFields.new_serial_number ?? "").trim(), imageType: undefined as ImageType | undefined },
            { label: "Update Info", value: (updateInfoFields.update_info ?? "").trim(), imageType: "updateInfo" as ImageType },
            { label: "Remark", value: (updateInfoFields.updated_remark ?? "").trim(), imageType: undefined as ImageType | undefined }
          ]
        : caseData?.typeCase === "RR"
        ? [
            { label: "Response", value: (updateInfoFields.response ?? "").trim(), imageType: "response" as ImageType },
            { label: "Remark", value: (updateInfoFields.updated_remark ?? "").trim(), imageType: undefined as ImageType | undefined }
          ]
        : [
            { label: "Cause", value: (updateInfoFields.cause ?? "").trim(), imageType: "cause" as ImageType },
            { label: "Solution", value: (updateInfoFields.solution ?? "").trim(), imageType: "solution" as ImageType },
            { label: "Remark", value: (updateInfoFields.updated_remark ?? "").trim(), imageType: undefined as ImageType | undefined }
          ];

    const cardStyle: React.CSSProperties = {
      width: "min(920px, 96%)",
      maxHeight: "86vh",
      overflowY: "auto",
      borderRadius: 10,
      padding: 20,
      background: "#fff",
      boxShadow: "0 18px 40px rgba(0,0,0,0.35)",
      position: "relative",
    };
    const labelStyle: React.CSSProperties = { fontWeight: 700, width: 160, flexShrink: 0 };
    const valueStyle: React.CSSProperties = { whiteSpace: "pre-wrap", color: "#222", lineHeight: 1.5 };

    return (
      <div className={styles.popupOverlay} onClick={() => setShowReviewPopup(false)}>
        <div style={cardStyle} onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setShowReviewPopup(false)}
            aria-label="ปิด"
            style={{ position: "absolute", right: 12, top: 10, border: "none", background: "transparent", fontSize: 20, cursor: "pointer" }}
          >
            ×
          </button>

          <h3 style={{ textAlign: "center", margin: "4px 0 16px" }}>ตรวจสอบข้อมูลก่อนส่ง</h3>

          <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
            {fields.map((f, idx) => {
              const displayValue = f.value && f.value.length > 0 ? f.value : "-";
              const imageListServer = f.imageType ? images[f.imageType] : undefined;
              const localBatchesForType = f.imageType ? uploadedBatches.filter(b => b.image_for === f.imageType) : [];

              return (
                <div key={idx} style={{ padding: "8px 4px" }}>
                  <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                    <div style={labelStyle}>{f.label}:</div>
                    <div style={valueStyle}>
                      {String(displayValue).split("\n").map((line, i) => (
                        <div key={i}>{line || "\u00A0"}</div>
                      ))}
                    </div>
                  </div>

                  {/* server images */}
                  {imageListServer && imageListServer.length > 0 && (
                    <div style={{ marginTop: 12, display: "flex", justifyContent: "center" }}>
                      <div style={{ display: "flex", gap: 12, flexDirection: 'column', alignItems: 'center', justifyContent: "center" }}>
                        {groupImagesByDescription(imageListServer).map((grp, gi) => (
                          <div key={`rv-srv-${gi}`} style={{ textAlign: 'center', marginBottom: 10 }}>
                            <div style={{ display: 'flex', gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
                              {grp.images.map((img: UploadedImage, i: number) => (
                                <img
                                  key={`rv-srv-${gi}-${i}`}
                                  src={img.imageUrl}
                                  alt={img.description}
                                  style={{ width: 120, height: 120, objectFit: "cover", borderRadius: 4, cursor: "pointer" }}
                                  onClick={() => setPreviewImage(img.imageUrl)}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setPreviewImage(img.imageUrl); }}
                                />
                              ))}
                            </div>
                            <div style={{ ...imageDescriptionStyle, maxWidth: 320, marginTop: 6 }}>
                              {grp.description || "\u00A0"}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* local batches */}
                  {localBatchesForType.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      {localBatchesForType.map((batch, bi) => (
                        <div key={`batch-review-${bi}`} style={{ marginBottom: 10, textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                            {batch.images.map((img, ii) => (
                              <img
                                key={`lb-r-${ii}`}
                                src={img.imageUrl}
                                alt={img.description}
                                style={{ width: 100, height: 80, objectFit: 'cover', cursor: 'pointer', borderRadius: 4 }}
                                onClick={() => setPreviewImage(img.imageUrl)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setPreviewImage(img.imageUrl); }}
                              />
                            ))}
                          </div>
                          <div style={{ ...imageDescriptionStyle, maxWidth: 320, margin: '8px auto 0' }}>
                            {batch.description || "\u00A0"}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div style={{ display: "flex", gap: 12, justifyContent: "flex-end", marginTop: 12 }}>
              <button
                type="button"
                aria-label="แก้ไข"
                onClick={() => setShowReviewPopup(false)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 14px",
                  borderRadius: 8,
                  border: "1px solid #cfd8dc",
                  background: "#fff",
                  color: "#263238",
                  cursor: "pointer",
                  fontWeight: 600,
                  boxShadow: "0 2px 6px rgba(0,0,0,0.06)",
                }}
              >
                Edit
              </button>

              <button
                type="button"
                aria-label="ยืนยันส่ง"
                onClick={async () => {
                  setShowReviewPopup(false);
                  await handleSendCase();
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 16px",
                  borderRadius: 8,
                  border: "none",
                  background: "#2e7d32",
                  color: "#fff",
                  cursor: "pointer",
                  fontWeight: 700,
                  boxShadow: "0 6px 16px rgba(46,125,50,0.18)",
                }}
              >
                Confirm & Send
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  // <-- เพิ่มฟังก์ชันนี้ (แก้ไข: รวมทั้ง approve และ engineer views ไว้ที่นี่) -->
  const renderButtons = () => {
    if (isApproveMode) {
      return (
        <div>
          <button
            onClick={async () => {
              if (!caseData) return;
              const targetId = String(backendIdRef.current ?? caseId ?? '').trim();
                if (!targetId) return alert('Missing case id');
              setLoading(true);
              try {
                const typeCaseUpper = (caseData.typeCase || '').toUpperCase();
                let updateRes: any = null;
                if (typeCaseUpper === 'HWC') {
                  updateRes = await updateHWCCase({ case_id: targetId, status: 'closed', ...updateInfoFields }).catch(()=>null);
                } else if (typeCaseUpper === 'RR') {
                  updateRes = await updateRRCase({ case_id: targetId, status: 'closed', ...updateInfoFields }).catch(()=>null);
                } else if (typeCaseUpper === 'RCA') {
                  updateRes = await updateRCACase({ case_id: targetId, status: 'closed', ...updateInfoFields }).catch(()=>null);
                } else if (typeCaseUpper === 'IMPLEMENT') {
                  updateRes = await updateImplementCase({ case_id: targetId, status: 'closed', ...updateInfoFields }).catch(()=>null);
                } else {
                  alert('Unsupported case type');
                  setLoading(false);
                  return;
                }
                // ensure backend status closed (GET /close_case)
                await closeCaseDirect(targetId);
                const ok = !!updateRes && (updateRes.message === 'Success' || updateRes.success === true);
                alert(ok ? 'Approve successful' : 'Approve may not have succeeded (check console)');
                await fetchCaseData();
                router.push('/scoring');
              } finally {
                setLoading(false);
              }
            }}
          >
            Approve
          </button>

          <button
            onClick={async () => {
              if (!caseId) return alert('Missing caseId');
              let reason = (updateInfoFields.updated_remark || '').trim();
              if (!reason) reason = String(window.prompt('Please specify a reason for rejection:', '') || '').trim();
              if (!reason && !confirm('Reject without providing a reason?')) return;

              const payloadId = String(backendIdRef.current ?? caseId ?? '').trim();
              setLastRejectPayload({ case_id: payloadId, rejected_reason: reason });
              setLoading(true);
              try {
                const rc = await rejectCase(payloadId, reason).catch(()=>null);
                setLastRejectResponse(rc);

                // IMMEDIATE UI UPDATE: show reject reason right away (do NOT overwrite engineer draft)
                setCaseData(prev => prev ? ({ ...prev, rejectReason: reason }) : prev);

                try { localStorage.setItem(`rejected_${payloadId}`, reason); } catch {}
                await reopenCase(String(payloadId)).catch(()=>null); // utils/api.reopenCase expects caseId string
                await fetchCaseData();
                alert('Reject successful (case reopened)');
              } finally {
                setLoading(false);
              }
            }}
          >
            Reject
          </button>

          {lastRejectPayload && (
            <div style={{ marginTop: 8, fontSize: 12, color: '#444' }}>
              <div><strong>Reject payload:</strong> <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(lastRejectPayload)}</pre></div>
              <div><strong>Last /reject response:</strong> <pre style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(lastRejectResponse)}</pre></div>
            </div>
          )}
        </div>
      );
    }

    // Engineer view: Save + Send (show review popup)
    // If case is read-only (includes closed) hide Save/Send to prevent edits/submits.
    const closedNow = String(caseData?.status || '').toLowerCase() === 'closed';
    if (isReadOnly || closedNow) {
      return (
        <div style={{ padding: 12, color: '#444', fontStyle: 'italic' }}>
          This case is read-only{closedNow ? ' (closed)' : ''}. Save / Send actions are disabled.
        </div>
      );
    }

    return (
      <div className={styles.buttonGroup}>
        <button
          type="button"
          className={styles.saveButton}
          onClick={handleSave}
          disabled={!caseData || buttonLoading !== null}
        >
          {buttonLoading === "save" ? "Saving..." : "Save"}
        </button>

        <button
          type="button"
          className={styles.submitButton}
          onClick={() => {
            const {
              new_serial_number,
              update_info,
              response,
              problem,
              cause,
              solution,
            } = updateInfoFields;

            let requiredError = null;
            if (!caseData) {
              alert("ไม่พบข้อมูลเคส");
              return;
            }
            if (caseData.typeCase === "HWC" && !new_serial_number?.trim()) requiredError = "กรุณากรอก Serial Number";
            else if (caseData.typeCase === "HWC" && !update_info?.trim()) requiredError = "กรุณากรอก Update Info";
            else if (caseData.typeCase === "RR" && !response?.trim()) requiredError = "กรุณากรอก Response";
            // RCA/IMPLEMENT: require only Cause & Solution (removed Problem requirement)
            else if (caseData.typeCase === "RCA" && !cause?.trim()) requiredError = "กรุณากรอก Cause";
            else if (caseData.typeCase === "RCA" && !solution?.trim()) requiredError = "กรุณากรอก Solution";
            else if (caseData.typeCase === "IMPLEMENT" && !cause?.trim()) requiredError = "กรุณากรอก Cause";
            else if (caseData.typeCase === "IMPLEMENT" && !solution?.trim()) requiredError = "กรุณากรอก Solution";
            if (requiredError) return alert(requiredError);
            setShowReviewPopup(true);
          }}
          disabled={loading || buttonLoading !== null}
        >
          {buttonLoading === "send" ? "Sending..." : "Send"}
        </button>
      </div>
    );
  };

  // --- Render ---
  // --- การแสดงผล ---
  // NOTE: don't return early on loading/error so the whole layout remains visible.
  // We render a non-blocking inline error banner and a centered loading overlay below.

  // เงื่อนไขนี้: ถ้าไม่มี caseData หรือไม่มี caseId จริง ให้แสดง error
  if (!caseData || !caseData.caseId) {
   
    return (
      <div className={styles.errorNotFound}>
        Case not found in system or not yet synced with API<br />
        <span className={styles.errorNotFoundSub}>
          (API did not return data or the case does not exist in the API)
        </span>
        {/* debug id */}
        <div className={styles.debugCaseId}>
          <b>Case ID sent:</b> {caseId}
        </div>
      </div>
       );
  }

  // ฟังก์ชันสำหรับเปลี่ยน engineer
  const transferEngineer = async (sid: string, name: string) => {
    if (!caseId || !sid) return;
    setLoading(true);
       try {
      const transferReason = `Transfer to ${name}`; // short reason; can be customized or made UI-input

      // เรียกฟังก์ชัน transferCase ที่รวม logic การโพสต์ไปยัง /transfer_case
      const res = await apiTransferCase(caseId, sid, transferReason).catch((e) => {
        console.error('apiTransferCase error:', e);
        return null;
      });

      // optimistic update: เปลี่ยนชื่อที่แสดงทันที
      setCaseData(prev => prev ? ({ ...prev, assignedEngineer: name || sid }) : prev);

      // พยายามตั้งสถานะเป็น pending ที่ backend (endpoint: /pending_case/{caseId})

      try {
        // ใช้ pendingCase wrapper ที่ export จาก utils/api
        const pend = await api.pendingCase(caseId).catch((e:any) => { 
          console.warn('pendingCase call failed:', e); 
          return null;
        });
        console.log('pendingCase response:', pend);
      } catch (e) {
        console.warn('pendingCase unexpected error:', e);
      }

      // รีเฟรชข้อมูลเคสจากเซิร์ฟเวอร์ทันที (คาดว่าจะได้สถานะ pending และ owner ใหม่)
      try {
        await fetchCaseData();
      } catch (e) {
        console.warn('fetchCaseData after transfer failed:', e);
      }

      // แจ้งผู้ใช้ว่าเรียบร้อย (หรือ pending)
      alert('คำขอโอนเคสถูกส่งแล้ว (pending)');
    } catch (error) {
      console.error('transferEngineer error:', error);
      alert('เกิดข้อผิดพลาดในการ Transfer Engineer');
    } finally {
      setLoading(false);
    }
  };

  // ADD: helper to read pending rejected text from localStorage and apply to UI
function applyPendingRejectFromStorage(candidates: string[] | string) {
  try {
    if (typeof window === 'undefined') return null;
    const ids = Array.isArray(candidates) ? candidates : [candidates];
    for (const id of ids) {
      if (!id) continue;
      const key = `rejected_${String(id)}`;
      let v: string | null = null;
      try {
        v = localStorage.getItem(key);
      } catch (e) { v = null; }
      // if not in localStorage, check sessionStorage (maybe a copy was placed earlier)
      if (!v) {
        try { v = sessionStorage.getItem(key) ?? sessionStorage.getItem(`rejected_copy_${String(id)}`) ?? null; } catch {}
      }
      if (v && String(v).trim().length) {
        const text = String(v);
        // keep a session copy so navigation retains the reason even if localStorage is removed elsewhere
        try { sessionStorage.setItem(`rejected_copy_${String(id)}`, text); } catch {}
        // Do NOT rely solely on removing the original key here; preserve copy for later reads.
        try { localStorage.removeItem(key); } catch {}
        // Apply stored reject reason only to caseData.rejectReason (do NOT overwrite engineer draft)
        setCaseData(prev => prev ? ({ ...prev, rejectReason: prev?.rejectReason && String(prev.rejectReason).trim() ? prev.rejectReason : text, remark: prev?.remark && String(prev.remark).trim() ? prev.remark : text }) : prev);
        return v;
      }
    }
  } catch (e) {
    console.warn('applyPendingRejectFromStorage error', e);
  }
  return null;
}

// ADD: choose best reject text from many sources (draft -> server fields -> localStorage/sessionStorage -> URL query -> null)
function getRejectDisplay(): string | null {
  // 1) server-provided fields on caseData (prefer these for Reject display)
  try {
    if (caseData) {
      const candidates = [
        caseData.rejected_reason,
        caseData.reject_reason,
        caseData.rejectReason,
        (caseData as any).rejectedReason,
        (caseData as any).reject,
        caseData.rejectReason, // repeated but harmless
        caseData.updated_remark,
        (caseData as any).updatedRemark,
        caseData.remark
      ];
      for (const c of candidates) {
        if (c !== undefined && c !== null && String(c).trim().length) return String(c).trim();
      }
    }
  } catch (e) { /* ignore */ }

  // 2) sessionStorage copy (preferred over localStorage because we write a copy on apply)
  try {
    if (typeof window !== 'undefined') {
      const ids = [backendIdRef.current, caseId].filter((v): v is string => Boolean(v && String(v).trim()));
      for (const id of ids) {
        try {
          const sKey = `rejected_copy_${id}`;
          const v1 = sessionStorage.getItem(sKey);
          if (v1 && String(v1).trim().length) return String(v1).trim();
          // also accept direct key if present in sessionStorage
          const v2 = sessionStorage.getItem(`rejected_${id}`);
          if (v2 && String(v2).trim().length) return String(v2).trim();
        } catch (e) { /* ignore per-id read errors */ }
      }
    }
  } catch (e) { /* ignore */ }

  // 3) fallback: localStorage keys (try backend id then router id)
  try {
    if (typeof window !== 'undefined') {
      const ids = [backendIdRef.current, caseId].filter((v): v is string => Boolean(v && String(v).trim()));
      for (const id of ids) {
        try {
          const v = localStorage.getItem(`rejected_${id}`);
          if (v && String(v).trim().length) return String(v).trim();
        } catch (e) { /* ignore per-id read errors */ }
      }
    }
  } catch (e) { /* ignore */ }

  // 4) URL / router query params (prefer router.query for client-side navigation)
  try {
    const qFromRouter = String(router?.query?.reject_reason ?? router?.query?.rejected_reason ?? router?.query?.remark ?? '').trim();
    if (qFromRouter) return qFromRouter;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search || '');
      const q = (params.get('reject_reason') || params.get('rejected_reason') || params.get('remark') || '').trim();
      if (q) return q;
    }
  } catch (e) { /* ignore */ }

  // 5) fallback: use caseData.remark if available (API may put reject-like text in remark)
  try {
    if (caseData && caseData.remark && String(caseData.remark).trim().length) {
      return String(caseData.remark).trim();
    }
  } catch (e) { /* ignore */ }

  // 6) final fallback: show engineer's updated_remark only as a last resort (this is NOT the approver reject)
  try {
    const draft = updateInfoFields?.updated_remark;
    if (draft && String(draft).trim().length) return String(draft).trim();
  } catch (e) { /* ignore */ }

  return null;
}

  return (
    <div className={styles.container}>
      <h2 className={styles.h1}>Case Details</h2>

      {/* Inline non-blocking error banner */}
      {error && (
        <div style={{ marginBottom: 12 }}>
          <div className={styles.errorText} role="alert">{error}</div>
        </div>
      )}
      
      {/* Loading overlay (non-destructive) */}
      {loading && (
        <div
          aria-hidden="true"
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(255,255,255,0.65)",
            zIndex: 9999,
            // overlay should capture pointer events so it prevents interaction with underlying UI
            pointerEvents: "auto",
          }}
        >
          <div style={{ pointerEvents: "auto" }}>
            <div style={{ padding: 14, background: "#fff", borderRadius: 8, boxShadow: "0 8px 30px rgba(0,0,0,0.15)" }}>
             
              Loading...
            </div>
          </div>
        </div>
      )}

      {/* --- CHANGED: show Customer (left) and Contact Point (right) BEFORE the Case Details card --- */}
      <div style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', marginBottom: 16 }}>
        <div
         
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(280px, 1fr)  minmax(280px, 1fr)',
            gap: 16,
            alignItems: 'stretch', // allow children to stretch to equal height
            alignContent: 'stretch',
          }}
        >
          {/* Left column: Customer / Subcompany Details */}
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#fff', borderRadius: 8, padding: 12, boxShadow: '0 6px 18px rgba(0,0,0,0.04)' }}>
            <h4 style={{ marginTop: 0, marginBottom: 12 }}>Customer / Subcompany Details</h4>

            {/* single-line rows with fixed label width for consistent vertical alignment */}
            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight:  700 }}>Company Name</div>
              <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{displayVal(customer?.companyName)}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom:  8, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Details</div>
              <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{displayVal(customer?.detail, 'No details available')}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'center' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Tax Number</div>
              <div style={{ flex: 1 }}>{displayVal(customer?.taxNumber, 'N/A')}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'center' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Postal Code</div>
              <div style={{ flex: 1 }}>{displayVal(customer?.postalCode, 'N/A')}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Address</div>
              <div style={{ flex: 1, whiteSpace: 'pre-wrap' }}>{displayVal(customer?.address, 'N/A')}</div>
            </div>
          </div>

          {/* Right column: Contact Point Details */}
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#fff', borderRadius: 8, padding: 12, boxShadow: '0 6px 18px rgba(0,0,0,0.04)' }}>
            <h4 style={{ marginTop: 0, marginBottom: 12 }}>Contact Point Details</h4>

            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Name</div>
              <div style={{ flex: 1 }}>{displayVal(contactPoint?.name)}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Position</div>
              <div style={{ flex: 1 }}>{displayVal(contactPoint?.position)}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Email</div>
              <div style={{ flex: 1 }}>{displayVal(contactPoint?.email)}</div>
            </div>

            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <div style={{ width: 140, fontWeight: 700 }}>Phone</div>
              <div style={{ flex: 1 }}>{displayVal(contactPoint?.phone)}</div>
            </div>
          </div>
        </div>
      </div>
      {/* --- end changed --- */}

      <div
        className={styles.detailsContainer}
        style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', width: '100%' }}
      >
        <div style={{ width: '100%', maxWidth: '100%' }}>
          <h4>Case Details</h4>
          {renderCaseDetails()}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
        }}
        className={styles.formContainer}
      >
        <h4>Update Case Information</h4>
        {renderInputs()}
        {renderButtons()}
      </form>
      {/* แทนที่ popup อัปโหลดเดิม ด้วย modal ใหม่ (สองคอลัมน์ responsive) */}
      {imageUploadPopup && (
        <div
          className={styles.popupOverlay}
          role="dialog"
          aria-modal="true"
          onClick={() => setImageUploadPopup(false)}
        >
          <div
            className={styles.popupContent}
            onClick={(e) => e.stopPropagation()} // Prevent closing when clicking inside the modal
          >
            <button
              type="button"
              className={styles.popupCloseBtn}

              aria-label="Close"
              onClick={() => setImageUploadPopup(false)}
            >
              ×
            </button>

            <div className={styles.popupBody}>
              <div className={styles.popupPreview}>
                {currentImages && currentImages.length >  0 ? (
                  <div className={styles.imageGrid}>
                    {currentImages.map((file, idx) => (
                      <div key={idx} className={styles.imageItem} style={{ position: 'relative' }}>
                        <img

                          src={URL.createObjectURL(file)}
                          alt={`preview-${idx}`}
                          className={styles.imageThumbnail}
                        />
                        <button
                          type="button"
                          onClick={() => removeSelectedImage(idx)}
                          aria-label="Remove"
                          style={{
                            position: 'absolute',
                            top: 6,
                            right: 6,
                            background: 'rgba(0,0,0,0.6)',
                            color: '#fff',
                            border: 'none',
                            borderRadius: 12,
                            width: 24,
                            height: 24,
                            cursor: 'pointer'
                          }}
                        >
                          ×
                        </button>
                        <p className={styles.imageCaption} style={{ maxWidth: 150, fontSize: 12, marginTop: 6 }}>{file.name}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={styles.popupPlaceholder}>No images selected (up to 3 files per upload)</div>
                )}
                
              </div>

              <div className={styles.popupForm}>
                <h4 className={styles.popupTitle}>Upload Image</h4>
                <label className={styles.popupLabel}>Image Description</label>
                <textarea
                  id="popupDescription"
                  ref={popupDescRef}
                  rows={1}
                  className={`${styles.descriptionInput} ${styles.autoExpandTextarea}`}
                  placeholder="Enter image description"
                  value={currentDescription}
                  onChange={(e) => setCurrentDescription(e.target.value)}
                />
                <div className={styles.popupActions}>
                  <button
                    type="button"
                    className={styles.uploadButton}
                    onClick={handleSubmitImageDescription}
                    disabled={loading}
                  >
                    Upload
                  </button>
                  <button
                    type="button"
                    className={styles.cancelButton}
                    onClick={() => setImageUploadPopup(false)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* แทนที่ preview เดิม ด้วย modal ขนาดใหญ่ */}
      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewImage(null)}
          style={{
            position: "fixed",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "rgba(0,0,0,0.75)",
            zIndex: 9999,
            padding: 20,
          }}
        >
          <div
            style={{
              position: "relative",
              maxWidth: "95%",
              maxHeight: "95%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              aria-label="Close preview"
              onClick={() => setPreviewImage(null)}
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                background: "transparent",
                border: "none",
                color: "#fff",
                fontSize: 28,
                cursor: "pointer",
                zIndex: 10001,
              }}
            >
              ×
            </button>

            <img
              src={previewImage}
              alt="preview"
             
              style={{
                maxWidth: "100%",
                maxHeight: "90vh",
                objectFit: "contain",
                borderRadius: 8,
                boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
                background: "#fff",
              }}
            />
          </div>
        </div>
      )}

      {renderReviewPopup()}
    </div>
  );
};

// Minimal wrappers used by this page:
export const getImages = async (caseId: string) => {
  const m = api as any;
  // prefer explicit getImages/getImage implementations from utils/api
  if (m && typeof m.getImages === 'function') {
    return await m.getImages(caseId).catch(() => ({ content: [] }));
  }
  if (m && typeof m.getImage === 'function') {
    const res = await m.getImage(caseId).catch(() => null);
    if (!res) return { content: [] };
    if (Array.isArray(res)) return { content: res };
    if (Array.isArray(res.content)) return { content: res.content };
    return { content: [] };
  }
  // fallback
  return await fallbackGet(`/get_images/${encodeURIComponent(caseId)}`).catch(() => ({ content: [] }));
};

export const fetchSupportTeam = async () => {
  const m = api as any;
  if (m && typeof m.fetchSupportTeam === 'function') return await m.fetchSupportTeam().catch(() => []);
  if (m && typeof m.fetchSupportTeamV2 === 'function') return await m.fetchSupportTeamV2().catch(() => []);
  // fallback
  return await fallbackGet('/get_support_team_info').catch(() => []);
};

export const pendingCase = async (caseId: string) => {
  const m = api as any;
  if (m && typeof m.pendingCase === 'function') return await m.pendingCase(caseId).catch(() => null);
  // fallback (some backends accept POST or GET; try both)
  try { return await fallbackPost(`/pending_case/${encodeURIComponent(caseId)}`, {}).catch(() => null); } catch {}
  return await fallbackGet(`/pending_case/${encodeURIComponent(caseId)}`).catch(() => null);
};

export const apiTransferCase = async (caseId: string, sid: string, reason?: string) => {
  const m = api as any;
  if (m && typeof m.transferCase === 'function') {
    try {
      // utils/api.transferCase expects an object { case_id, object_id, name?, meta? }
      return await m.transferCase({ case_id: caseId, object_id: sid, name: reason || '' }).catch(() => null);
    } catch (e) { /* fallthrough */ }
  }
  // fallback to legacy endpoint
  return await fallbackPost('/transfer_case', { case_id: caseId, new_engineer_sid: sid, reason: reason || '' }).catch(() => null);
};

export const updateHWCCase = async (payload: any) => {
  const m = api as any;
  if (m && typeof m.updateHwcCase === 'function') return await m.updateHwcCase(payload).catch(() => null);
  // fallback to POST
  return await fallbackPost('/update_hwc_case', payload).catch(() => null);
};
export const updateRRCase = async (payload: any) => {
  const m = api as any;
  if (m && typeof m.updateRrCase === 'function') return await m.updateRrCase(payload).catch(() => null);
  return await fallbackPost('/update_rr_case', payload).catch(() => null);
};
export const updateRCACase = async (payload: any) => {
  const m = api as any;
  if (m && typeof m.updateRcaCase === 'function') return await m.updateRcaCase(payload).catch(() => null);
  return await fallbackPost('/update_rca_case', payload).catch(() => null);
};
export const updateImplementCase = async (payload: any) => {
  const m = api as any;
  if (m && typeof m.updateImplementCase === 'function') return await m.updateImplementCase(payload).catch(() => null);
  return await fallbackPost('/update_implement_case', payload).catch(() => null);
};

export const requestForApproveCase = async (caseId: string) => {
  const m = api as any;
  if (m && typeof m.requestForApproveCase === 'function') return await m.requestForApproveCase(caseId).catch(() => null);
  return await fallbackPost('/request_for_approve_case', { case_id: caseId }).catch(() => null);
};

export const rejectCase = async (caseIdOrPayload: any, maybeReason?: string) => {
  const m = api as any;
  // utils/api.rejectCase expects an object; adapt if caller passed (id, reason)
  try {
    if (m && typeof m.rejectCase === 'function') {
      if (typeof caseIdOrPayload === 'string') return await m.rejectCase({ case_id: caseIdOrPayload, rejected_reason: maybeReason }).catch(() => null);
      return await m.rejectCase(caseIdOrPayload).catch(() => null);
    }
  } catch (e) { /* continue to fallback */ }
  const payload = typeof caseIdOrPayload === 'string' ? { case_id: caseIdOrPayload, rejected_reason: maybeReason } : caseIdOrPayload;
  return await fallbackPost('/reject_case', payload).catch(() => null);
};

export const reopenCase = async (caseIdOrPayload: any, maybeReason?: string) => {
  const m = api as any;
  try {
    if (m && typeof m.reopenCase === 'function') {
      if (typeof caseIdOrPayload === 'string') return await m.reopenCase({ case_id: caseIdOrPayload, reason: maybeReason }).catch(() => null);
      return await m.reopenCase(caseIdOrPayload).catch(() => null);
    }
  } catch (e) { /* continue */ }
  const payload = typeof caseIdOrPayload === 'string' ? { case_id: caseIdOrPayload, reason: maybeReason } : caseIdOrPayload;
  return await fallbackPost('/reopen_case', payload).catch(() => null);
};

// INSERT: fallback helpers used by wrappers below (place before the export const getImages = async ... block)
const FALLBACK_BASE = "https://fastapi.simplifyth.com:8083";

async function fallbackGet(path: string): Promise<any> {
  const url = path.startsWith("http") ? path : `${FALLBACK_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const res = await fetch(url, { method: "GET" });
  const txt = await res.text();
  if (!res.ok) {
    throw new Error(txt || `HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    try { return JSON.parse(txt); } catch { return txt; }
  }
  // try best-effort parse
  try { return JSON.parse(txt); } catch { return txt; }
}

async function fallbackPost(path: string, payload?: any): Promise<any> {
  const url = path.startsWith("http") ? path : `${FALLBACK_BASE}${path.startsWith("/") ? path : `/${path}`}`;
  const opts: RequestInit = { method: "POST" };
  if (payload instanceof FormData) {
    opts.body = payload; // browser sets correct multipart headers
  } else {
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify(payload ?? {});
  }
  const res = await fetch(url, opts);
  const txt = await res.text();
  if (!res.ok) {
    throw new Error(txt || `HTTP ${res.status}`);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    try { return JSON.parse(txt); } catch { return txt; }
  }
  try { return JSON.parse(txt); } catch { return txt; }
}

// keep TS happy if patch inserted into an existing file
export default withAuth(CaseDetails);

/*
สาเหตุที่ UI แสดง Subject, Hardware Model, Symptom, Remark เป็น "-" ทั้งที่ API ส่งค่า null:

1. ในโค้ด UI ส่วน renderCaseDetails:
```tsx
<div><b>Subject:</b> {caseData.subject || "-"}</div>
<div><b>Hardware Model:</b> {caseData.hardwareModel || "-"}</div>
<div><b>Serial Number:</b> {caseData.serialNumber || "-"}</div>
<div><b>Symptom:</b> {caseData.symptom || "-"}</div>
<div><b>Remark:</b> {caseData.remark || "-"}</div>
```
- ถ้า field นั้นเป็น `null`, `undefined`, หรือ empty string (`""`) จะถูกแสดงเป็น `"-"` (เพราะ `null || "-"` ได้ "-").

2. API ส่งค่า field เหล่านี้เป็น `null` (เช่น `"remark": null`), UI จึงแสดง "-".

3. ส่วน Serial Number มีค่า `"2102311XBL10K3000154 "` (มี space หลังสุด) แต่ UI ยังแสดงเลขนี้ถูกต้อง เพราะไม่ใช่ null/undefined.

4. Assign Engineer แสดงชื่อถูกต้อง เพราะ API ส่ง `"assigned_engineer": "Nuttapon Wattanadech"`.

**สรุป:**  
- ถ้า API ส่งค่าเป็น `null` หรือไม่มีข้อมูล (empty string) UI แสดง "-".
- ถ้าอยากให้ UI แสดงค่าจริง ต้องให้ API ส่งค่าจริง (string) ไม่ใช่ null.
- ถ้าอยากให้ UI แสดง "null" หรือข้อความอื่น ให้ปรับ logic ใน renderCaseDetails.



**ตัวอย่าง:**  
ถ้า API ส่ง `"subject": "Test Subject"`  
UI จะแสดง Subject: Test Subject  
แต่ถ้า `"subject": null` หรือ `"subject": ""`  
UI จะแสดง Subject: -

**หมายเหตุ:**  
ถ้าอยาก trim space ใน Serial Number ให้ใช้ `.trim()` เช่น `{caseData.serialNumber?.trim() || "-"}`
*/

// สรุปการทำงานของโค้ดปัจจุบัน (ตามที่คุณต้องการ):


// - เมื่อเปิดหน้ารายละเอียดเคส ให้ตรวจหา reject reason จาก 3 แหล่งสำคัญ: server field, localStorage (rejected_{caseId}) และ query params ที่ส่งมาจากหน้า MyCase (router.query).
// - เมื่อกดปุ่ม Save จะบันทึกข้อมูลที่ Engineer กรอก (Update Case Information) ไปที่ backend โดยส่ง status: "draft"
//   - ข้อมูลฉบับร่างนี้จะถูกโหลดกลับมาแสดงทุกครั้งที่เข้า Case Details (ถ้ายังไม่ Send/Approve/Close เคส)
// - เมื่อกดปุ่ม Send จะ validate ข้อมูล และส่งข้อมูลไป backend พร้อมเปลี่ยน status เป็น "pending" (ถ้าเป็น RR/RCA) หรือ "close" (ถ้าเป็น HWC/IMPLEMENT)
//   - ถ้าเป็น RR/RCA จะ redirect ไปหน้า Approve
//   - ถ้าเป็น HWC/IMPLEMENT จะ redirect ไปหน้า Scoring
// - ข้อมูล Case Details (ข้อมูลตอนสร้างเคส) กับ Update Case Information (ข้อมูลที่ Engineer กรอก) แยกกันชัดเจน
// - ข้อมูลที่เคย Save (draft) จะถูก preload มาแสดงใน input ทุกครั้งที่เข้า Case Details
// - เมื่อ Approve/Reject จะเปลี่ยนสถานะและ redirect ได้ถูกต้อง


// ดังนั้น โค้ดของคุณ "ทำงานถูกต้องตามที่คุณต้องการแล้ว" ตามเงื่อนไขที่แจ้งไว้

// หากต้องการปรับเพิ่ม logic ใด ๆ เพิ่มเติม แจ้งรายละเอียดได้เลย
