import React, { useState } from 'react';
import api from '../api';
import { useToast } from './Toast';

const REPORTS = [
  { id: 'attendance', label: 'Attendance', desc: 'Clock-in / clock-out records', range: true },
  { id: 'leave', label: 'Leave', desc: 'Leave requests in the period', range: true },
  { id: 'headcount', label: 'Headcount by department', desc: 'Current employees per department' },
  { id: 'employees', label: 'Employee list', desc: 'All employees with contact and job details' }
];
const ymd = (d) => d.toISOString().slice(0, 10);

// HR: download reports as CSV files (they open in Excel).
const ReportsExport = () => {
  const { showToast } = useToast();
  const today = new Date();
  const [from, setFrom] = useState(ymd(new Date(today.getFullYear(), today.getMonth(), 1, 12)));
  const [to, setTo] = useState(ymd(today));
  const [busy, setBusy] = useState('');

  const download = async (r) => {
    if (r.range && (!from || !to || from > to)) return showToast('Choose a From date on or before the To date.', 'warning');
    setBusy(r.id);
    try {
      const res = await api.get(`/reports/export/${r.id}`, { params: r.range ? { from, to } : {}, responseType: 'blob', timeout: 60000 });
      const name = (res.headers['content-disposition'] || '').match(/filename="([^"]+)"/)?.[1] || `${r.id}.csv`;
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      let msg = 'Could not download the report.';
      try { msg = JSON.parse(await err.response.data.text()).message || msg; } catch { /* keep default */ }
      showToast(msg, 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="card" id="reports-export" style={{ gridColumn: '1 / -1' }}>
      <div className="card-title">Download Reports</div>
      <p style={{ margin: '0 0 12px', fontSize: '0.85rem', color: 'hsl(var(--text-secondary))' }}>CSV files open in Excel or Google Sheets.</p>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center', marginBottom: '16px', fontSize: '0.85rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>From <input type="date" className="form-control" style={{ width: 'auto' }} value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>To <input type="date" className="form-control" style={{ width: 'auto' }} value={to} onChange={e => setTo(e.target.value)} /></label>
        <span style={{ color: 'hsl(var(--text-secondary))' }}>(used by Attendance and Leave)</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
        {REPORTS.map(r => (
          <div key={r.id} style={{ border: '1px solid hsl(var(--border))', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <strong style={{ fontSize: '0.9rem' }}>{r.label}</strong>
            <span style={{ fontSize: '0.8rem', color: 'hsl(var(--text-secondary))', flex: 1 }}>{r.desc}</span>
            <button type="button" className="btn btn-secondary" data-report={r.id} onClick={() => download(r)} disabled={!!busy}>
              {busy === r.id ? <><i className="fa-solid fa-spinner fa-spin"></i> Preparing…</> : <><i className="fa-solid fa-download"></i> Download CSV</>}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ReportsExport;
