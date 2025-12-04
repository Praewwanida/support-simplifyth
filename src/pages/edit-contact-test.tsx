import React, { useState } from 'react';
import Navbar from '../components/navbar';
import withAuth from '../components/withAuth';
import { updateContactPoint, fetchContactListByChildId, normalizeContactList } from '../utils/api';
import styles from '../styles/layout.module.css';

const EditContactTest: React.FC = () => {
  const [customerId, setCustomerId] = useState<string>('');
  const [contactId, setContactId] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [position, setPosition] = useState<string>('');
  const [contactsJson, setContactsJson] = useState<string>(JSON.stringify([{ contactType: 'Email', contactValue: 'test@example.com', isDefault: true }], null, 2));
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [processed, setProcessed] = useState<any[]>([]); // NEW: normalized/annotated view

  // NEW helper: try to extract contact list from API response/raw shapes and normalize id/contact_id
  const extractAndNormalize = (input: any): any[] => {
    if (!input) return [];
    // try many common places
    const candidate =
      (Array.isArray(input) && input) ||
      input?.contact_list ||
      input?.contacts ||
      input?.contactPoints ||
      input?.data?.contact_list ||
      input?.data ||
      input?.raw ||
      null;

    const arr = Array.isArray(candidate) ? candidate : (Array.isArray(input?.raw) ? input.raw : []);
    if (!Array.isArray(arr)) return [];

    // normalize entries: ensure contact_id and id align (prefer contact_id)
    return arr.map((it: any) => {
      const contact_id = String(it?.contact_id ?? it?.contactId ?? it?.contact_id ?? '').trim() || undefined;
      const rawId = String(it?.id ?? it?.Id ?? it?.ID ?? '').trim() || undefined;
      const canonical = contact_id || rawId || '';
      const contacts = Array.isArray(it?.contacts) ? it.contacts.map((c: any) => ({
        contactType: c.contactType ?? c.type ?? c.contact_type ?? '',
        contactValue: c.contactValue ?? c.value ?? c.contact_value ?? c.content ?? '',
        isDefault: !!(c.isDefault ?? c.default ?? c.is_default),
      })) : [];
      return {
        // keep original for debugging
        _raw: it,
        contact_id: contact_id || '',
        id: canonical,
        name: it?.name ?? it?.contact_name ?? it?.fullname ?? '',
        position: it?.position ?? it?.job ?? it?.role ?? '',
        contacts,
      };
    });
  };

  const sendUpdate = async () => {
    setError(null);
    setResponse(null);
    if (!customerId) return setError('customerId is required');
    let contacts: any[] = [];
    try {
      contacts = JSON.parse(contactsJson);
      if (!Array.isArray(contacts)) throw new Error('contacts must be an array');
    } catch (e: any) {
      return setError('Invalid contacts JSON: ' + e.message);
    }

    const payload: any = {
      id: String(customerId).trim(),
      contact_id: contactId ? String(contactId).trim() : undefined,
      name: name || '',
      position: position || '',
      contacts: contacts.map(c => ({
        contactType: c.contactType || c.type || '',
        contactValue: c.contactValue || c.value || '',
        isDefault: !!c.isDefault,
      })),
    };

    setLoading(true);
    try {
      const res = await updateContactPoint(payload as any);
      setResponse(res);
      // NEW: compute processed view from response (support util shapes)
      const src = res?.raw ?? res;
      const out = extractAndNormalize(src);
      setProcessed(out);
    } catch (e: any) {
      setError(String(e?.message || e));
      setProcessed([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchList = async () => {
    setError(null);
    setList([]);
    if (!customerId) return setError('customerId is required to fetch list');
    setLoading(true);
    try {
      const raw = await fetchContactListByChildId(String(customerId));
      let normalized = raw;
      if (!Array.isArray(raw)) normalized = [];
      else if (raw.length > 0 && typeof (raw[0] as any).contact_id === 'undefined') {
        normalized = normalizeContactList(raw);
      }
      const listArr = Array.isArray(normalized) ? normalized : [];
      setList(listArr);
      // NEW: set processed view (ensure id/contact_id aligned)
      setProcessed(extractAndNormalize(listArr));
    } catch (e: any) {
      setError(String(e?.message || e));
      setProcessed([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.container} style={{ padding: 20 }}>
      <Navbar />
      <h2>Edit Contact Point — Test Page</h2>

      <div style={{ maxWidth: 900, marginTop: 12 }}>
        {/* CONNECT label -> input via htmlFor/id */}
        <label htmlFor="customerIdInput">Customer ID</label>
        <input id="customerIdInput" className={styles.modalInput} value={customerId} onChange={e => setCustomerId(e.target.value)} placeholder="customer id" />

        <label htmlFor="contactIdInput" style={{ marginTop: 8 }}>contact_id (optional)</label>
        <input id="contactIdInput" className={styles.modalInput} value={contactId} onChange={e => setContactId(e.target.value)} placeholder="contact_id returned by API" />

        <label htmlFor="nameInput" style={{ marginTop: 8 }}>Name</label>
        <input id="nameInput" className={styles.modalInput} value={name} onChange={e => setName(e.target.value)} placeholder="contact person name" />

        <label htmlFor="positionInput" style={{ marginTop: 8 }}>Position</label>
        <input id="positionInput" className={styles.modalInput} value={position} onChange={e => setPosition(e.target.value)} placeholder="position" />

        <label htmlFor="contactsTextarea" style={{ marginTop: 8 }}>Contacts (JSON array)</label>
        <textarea
          id="contactsTextarea"
          aria-label="Contacts JSON array"
          style={{ width: '100%', minHeight: 120, fontFamily: 'monospace', padding: 8 }}
          value={contactsJson}
          onChange={e => setContactsJson(e.target.value)}
        />

        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className={styles.alertOkButton} onClick={sendUpdate} disabled={loading}>
            {loading ? 'Sending...' : 'Send Update'}
          </button>
          <button type="button" className={styles.alertCancelButton} onClick={fetchList} disabled={loading}>
            {loading ? 'Fetching...' : 'Fetch List'}
          </button>
          <button type="button" className={styles.secondaryButton} onClick={() => { setResponse(null); setError(null); setList([]); setProcessed([]); }}>
            Clear
          </button>
        </div>

        {error && <div style={{ marginTop: 12, color: 'crimson' }}>Error: {error}</div>}

        {response && (
          <div style={{ marginTop: 12 }}>
            <h4>Update Response (raw)</h4>
            <pre style={{ maxHeight: 300, overflow: 'auto', background: '#f6f6f6', padding: 8 }}>{JSON.stringify(response, null, 2)}</pre>
          </div>
        )}

        {/* NEW: processed / normalized view */}
        {Array.isArray(processed) && processed.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <h4>Processed / Normalized View</h4>
            <div style={{ background: '#fff', padding: 8, border: '1px solid #eee' }}>
              {processed.map((p, i) => {
                const mismatch = (String(p.id || '') !== String(p.contact_id || ''));
                return (
                  <div key={i} style={{ padding: 8, borderBottom: '1px solid #f0f0f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div><strong>{p.name || '(no name)'}</strong> — {p.position || '(no position)'}</div>
                      <div style={{ fontSize: 12, color: '#444' }}>
                        id: <code>{p.id}</code> &nbsp; contact_id: <code>{p.contact_id}</code>
                      </div>
                      <div style={{ marginTop: 6 }}>
                        {Array.isArray(p.contacts) && p.contacts.map((c: any, idx: number) => (
                          <div key={idx} style={{ fontSize: 12 }}>
                            <strong>{c.contactType}</strong>: {c.contactValue} {c.isDefault ? <em style={{ color: '#118855' }}> (default)</em> : null}
                          </div>
                        ))}
                      </div>
                    </div>
                    {mismatch ? (
                      <div style={{ color: '#a33', fontWeight: 700, marginLeft: 12 }}>Mismatch</div>
                    ) : (
                      <div style={{ color: '#1976d2', fontWeight: 700, marginLeft: 12 }}>OK</div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {Array.isArray(list) && (
          <div style={{ marginTop: 12 }}>
            <h4>Authoritative Contact List</h4>
            <pre style={{ maxHeight: 300, overflow: 'auto', background: '#f6f6f6', padding: 8 }}>{JSON.stringify(list, null, 2)}</pre>
          </div>
        )}
      </div>
    </div>
  );
};

export default withAuth(EditContactTest);
