import React, { useRef, useState } from 'react';
import api from '../api';
import Modal from './Modal';
import { useToast } from './Toast';

const COLUMNS = ['name', 'email', 'phone', 'aadhaar', 'department', 'designation', 'joined', 'gender', 'casual_used', 'sick_used', 'earned_used'];
const EXAMPLE = ['Asha Rao', 'asha.rao@yourcompany.com', '9876543210', '123412341234', 'Engineering', 'Software Engineer', '2025-01-15', 'Female', '2', '0', '1'];
const MAX_BYTES = 2 * 1024 * 1024;

// Small CSV reader (quotes, commas and line breaks inside quotes). Returns rows of cells.
export const parseCsv = (text) => {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  text = text.replace(/^\uFEFF/, ''); // strip a byte-order mark
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
};

const downloadText = (name, text) => {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const csvCell = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const BADGE = { ok: 'badge-success', duplicate: 'badge-warning', error: 'badge-danger' };

// HR: import many employees from the CSV template (Excel: File → Save As → CSV).
const BulkImportEmployees = ({ onImported }) => {
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState(null);
  const [preview, setPreview] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const reset = () => { setFileName(''); setRows(null); setPreview(null); setDone(null); if (fileRef.current) fileRef.current.value = ''; };
  const close = () => { if (busy) return; setOpen(false); reset(); };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    reset();
    if (!file) return;
    if (!/\.csv$/i.test(file.name)) return showToast('Choose a .csv file. In Excel use File → Save As → CSV.', 'error');
    if (file.size > MAX_BYTES) return showToast('The file is larger than 2 MB.', 'error');
    const table = parseCsv(await file.text());
    const header = (table[0] || []).map(h => h.trim().toLowerCase());
    const missing = COLUMNS.slice(0, 8).filter(c => !header.includes(c));
    if (missing.length) return showToast(`Missing column(s): ${missing.join(', ')}. Use the template.`, 'error');
    const data = table.slice(1).map(r => Object.fromEntries(header.map((h, i) => [h, (r[i] || '').trim()])));
    if (!data.length) return showToast('The file has no employee rows.', 'error');
    setFileName(file.name); setRows(data); setBusy(true);
    try {
      setPreview((await api.post('/employees/import', { rows: data, dryRun: true }, { timeout: 60000 })).data);
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not check the file.', 'error');
    } finally { setBusy(false); }
  };

  const runImport = async () => {
    setBusy(true);
    try {
      const res = await api.post('/employees/import', { rows, dryRun: false }, { timeout: 120000 });
      setDone(res.data); setPreview(res.data);
      showToast(`${res.data.created.length} employee(s) imported.`, 'success');
      onImported?.();
    } catch (err) {
      showToast(err.response?.data?.message || 'Import failed. Nothing was saved for rows that showed an error.', 'error');
    } finally { setBusy(false); }
  };

  const s = preview?.summary;
  return (
    <>
      <button type="button" className="btn btn-secondary" id="btn-bulk-import" onClick={() => setOpen(true)}><i className="fa-solid fa-file-import"></i> Import CSV</button>
      <Modal isOpen={open} onClose={close} title="Import employees" dismissible={!busy}>
        <div style={{ textAlign: 'left' }}>
        <ol style={{ margin: '0 0 12px', paddingLeft: '18px', fontSize: '0.85rem', lineHeight: 1.6 }}>
          <li>
            <button type="button" className="btn btn-secondary" style={{ padding: '2px 8px', fontSize: '0.8rem' }}
              onClick={() => downloadText('employee_import_template.csv', COLUMNS.join(',') + '\r\n' + EXAMPLE.map(csvCell).join(',') + '\r\n')}>
              <i className="fa-solid fa-download"></i> Download the template
            </button>{' '}and fill one row per employee (replace the example row).
          </li>
          <li>Dates as YYYY-MM-DD. <em>*_used</em> = leave days already taken this year (optional). In Excel save as <strong>CSV</strong>.</li>
          <li>Choose the file, check the preview, then import. Existing emails are skipped.</li>
        </ol>
        {!done && <input ref={fileRef} type="file" accept=".csv,text/csv" className="form-control" onChange={onFile} disabled={busy} aria-label="CSV file" />}
        {busy && !preview && <p style={{ fontSize: '0.85rem' }}><i className="fa-solid fa-spinner fa-spin"></i> Checking {fileName}…</p>}
        {s && (
          <div style={{ marginTop: '12px' }}>
            <p style={{ fontSize: '0.85rem', margin: '0 0 8px' }} id="import-summary">
              <strong>{fileName}</strong>: {s.total} row(s) · <span style={{ color: 'hsl(var(--success))' }}>{s.ok} {done ? 'imported' : 'ready'}</span> · {s.duplicates} skipped (duplicate) · <span style={{ color: s.errors ? 'hsl(var(--danger))' : undefined }}>{s.errors} with errors</span>
            </p>
            <div style={{ maxHeight: '240px', overflowY: 'auto', border: '1px solid hsl(var(--border))', borderRadius: '8px' }}>
              <table style={{ width: '100%', fontSize: '0.78rem', borderCollapse: 'collapse' }}>
                <thead><tr style={{ textAlign: 'left' }}><th style={{ padding: '6px' }}>Row</th><th>Email</th><th>Status</th><th>Details</th></tr></thead>
                <tbody>
                  {preview.results.map(r => (
                    <tr key={r.row} style={{ borderTop: '1px solid hsl(var(--border))' }}>
                      <td style={{ padding: '6px' }}>{r.row}</td>
                      <td style={{ overflowWrap: 'anywhere' }}>{r.email || '—'}</td>
                      <td><span className={`badge ${BADGE[r.status]}`}>{r.status === 'ok' ? (done ? 'Imported' : 'OK') : r.status === 'duplicate' ? 'Skipped' : 'Error'}</span></td>
                      <td style={{ padding: '6px' }}>{r.employeeId ? `${r.employeeId} · ` : ''}{r.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!done && (
              <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '12px', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={reset} disabled={busy}>Choose another file</button>
                <button type="button" className="btn btn-primary" id="btn-run-import" onClick={runImport} disabled={busy || !s.ok}>
                  {busy ? <><i className="fa-solid fa-spinner fa-spin"></i> Importing…</> : `Import ${s.ok} employee(s)`}
                </button>
              </div>
            )}
            {done && done.created.length > 0 && (
              <div style={{ marginTop: '12px', padding: '10px', borderRadius: '8px', background: 'hsl(var(--bg-main))', fontSize: '0.85rem' }}>
                Each new employee has a one-time password. <strong>Download it now</strong>; it is not shown again. Share each password privately.
                <div style={{ marginTop: '8px' }}>
                  <button type="button" className="btn btn-primary" id="btn-download-credentials"
                    onClick={() => downloadText('new_employee_logins.csv', 'employee_id,name,email,one_time_password\r\n' + done.created.map(c => [c.id, c.name, c.email, c.tempPassword].map(csvCell).join(',')).join('\r\n') + '\r\n')}>
                    <i className="fa-solid fa-key"></i> Download logins (CSV)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      </Modal>
    </>
  );
};

export default BulkImportEmployees;
