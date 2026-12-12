import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import Modal from '../../components/Modal';
import PayslipView from './PayslipView';
import { TaxProjection } from './TaxPanels';
import { LopModal, LoansTab, TaxTab } from './PayrollExtras';
import { inr, monthLabel, currentMonth, STATUS_BADGE, downloadPayslipPdf } from './payrollUtils';
import { validate } from '../../utils/validators';

// HR Payroll Hub: monthly runs, salary structures and statutory rules, all stored on the server.
const TABS = [
  { id: 'runs', label: 'Payroll Runs', icon: 'fa-calculator' },
  { id: 'structures', label: 'Salary Structures', icon: 'fa-sitemap' },
  { id: 'rules', label: 'Statutory Rules', icon: 'fa-scale-balanced' },
  { id: 'loans', label: 'Loans & Advances', icon: 'fa-hand-holding-dollar' },
  { id: 'tax', label: 'TDS & Form 16', icon: 'fa-file-invoice' }
];
const errMsg = (err, fallback) => err?.response?.data?.message || fallback;
const muted = { color: 'hsl(var(--muted-foreground))' };
const small = { padding: '4px 10px', fontSize: '0.8rem' };

// ---------------- Runs ----------------
const RunsTab = () => {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(currentMonth());
  const [busy, setBusy] = useState('');
  const [openRun, setOpenRun] = useState(null); // { run, entries }
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [reopenFor, setReopenFor] = useState(null);
  const [reason, setReason] = useState('');
  const [lopOpen, setLopOpen] = useState(false);

  const loadRuns = useCallback(async () => {
    try { setRuns((await api.get('/payroll/runs')).data || []); }
    catch (err) { showToast(errMsg(err, 'Could not load payroll runs.'), 'error'); }
    finally { setLoading(false); }
  }, [showToast]);

  const loadRun = useCallback(async (id) => {
    try { setOpenRun((await api.get(`/payroll/runs/${id}`)).data); }
    catch (err) { showToast(errMsg(err, 'Could not open the run.'), 'error'); }
  }, [showToast]);

  useEffect(() => { loadRuns(); }, [loadRuns]);

  const act = async (key, fn, okText) => {
    if (busy) return;
    setBusy(key);
    try { await fn(); if (okText) showToast(okText, 'success'); }
    catch (err) { showToast(errMsg(err, 'Something went wrong. Please try again.'), 'error'); }
    finally { setBusy(''); }
  };

  const createRun = () => act('create', async () => {
    const r = await api.post('/payroll/runs', { month });
    await loadRuns();
    await loadRun(r.data._id);
  }, `Payroll for ${monthLabel(month)} calculated.`);

  const runAction = (action, label) => act(action, async () => {
    await api.post(`/payroll/runs/${openRun.run._id}/${action}`);
    await loadRun(openRun.run._id); await loadRuns();
  }, label);

  const deleteRun = async () => {
    const ok = await confirm({ title: 'Delete payroll run', message: <>Delete the <strong>{monthLabel(openRun.run.month)}</strong> payroll run and its calculations?</> });
    if (!ok) return;
    act('delete', async () => {
      await api.delete(`/payroll/runs/${openRun.run._id}`);
      setOpenRun(null); await loadRuns();
    }, 'Payroll run deleted.');
  };

  const lockRun = async () => {
    const ok = await confirm({
      title: 'Lock payroll and release payslips',
      message: <>Lock <strong>{monthLabel(openRun.run.month)}</strong>? Employees will see their payslips. Changes after this need a reopen with a reason.</>,
      confirmText: 'Yes, Lock', cancelText: 'No', danger: false
    });
    if (ok) runAction('lock', 'Payroll locked. Payslips are now visible to employees.');
  };

  const downloadWithMessage = async (kind) => {
    try {
      const res = await api.get(`/payroll/runs/${openRun.run._id}/export/${kind}`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url; a.download = `${kind}-${openRun.run.month}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      // Blob error bodies need reading to show the server's message
      let msg = 'Download failed.';
      try { msg = JSON.parse(await err.response.data.text()).message || msg; } catch { /* keep default */ }
      showToast(msg, 'error');
    }
  };

  const saveEntry = (e) => {
    e.preventDefault();
    act('entry', async () => {
      const r = await api.put(`/payroll/runs/${openRun.run._id}/entries/${editing._id}`, editing.inputs);
      setOpenRun(prev => ({ ...prev, run: { ...prev.run, totals: r.data.totals }, entries: prev.entries.map(x => (x._id === r.data.entry._id ? r.data.entry : x)) }));
      setEditing(null);
    }, 'Entry updated and recalculated.');
  };

  const reopen = (e) => {
    e.preventDefault();
    act('reopen', async () => {
      await api.post(`/payroll/runs/${reopenFor}/reopen`, { reason });
      setReopenFor(null); setReason('');
      await loadRun(openRun.run._id); await loadRuns();
    }, 'Run reopened for changes.');
  };

  const run = openRun?.run;
  const editable = run?.status === 'Calculated';
  const warningsCount = (openRun?.entries || []).filter(x => (x.warnings || []).length).length;

  return (
    <div>
      <div className="card">
        <div className="card-title">Run payroll</div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="payroll-month">Month</label>
            <input id="payroll-month" type="month" className="form-control" value={month} max={currentMonth()} onChange={e => setMonth(e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={createRun} disabled={!!busy || !month}>
            {busy === 'create' ? <><i className="fa-solid fa-spinner fa-spin"></i> Calculating…</> : <><i className="fa-solid fa-play"></i> Calculate payroll</>}
          </button>
        </div>
        <p style={{ ...muted, fontSize: '0.8rem', marginBottom: 0 }}>
          Calculates every approved employee who has a salary structure. Steps: Calculate → review and adjust → Approve → Lock (payslips released).
        </p>
      </div>

      <div className="card">
        <div className="card-title">Payroll runs</div>
        {loading ? <p style={muted}><i className="fa-solid fa-spinner fa-spin"></i> Loading…</p>
          : runs.length === 0 ? <p style={muted}>No payroll has been run yet. Set up salary structures, then calculate a month above.</p>
            : (
              <div className="table-responsive">
                <table className="custom-table">
                  <thead><tr><th>Month</th><th>Status</th><th>Employees</th><th style={{ textAlign: 'right' }}>Gross</th><th style={{ textAlign: 'right' }}>Net pay</th><th style={{ textAlign: 'right' }}>Employer cost</th><th></th></tr></thead>
                  <tbody>
                    {runs.map(r => (
                      <tr key={r._id}>
                        <td>{monthLabel(r.month)}</td>
                        <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-secondary'}`}>{r.status}</span></td>
                        <td>{r.totals?.employees || 0}</td>
                        <td style={{ textAlign: 'right' }}>{inr(r.totals?.gross)}</td>
                        <td style={{ textAlign: 'right' }}>{inr(r.totals?.net)}</td>
                        <td style={{ textAlign: 'right' }}>{inr(r.totals?.employerCost)}</td>
                        <td><button className="btn btn-secondary" style={small} onClick={() => loadRun(r._id)}>Open</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </div>

      {run && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <div className="card-title" style={{ marginBottom: 0 }}>
              {monthLabel(run.month)} <span className={`badge ${STATUS_BADGE[run.status]}`} style={{ marginLeft: 8 }}>{run.status}</span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {editable && <button className="btn btn-secondary" style={small} disabled={!!busy} onClick={() => runAction('recalculate', 'Recalculated with the latest salaries and rules.')}><i className="fa-solid fa-rotate"></i> Recalculate</button>}
              {editable && <button className="btn btn-secondary" style={small} disabled={!!busy} onClick={() => setLopOpen(true)}><i className="fa-solid fa-user-clock"></i> Loss of pay from attendance</button>}
              {editable && <button className="btn btn-primary" style={small} disabled={!!busy} onClick={() => runAction('approve', 'Payroll approved.')}><i className="fa-solid fa-check"></i> Approve</button>}
              {run.status === 'Approved' && <button className="btn btn-primary" style={small} disabled={!!busy} onClick={lockRun}><i className="fa-solid fa-lock"></i> Lock and release payslips</button>}
              {run.status !== 'Calculated' && <button className="btn btn-secondary" style={small} disabled={!!busy} onClick={() => { setReopenFor(run._id); setReason(''); }}><i className="fa-solid fa-lock-open"></i> Reopen</button>}
              {editable && <button className="btn btn-danger" style={small} disabled={!!busy} onClick={deleteRun}><i className="fa-solid fa-trash"></i> Delete</button>}
            </div>
          </div>

          <div className="metric-grid" style={{ marginTop: 16 }}>
            <div className="metric-card primary"><div><span className="metric-label">Employees</span><div className="metric-val">{run.totals?.employees || 0}</div></div></div>
            <div className="metric-card"><div><span className="metric-label">Gross</span><div className="metric-val">{inr(run.totals?.gross)}</div></div></div>
            <div className="metric-card danger"><div><span className="metric-label">Deductions</span><div className="metric-val">{inr(run.totals?.deductions)}</div></div></div>
            <div className="metric-card success"><div><span className="metric-label">Net pay</span><div className="metric-val">{inr(run.totals?.net)}</div></div></div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0 16px' }}>
            <button className="btn btn-secondary" style={small} onClick={() => downloadWithMessage('register')}><i className="fa-solid fa-file-csv"></i> Payroll register</button>
            <button className="btn btn-secondary" style={small} onClick={() => downloadWithMessage('bank')}><i className="fa-solid fa-building-columns"></i> Bank transfer file</button>
            <button className="btn btn-secondary" style={small} onClick={() => downloadWithMessage('statutory')}><i className="fa-solid fa-file-invoice"></i> PF / ESI / PT summary</button>
          </div>

          {(run.skipped || []).length > 0 && (
            <div role="note" style={{ padding: '10px 14px', borderRadius: 8, background: 'hsl(var(--warning) / 0.12)', marginBottom: 12, fontSize: '0.85rem' }}>
              <strong>Not included ({run.skipped.length}):</strong> {run.skipped.map(s => `${s.name} (${s.reason})`).join(', ')}
            </div>
          )}
          {warningsCount > 0 && <p style={{ fontSize: '0.85rem', color: 'hsl(var(--warning))' }}><i className="fa-solid fa-triangle-exclamation"></i> {warningsCount} employee(s) have warnings to review.</p>}

          <div className="table-responsive">
            <table className="custom-table">
              <thead><tr><th>Employee</th><th>Paid days</th><th style={{ textAlign: 'right' }}>Gross</th><th style={{ textAlign: 'right' }}>Deductions</th><th style={{ textAlign: 'right' }}>Net pay</th><th>Notes</th><th>Actions</th></tr></thead>
              <tbody>
                {openRun.entries.length === 0 && <tr><td colSpan="7" style={muted}>No employees in this run.</td></tr>}
                {openRun.entries.map(x => (
                  <tr key={x._id}>
                    <td><strong>{x.employeeName}</strong><br /><span style={{ ...muted, fontSize: '0.8rem' }}>{x.employeeId} · {x.dept}</span></td>
                    <td>{x.payableDays}/{x.totalDays}{x.lopDays ? <span className="badge badge-warning" style={{ marginLeft: 6 }}>LOP {x.lopDays}</span> : null}</td>
                    <td style={{ textAlign: 'right' }}>{inr(x.gross)}</td>
                    <td style={{ textAlign: 'right' }}>{inr(x.totalDeductions)}{x.tdsSource === 'auto' && <><br /><span style={{ ...muted, fontSize: '0.75rem' }}>TDS calculated</span></>}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{inr(x.net)}</td>
                    <td style={{ maxWidth: 260, minWidth: 180, fontSize: '0.8rem', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{(x.warnings || []).map(w => <div key={w} style={{ color: 'hsl(var(--warning))' }}>{w}</div>)}{x.inputs?.note}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn btn-secondary" style={{ ...small, marginRight: 6 }} onClick={() => setViewing(x)}>Payslip</button>
                      {editable && <button className="btn btn-secondary" style={small} onClick={() => setEditing({ ...x, inputs: { lopDays: 0, bonus: 0, arrears: 0, reimbursement: 0, otherDeductions: 0, otherDeductionsLabel: '', note: '', ...(x.inputs || {}), tdsOverride: x.inputs?.tdsOverride ?? '' } })}>Adjust</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(run.history || []).length > 0 && (
            <details style={{ marginTop: 12, fontSize: '0.8rem' }}>
              <summary>History</summary>
              <ul>{run.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString('en-IN')}: {h.action} by {h.by}{h.reason ? ` (${h.reason})` : ''}</li>)}</ul>
            </details>
          )}
        </div>
      )}

      {lopOpen && run && <LopModal run={run} onClose={() => setLopOpen(false)} onApplied={async () => { setLopOpen(false); await loadRun(run._id); await loadRuns(); }} />}

      <Modal isOpen={!!editing} onClose={() => setEditing(null)} title={editing ? `Adjust ${editing.employeeName} · ${monthLabel(editing.month)}` : ''} dismissible>
        {editing && (
          <form onSubmit={saveEntry}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
              {[
                ['lopDays', `Loss of pay days (max ${editing.totalDays})`, 0.5],
                ['bonus', 'Bonus (₹)', 1], ['arrears', 'Arrears (₹)', 1], ['reimbursement', 'Reimbursement (₹)', 1],
                ['otherDeductions', 'Other deductions (₹)', 1], ['tdsOverride', 'TDS this month (₹, blank = default)', 1]
              ].map(([k, label, step]) => (
                <div className="form-group" key={k} style={{ marginBottom: 0 }}>
                  <label htmlFor={`adj-${k}`}>{label}</label>
                  <input id={`adj-${k}`} type="number" min="0" step={step} max={k === 'lopDays' ? editing.totalDays : undefined} className="form-control"
                    value={editing.inputs[k]} onChange={e => setEditing(p => ({ ...p, inputs: { ...p.inputs, [k]: e.target.value } }))} />
                </div>
              ))}
            </div>
            {editing.taxProjection && <TaxProjection p={editing.taxProjection} />}
            <div className="form-group" style={{ marginTop: 12 }}>
              <label htmlFor="adj-label">Other deductions label</label>
              <input id="adj-label" className="form-control" maxLength={60} value={editing.inputs.otherDeductionsLabel} onChange={e => setEditing(p => ({ ...p, inputs: { ...p.inputs, otherDeductionsLabel: e.target.value } }))} placeholder="e.g. Salary advance recovery" />
            </div>
            <div className="form-group">
              <label htmlFor="adj-note">Note</label>
              <input id="adj-note" className="form-control" maxLength={300} value={editing.inputs.note} onChange={e => setEditing(p => ({ ...p, inputs: { ...p.inputs, note: e.target.value } }))} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy === 'entry'}>{busy === 'entry' ? 'Saving…' : 'Save and recalculate'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!viewing} onClose={() => setViewing(null)} title={viewing ? `Payslip · ${viewing.employeeName}` : ''} dismissible>
        <PayslipView entry={viewing} />
        {viewing && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn btn-primary" onClick={() => { if (!downloadPayslipPdf(viewing)) showToast('Could not create the PDF.', 'error'); }}>
              <i className="fa-solid fa-download"></i> Download PDF
            </button>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!reopenFor} onClose={() => setReopenFor(null)} title="Reopen payroll run" dismissible>
        <form onSubmit={reopen}>
          <p style={{ marginTop: 0 }}>Reopening hides this month's payslips from employees until you lock it again. The reason is kept in the run history.</p>
          <div className="form-group">
            <label htmlFor="reopen-reason">Reason</label>
            <input id="reopen-reason" className="form-control" required minLength={5} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Correct arrears for two employees" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setReopenFor(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={busy === 'reopen' || reason.trim().length < 5}>Reopen</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// ---------------- Structures ----------------
const blankComponents = (gross) => {
  const g = Number(gross) || 0;
  const basic = Math.round(g * 0.5);
  const hra = Math.round(basic * 0.4);
  return [
    { name: 'Basic', monthly: basic, pfWage: true },
    { name: 'HRA', monthly: hra, pfWage: false },
    { name: 'Special Allowance', monthly: Math.max(g - basic - hra, 0), pfWage: false }
  ];
};

const StructuresTab = () => {
  const { showToast } = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setRows((await api.get('/payroll/structures')).data || []); }
    catch (err) { showToast(errMsg(err, 'Could not load salary structures.'), 'error'); }
    finally { setLoading(false); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const filtered = useMemo(() => rows.filter(r => `${r.employee.name} ${r.employee.id} ${r.employee.dept}`.toLowerCase().includes(search.toLowerCase())), [rows, search]);

  const openForm = (row) => {
    const s = row.structure; const p = row.profile || {};
    setForm({
      employee: row.employee,
      effectiveFrom: currentMonth(),
      ctcAnnual: s?.ctcAnnual || '',
      components: s ? s.components.map(c => ({ name: c.name, monthly: c.monthly, pfWage: !!c.pfWage })) : blankComponents(0),
      pfApplicable: s ? s.pfApplicable : true, pfOnActual: !!s?.pfOnActual, esiApplicable: s ? s.esiApplicable : true,
      ptState: s?.ptState || p.workState || '', lwfState: s?.lwfState || '', tdsMonthly: s?.tdsMonthly || 0, tdsMode: s?.tdsMode || 'manual',
      profile: { pan: p.pan || '', uan: p.uan || '', esiNumber: p.esiNumber || '', bankName: p.bankName || '', accountNumber: p.accountNumber || '', ifsc: p.ifsc || '', workState: p.workState || '', taxRegime: p.taxRegime || 'new' }
    });
  };

  const gross = (form?.components || []).reduce((s, c) => s + (Number(c.monthly) || 0), 0);
  const setComp = (i, k, v) => setForm(f => ({ ...f, components: f.components.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    const p = form.profile;
    const errors = validate({ PAN: ['pan', p.pan], UAN: ['uan', p.uan], IFSC: ['ifsc', p.ifsc], 'Account number': ['bankAccount', p.accountNumber] });
    const first = Object.values(errors)[0];
    if (first) { showToast(first, 'error'); return; }
    setSaving(true);
    try {
      await api.post('/payroll/structures', {
        employeeId: form.employee.id, effectiveFrom: form.effectiveFrom, ctcAnnual: Number(form.ctcAnnual) || 0,
        components: form.components.filter(c => String(c.name).trim()).map(c => ({ ...c, monthly: Number(c.monthly) || 0 })),
        pfApplicable: form.pfApplicable, pfOnActual: form.pfOnActual, esiApplicable: form.esiApplicable,
        ptState: form.ptState, lwfState: form.lwfState, tdsMonthly: Number(form.tdsMonthly) || 0, tdsMode: form.tdsMode
      });
      await api.put(`/payroll/profiles/${form.employee.id}`, { ...p, workState: p.workState || form.ptState });
      showToast(`Salary saved for ${form.employee.name} from ${monthLabel(form.effectiveFrom)}.`, 'success');
      setForm(null); load();
    } catch (err) { showToast(errMsg(err, 'Could not save the salary structure.'), 'error'); }
    finally { setSaving(false); }
  };

  const basicShare = gross ? Math.round(form.components.filter(c => c.pfWage).reduce((s, c) => s + (Number(c.monthly) || 0), 0) / gross * 100) : 0;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <div className="card-title" style={{ marginBottom: 0 }}>Salary structures</div>
        <input className="form-control" style={{ maxWidth: 260 }} placeholder="Search employee" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search employee" />
      </div>
      {loading ? <p style={muted}><i className="fa-solid fa-spinner fa-spin"></i> Loading…</p> : (
        <div className="table-responsive" style={{ marginTop: 12 }}>
          <table className="custom-table">
            <thead><tr><th>Employee</th><th>Department</th><th style={{ textAlign: 'right' }}>Monthly gross</th><th>Effective from</th><th>Bank details</th><th></th></tr></thead>
            <tbody>
              {filtered.length === 0 && <tr><td colSpan="6" style={muted}>No employees match.</td></tr>}
              {filtered.map(r => (
                <tr key={r.employee.id}>
                  <td><strong>{r.employee.name}</strong><br /><span style={{ ...muted, fontSize: '0.8rem' }}>{r.employee.id}</span></td>
                  <td>{r.employee.dept}</td>
                  <td style={{ textAlign: 'right' }}>{r.structure ? inr(r.structure.components.reduce((s, c) => s + c.monthly, 0)) : <span className="badge badge-warning">Not set</span>}</td>
                  <td>{r.structure ? monthLabel(r.structure.effectiveFrom) : '--'}</td>
                  <td>{r.profile?.accountNumber && r.profile?.ifsc ? <span className="badge badge-success">Added</span> : <span className="badge badge-secondary">Missing</span>}</td>
                  <td><button className="btn btn-secondary" style={small} onClick={() => openForm(r)}>{r.structure ? 'Revise' : 'Set salary'}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={!!form} onClose={() => !saving && setForm(null)} title={form ? `Salary for ${form.employee.name}` : ''} dismissible>
        {form && (
          <form onSubmit={save}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="st-from">Effective from</label>
                <input id="st-from" type="month" className="form-control" required value={form.effectiveFrom} onChange={e => setForm(f => ({ ...f, effectiveFrom: e.target.value }))} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="st-ctc">Annual CTC (₹)</label>
                <input id="st-ctc" type="number" min="0" className="form-control" value={form.ctcAnnual} onChange={e => setForm(f => ({ ...f, ctcAnnual: e.target.value }))} />
              </div>
              <div className="form-group" style={{ marginBottom: 0, alignSelf: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" style={small} onClick={() => setForm(f => ({ ...f, components: blankComponents(Math.round((Number(f.ctcAnnual) || 0) / 12)) }))} disabled={!Number(form.ctcAnnual)}>
                  Split CTC/12 (50% basic)
                </button>
              </div>
            </div>

            {/* Grid instead of a table so the inputs keep a usable width inside the modal */}
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 130px 64px 40px', gap: 8, fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', color: 'hsl(var(--muted-foreground))', padding: '0 2px 6px' }}>
                <span>Component</span><span>Monthly (₹)</span><span title="Basic, DA and retaining allowance count as wages for PF">PF wage</span><span></span>
              </div>
              {form.components.map((c, i) => (
                <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 130px 64px 40px', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <input className="form-control" aria-label="Component name" value={c.name} onChange={e => setComp(i, 'name', e.target.value)} placeholder="e.g. Conveyance" />
                  <input className="form-control" aria-label="Monthly amount" type="number" min="0" value={c.monthly} onChange={e => setComp(i, 'monthly', e.target.value)} />
                  <input type="checkbox" aria-label="Counts as PF wage" checked={!!c.pfWage} onChange={e => setComp(i, 'pfWage', e.target.checked)} style={{ justifySelf: 'center', width: 18, height: 18 }} />
                  <button type="button" className="btn btn-secondary" style={small} aria-label="Remove component" onClick={() => setForm(f => ({ ...f, components: f.components.filter((_, j) => j !== i) }))}>✕</button>
                </div>
              ))}
              <button type="button" className="btn btn-secondary" style={small} onClick={() => setForm(f => ({ ...f, components: [...f.components, { name: '', monthly: 0, pfWage: false }] }))}>+ Add component</button>
            </div>
            <p style={{ fontSize: '0.85rem' }}>
              Monthly gross <strong>{inr(gross)}</strong> · Annual {inr(gross * 12)}
              {gross > 0 && basicShare < 50 && <span style={{ color: 'hsl(var(--warning))' }}> · Wage components are {basicShare}% of gross; the labour codes expect at least 50%.</span>}
            </p>

            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', margin: '8px 0' }}>
              <label><input type="checkbox" checked={form.pfApplicable} onChange={e => setForm(f => ({ ...f, pfApplicable: e.target.checked }))} /> PF applies</label>
              <label><input type="checkbox" checked={form.pfOnActual} disabled={!form.pfApplicable} onChange={e => setForm(f => ({ ...f, pfOnActual: e.target.checked }))} /> PF on actual wages (above the ceiling)</label>
              <label><input type="checkbox" checked={form.esiApplicable} onChange={e => setForm(f => ({ ...f, esiApplicable: e.target.checked }))} /> ESI applies (when gross is within the limit)</label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="st-pt">PT state</label><input id="st-pt" className="form-control" value={form.ptState} onChange={e => setForm(f => ({ ...f, ptState: e.target.value }))} placeholder="e.g. Tamil Nadu" /></div>
              <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="st-lwf">LWF state</label><input id="st-lwf" className="form-control" value={form.lwfState} onChange={e => setForm(f => ({ ...f, lwfState: e.target.value }))} /></div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="st-tdsmode">TDS (income tax)</label>
                <select id="st-tdsmode" className="form-control" value={form.tdsMode} onChange={e => setForm(f => ({ ...f, tdsMode: e.target.value }))}>
                  <option value="manual">Fixed amount each month</option>
                  <option value="auto">Calculate from tax rules</option>
                </select>
              </div>
              {form.tdsMode === 'manual' && <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="st-tds">Monthly TDS (₹)</label><input id="st-tds" type="number" min="0" className="form-control" value={form.tdsMonthly} onChange={e => setForm(f => ({ ...f, tdsMonthly: e.target.value }))} /></div>}
            </div>

            <div className="card-title" style={{ marginTop: 16, fontSize: '0.95rem' }}>Statutory and bank details</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
              {[['pan', 'PAN', 10], ['uan', 'UAN (PF)', 12], ['esiNumber', 'ESI number', 17], ['bankName', 'Bank name', 60], ['accountNumber', 'Account number', 18], ['ifsc', 'IFSC', 11]].map(([k, label, max]) => (
                <div className="form-group" key={k} style={{ marginBottom: 0 }}>
                  <label htmlFor={`pf-${k}`}>{label}</label>
                  <input id={`pf-${k}`} className="form-control" maxLength={max} value={form.profile[k]} onChange={e => setForm(f => ({ ...f, profile: { ...f.profile, [k]: e.target.value } }))} />
                </div>
              ))}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="pf-regime">Tax regime</label>
                <select id="pf-regime" className="form-control" value={form.profile.taxRegime} onChange={e => setForm(f => ({ ...f, profile: { ...f.profile, taxRegime: e.target.value } }))}>
                  <option value="new">New regime</option><option value="old">Old regime</option>
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={saving || gross <= 0}>{saving ? 'Saving…' : 'Save salary'}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ---------------- Rules ----------------
const RulesTab = () => {
  const { showToast } = useToast();
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pt, setPt] = useState({ state: '', effectiveFrom: currentMonth(), months: '', slabs: [{ min: 0, max: '', amount: '', febAmount: '' }], note: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try { setRules((await api.get('/payroll/rules')).data || []); }
    catch (err) { showToast(errMsg(err, 'Could not load statutory rules.'), 'error'); }
    finally { setLoading(false); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const describe = (r) => {
    if (r.type === 'PF') return `Employee ${r.employeeRate}%, employer ${r.employerRate}% (EPS ${r.epsRate}%), wage ceiling ${inr(r.wageCeiling)}`;
    if (r.type === 'ESI') return `Employee ${r.employeeRate}%, employer ${r.employerRate}%, gross up to ${inr(r.wageLimit)}`;
    if (r.type === 'PT') return (r.slabs || []).map(s => `${inr(s.min)}–${s.max === null || s.max === undefined ? 'above' : inr(s.max)}: ${inr(s.amount)}${s.febAmount !== null && s.febAmount !== undefined ? ` (Feb ${inr(s.febAmount)})` : ''}`).join('; ') + (r.months?.length ? ` · months ${r.months.join(', ')}` : '');
    if (r.type === 'LWF') return `Employee ${inr(r.employeeAmount)}, employer ${inr(r.employerAmount)}${r.months?.length ? ` · months ${r.months.join(', ')}` : ''}`;
    return '';
  };

  const toggle = async (r) => {
    try { await api.put(`/payroll/rules/${r._id}/active`, { active: !r.active }); load(); }
    catch (err) { showToast(errMsg(err, 'Could not update the rule.'), 'error'); }
  };

  const savePt = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await api.post('/payroll/rules', {
        type: 'PT', state: pt.state, effectiveFrom: pt.effectiveFrom, note: pt.note,
        months: String(pt.months || '').split(',').map(s => Number(s.trim())).filter(Boolean),
        slabs: pt.slabs
      });
      showToast(`Professional Tax slabs saved for ${pt.state}.`, 'success');
      setPt({ state: '', effectiveFrom: currentMonth(), months: '', slabs: [{ min: 0, max: '', amount: '', febAmount: '' }], note: '' });
      load();
    } catch (err) { showToast(errMsg(err, 'Could not save the PT slabs.'), 'error'); }
    finally { setSaving(false); }
  };

  const setSlab = (i, k, v) => setPt(p => ({ ...p, slabs: p.slabs.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));

  return (
    <div>
      <div className="card">
        <div className="card-title">Rules in use</div>
        <p style={{ ...muted, fontSize: '0.85rem', marginTop: 0 }}>
          A month uses the latest rule that started on or before it, so past months keep their old rules. PF and ESI defaults are the national rates; check them, and the PT and LWF slabs for your states, with your CA before the first live payroll.
        </p>
        {loading ? <p style={muted}><i className="fa-solid fa-spinner fa-spin"></i> Loading…</p> : (
          <div className="table-responsive">
            <table className="custom-table">
              <thead><tr><th>Type</th><th>State</th><th>From</th><th>Details</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {rules.map(r => (
                  <tr key={r._id} style={{ opacity: r.active ? 1 : 0.55 }}>
                    <td><strong>{r.type}</strong></td>
                    <td>{r.state || 'All India'}</td>
                    <td>{monthLabel(r.effectiveFrom)}</td>
                    <td style={{ fontSize: '0.85rem' }}>{describe(r)}{r.note ? <div style={{ ...muted, fontSize: '0.75rem' }}>{r.note}</div> : null}</td>
                    <td><span className={`badge ${r.active ? 'badge-success' : 'badge-secondary'}`}>{r.active ? 'Active' : 'Off'}</span></td>
                    <td><button className="btn btn-secondary" style={small} onClick={() => toggle(r)}>{r.active ? 'Switch off' : 'Switch on'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title">Add Professional Tax slabs for a state</div>
        <form onSubmit={savePt}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="pt-state">State</label><input id="pt-state" className="form-control" required value={pt.state} onChange={e => setPt(p => ({ ...p, state: e.target.value }))} placeholder="Must match the PT state on salaries" /></div>
            <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="pt-from">Effective from</label><input id="pt-from" type="month" className="form-control" required value={pt.effectiveFrom} onChange={e => setPt(p => ({ ...p, effectiveFrom: e.target.value }))} /></div>
            <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="pt-months">Deduct only in months (optional)</label><input id="pt-months" className="form-control" value={pt.months} onChange={e => setPt(p => ({ ...p, months: e.target.value }))} placeholder="e.g. 9,3 for half-yearly" /></div>
          </div>
          <table className="custom-table" style={{ marginTop: 12 }}>
            <thead><tr><th>Gross from (₹)</th><th>Gross to (₹, blank = no limit)</th><th>PT per month (₹)</th><th>February amount (optional)</th><th></th></tr></thead>
            <tbody>
              {pt.slabs.map((s, i) => (
                <tr key={i}>
                  {['min', 'max', 'amount', 'febAmount'].map(k => (
                    <td key={k}><input className="form-control" aria-label={k} type="number" min="0" required={k === 'min' || k === 'amount'} value={s[k]} onChange={e => setSlab(i, k, e.target.value)} /></td>
                  ))}
                  <td><button type="button" className="btn btn-secondary" style={small} aria-label="Remove slab" disabled={pt.slabs.length === 1} onClick={() => setPt(p => ({ ...p, slabs: p.slabs.filter((_, j) => j !== i) }))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" style={small} onClick={() => setPt(p => ({ ...p, slabs: [...p.slabs, { min: '', max: '', amount: '', febAmount: '' }] }))}>+ Add slab</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save PT slabs'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};

const PayrollHub = () => {
  const [tab, setTab] = useState('runs');
  return (
    <div>
      <div role="tablist" aria-label="Payroll sections" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        {TABS.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`btn ${tab === t.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab(t.id)}>
            <i className={`fa-solid ${t.icon}`}></i> {t.label}
          </button>
        ))}
      </div>
      {tab === 'runs' && <RunsTab />}
      {tab === 'structures' && <StructuresTab />}
      {tab === 'rules' && <RulesTab />}
      {tab === 'loans' && <LoansTab />}
      {tab === 'tax' && <TaxTab />}
    </div>
  );
};

export default PayrollHub;
