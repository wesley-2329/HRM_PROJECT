// Payroll v3 screens for HR: loss of pay from attendance, loans and advances, quarterly TDS and Form 16.
import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/Toast';
import { useConfirm } from '../../components/ConfirmDialog';
import Modal from '../../components/Modal';
import { inr, monthLabel, currentMonth, downloadForm16Pdf } from './payrollUtils';
import { currentFy } from './TaxPanels';

const errMsg = (err, fallback) => err?.response?.data?.message || fallback;
const muted = { color: 'hsl(var(--muted-foreground))' };
const small = { padding: '4px 10px', fontSize: '0.8rem' };

const saveBlob = (blob, name) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const useEmployees = () => {
  const [list, setList] = useState([]);
  useEffect(() => {
    let alive = true;
    api.get('/payroll/structures')
      .then(r => { if (alive) setList((r.data || []).map(x => x.employee).filter(Boolean)); })
      .catch(() => { if (alive) setList([]); });
    return () => { alive = false; };
  }, []);
  return list;
};

// ---------- Loss of pay from attendance (opened from a run) ----------

export const LopModal = ({ run, onClose, onApplied }) => {
  const { showToast } = useToast();
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api.get(`/payroll/runs/${run._id}/lop-suggestions`)
      .then(r => {
        if (!alive) return;
        const list = Array.isArray(r.data) ? r.data : [];
        setRows(list);
        setPicked(new Set(list.filter(x => x.lopDays !== x.currentLop).map(x => x.employeeId)));
      })
      .catch(err => { if (alive) { showToast(errMsg(err, 'Could not read attendance.'), 'error'); setRows([]); } });
    return () => { alive = false; };
  }, [run._id, showToast]);

  const toggle = (id) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const apply = async () => {
    if (!picked.size || busy) return;
    setBusy(true);
    try {
      const r = await api.post(`/payroll/runs/${run._id}/apply-lop`, { employeeIds: [...picked] });
      showToast(`Loss of pay updated for ${r.data.changed} employee(s).`, 'success');
      onApplied();
    } catch (err) { showToast(errMsg(err, 'Could not apply loss of pay.'), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <Modal isOpen onClose={onClose} title={`Loss of pay from attendance · ${monthLabel(run.month)}`} dismissible>
      <p style={{ ...muted, fontSize: '0.85rem', marginTop: 0 }}>
        A working day with no clock-in and no approved leave counts as unpaid. Weekends and holidays come from the leave policy; days after today are not counted yet. Check before applying.
      </p>
      {rows === null ? <p aria-busy="true">Reading attendance…</p> : rows.length === 0 ? <p style={muted}>No employees in this run.</p> : (
        <div className="table-responsive">
          <table className="custom-table">
            <thead><tr><th></th><th>Employee</th><th>Working days counted</th><th>Present</th><th>On leave</th><th>Absent</th><th>Now</th></tr></thead>
            <tbody>
              {rows.map(x => (
                <tr key={x.employeeId}>
                  <td><input type="checkbox" aria-label={`Apply for ${x.employeeName}`} checked={picked.has(x.employeeId)} onChange={() => toggle(x.employeeId)} /></td>
                  <td>{x.employeeName}</td>
                  <td>{x.counted} of {x.workingDays}</td>
                  <td>{x.present}</td>
                  <td>{x.leave}</td>
                  <td title={(x.absentDates || []).join(', ')}><strong>{x.lopDays}</strong></td>
                  <td>{x.currentLop}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
        <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={!picked.size || busy} onClick={apply}>{busy ? 'Applying…' : `Apply to ${picked.size} employee(s)`}</button>
      </div>
    </Modal>
  );
};

// ---------- Loans and advances ----------

const STATUS_BADGE = { Active: 'badge-info', Closed: 'badge-success', Cancelled: 'badge-warning' };

export const LoansTab = () => {
  const { showToast } = useToast();
  const employees = useEmployees();
  const [loans, setLoans] = useState(null);
  const [form, setForm] = useState(null);
  const [ending, setEnding] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setLoans((await api.get('/payroll/loans')).data || []); }
    catch (err) { showToast(errMsg(err, 'Could not load loans.'), 'error'); setLoans([]); }
  }, [showToast]);
  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api.post('/payroll/loans', form);
      showToast('Saved. Recovery starts in the payroll run for the start month.', 'success');
      setForm(null);
      await load();
    } catch (err) { showToast(errMsg(err, 'Could not save.'), 'error'); }
    finally { setBusy(false); }
  };

  const end = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api.put(`/payroll/loans/${ending.loan._id}/status`, { status: ending.status, note: ending.note });
      showToast(`Marked ${ending.status.toLowerCase()}.`, 'success');
      setEnding(null);
      await load();
    } catch (err) { showToast(errMsg(err, 'Could not update.'), 'error'); }
    finally { setBusy(false); }
  };

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="card-title" style={{ marginBottom: 0 }}>Loans and salary advances</div>
        <button className="btn btn-primary" style={small} onClick={() => setForm({ employeeId: '', kind: 'Loan', principal: '', instalment: '', startMonth: currentMonth(), reason: '' })}>
          <i className="fa-solid fa-plus"></i> New loan or advance
        </button>
      </div>
      <p style={{ ...muted, fontSize: '0.85rem' }}>The monthly instalment is deducted in each payroll run from the start month until the balance is recovered. The balance counts locked months only.</p>
      {loans === null ? <p aria-busy="true">Loading…</p> : loans.length === 0 ? <p style={muted}>No loans or advances yet.</p> : (
        <div className="table-responsive">
          <table className="custom-table">
            <thead><tr><th>Employee</th><th>Type</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Instalment</th><th>From</th><th style={{ textAlign: 'right' }}>Recovered</th><th style={{ textAlign: 'right' }}>Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {loans.map(l => (
                <tr key={l._id}>
                  <td><strong>{l.employeeName}</strong><br /><span style={{ ...muted, fontSize: '0.8rem' }}>{l.employeeId}{l.reason ? ` · ${l.reason}` : ''}</span></td>
                  <td>{l.kind}</td>
                  <td style={{ textAlign: 'right' }}>{inr(l.principal)}</td>
                  <td style={{ textAlign: 'right' }}>{inr(l.instalment)}</td>
                  <td>{monthLabel(l.startMonth)}</td>
                  <td style={{ textAlign: 'right' }}>{inr(l.recovered)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{l.status === 'Active' ? inr(l.balance) : '—'}</td>
                  <td><span className={`badge ${STATUS_BADGE[l.status] || ''}`}>{l.status}</span></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {l.status === 'Active' && <>
                      <button className="btn btn-secondary" style={{ ...small, marginRight: 6 }} onClick={() => setEnding({ loan: l, status: 'Closed', note: '' })}>Close</button>
                      <button className="btn btn-secondary" style={small} onClick={() => setEnding({ loan: l, status: 'Cancelled', note: '' })}>Cancel</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={!!form} onClose={() => setForm(null)} title="New loan or advance" dismissible>
        {form && (
          <form onSubmit={save}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="ln-emp">Employee</label>
                <select id="ln-emp" className="form-control" required value={form.employeeId} onChange={e => setForm(f => ({ ...f, employeeId: e.target.value }))}>
                  <option value="">Choose…</option>
                  {employees.map(e => <option key={e.id} value={e.id}>{e.name} ({e.id})</option>)}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="ln-kind">Type</label>
                <select id="ln-kind" className="form-control" value={form.kind} onChange={e => setForm(f => ({ ...f, kind: e.target.value }))}>
                  <option>Loan</option><option>Advance</option>
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="ln-amt">Amount (₹)</label><input id="ln-amt" type="number" min="1" step="1" required className="form-control" value={form.principal} onChange={e => setForm(f => ({ ...f, principal: e.target.value }))} /></div>
              <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="ln-emi">Monthly instalment (₹)</label><input id="ln-emi" type="number" min="1" step="1" required className="form-control" value={form.instalment} onChange={e => setForm(f => ({ ...f, instalment: e.target.value }))} /></div>
              <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="ln-start">Recover from</label><input id="ln-start" type="month" required className="form-control" value={form.startMonth} onChange={e => setForm(f => ({ ...f, startMonth: e.target.value }))} /></div>
            </div>
            <div className="form-group" style={{ marginTop: 12 }}><label htmlFor="ln-reason">Reason</label><input id="ln-reason" maxLength={300} className="form-control" value={form.reason} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} /></div>
            {Number(form.principal) > 0 && Number(form.instalment) > 0 && (
              <p style={{ ...muted, fontSize: '0.85rem' }}>Recovered in {Math.ceil(Number(form.principal) / Number(form.instalment))} month(s).</p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setForm(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={!!ending} onClose={() => setEnding(null)} title={ending ? `${ending.status === 'Closed' ? 'Close' : 'Cancel'} ${ending.loan.kind.toLowerCase()} · ${ending.loan.employeeName}` : ''} dismissible>
        {ending && (
          <form onSubmit={end}>
            <p style={{ fontSize: '0.9rem' }}>{ending.status === 'Closed' ? 'No more instalments will be deducted. Use this when the balance was repaid outside payroll or written off.' : 'Use this when the entry was a mistake. Instalments already in locked months stay as they are.'}</p>
            <div className="form-group"><label htmlFor="ln-note">Note (required)</label><input id="ln-note" required maxLength={300} className="form-control" value={ending.note} onChange={e => setEnding(x => ({ ...x, note: e.target.value }))} /></div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setEnding(null)}>Back</button>
              <button type="submit" className="btn btn-primary" disabled={busy || !ending.note.trim()}>Confirm</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ---------- Income tax: quarterly TDS export and Form 16 per employee ----------

export const TaxTab = () => {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const employees = useEmployees();
  const [fy, setFy] = useState(currentFy());
  const [quarter, setQuarter] = useState('Q3');
  const [employeeId, setEmployeeId] = useState('');
  const [statement, setStatement] = useState(null);

  const fyOptions = (() => { const y = Number(currentFy().slice(0, 4)); return [y - 1, y].map(s => `${s}-${String((s + 1) % 100).padStart(2, '0')}`); })();

  const exportQuarter = async () => {
    try {
      const res = await api.get(`/payroll/tds-quarter?fy=${fy}&quarter=${quarter}`, { responseType: 'blob' });
      saveBlob(res.data, `tds-${fy}-${quarter}.csv`);
    } catch (err) {
      let msg = 'Download failed.';
      try { msg = JSON.parse(await err.response.data.text()).message || msg; } catch { /* keep default */ }
      showToast(msg, 'error');
    }
  };

  const loadStatement = async (id) => {
    setEmployeeId(id);
    setStatement(null);
    if (!id) return;
    try { setStatement((await api.get(`/payroll/tax-statement/${id}?fy=${fy}`)).data); }
    catch (err) { showToast(errMsg(err, 'Could not load the tax statement.'), 'error'); }
  };

  const pdf = async () => {
    if (statement.balance > 0) {
      const ok = await confirm({ title: 'Tax still due', message: `Tax for the year is ${inr(statement.tax?.total)} but TDS deducted is ${inr(statement.tdsDeducted)}. Download anyway?`, confirmText: 'Download', danger: false });
      if (!ok) return;
    }
    if (!downloadForm16Pdf(statement)) showToast('Could not create the PDF.', 'error');
  };

  return (
    <div className="dashboard-layout">
      <div className="card">
        <div className="card-title">Quarterly TDS (Form 24Q data)</div>
        <p style={{ ...muted, fontSize: '0.85rem', marginTop: 0 }}>Salary and TDS per employee per month from locked payroll, with PAN. Import into the return-preparation utility or send to your CA. Months not yet locked are listed at the end of the file.</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="tx-fy">Financial year</label>
            <select id="tx-fy" className="form-control" value={fy} onChange={e => { setFy(e.target.value); setStatement(null); setEmployeeId(''); }}>{fyOptions.map(f => <option key={f}>{f}</option>)}</select></div>
          <div className="form-group" style={{ marginBottom: 0 }}><label htmlFor="tx-q">Quarter</label>
            <select id="tx-q" className="form-control" value={quarter} onChange={e => setQuarter(e.target.value)}>
              <option value="Q1">Q1 (Apr–Jun)</option><option value="Q2">Q2 (Jul–Sep)</option><option value="Q3">Q3 (Oct–Dec)</option><option value="Q4">Q4 (Jan–Mar)</option>
            </select></div>
          <button className="btn btn-primary" onClick={exportQuarter}><i className="fa-solid fa-file-csv"></i> Download CSV</button>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Form 16 (Part B) · FY {fy}</div>
        <div className="form-group">
          <label htmlFor="tx-emp">Employee</label>
          <select id="tx-emp" className="form-control" value={employeeId} onChange={e => loadStatement(e.target.value)}>
            <option value="">Choose…</option>
            {employees.map(e => <option key={e.id} value={e.id}>{e.name} ({e.id})</option>)}
          </select>
        </div>
        {statement && (statement.monthsIncluded ? (
          <>
            <p style={{ fontSize: '0.9rem' }}>
              {statement.monthsIncluded} locked month(s) · Salary {inr(statement.grossSalary)} · Taxable {inr(statement.taxableIncome)} · Tax {inr(statement.tax?.total)} · TDS {inr(statement.tdsDeducted)}
              {!statement.pan && <><br /><span style={{ color: 'hsl(var(--warning))' }}>PAN missing: add it under Salary Structures.</span></>}
            </p>
            <button className="btn btn-primary" onClick={pdf}><i className="fa-solid fa-file-pdf"></i> Download Form 16 Part B</button>
          </>
        ) : <p style={muted}>No locked payroll months for this employee in FY {fy}.</p>)}
      </div>
    </div>
  );
};

// ---------- Employee: own loans ----------

export const MyLoans = () => {
  const [loans, setLoans] = useState([]);
  useEffect(() => {
    let alive = true;
    api.get('/payroll/my/loans').then(r => { if (alive) setLoans(Array.isArray(r.data) ? r.data : []); }).catch(() => { if (alive) setLoans([]); });
    return () => { alive = false; };
  }, []);
  if (!loans.length) return null;
  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div className="card-title">My loans and advances</div>
      <div className="table-responsive">
        <table className="custom-table">
          <thead><tr><th>Type</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Monthly</th><th style={{ textAlign: 'right' }}>Balance</th><th>Status</th></tr></thead>
          <tbody>{loans.map(l => (
            <tr key={l._id}><td>{l.kind}{l.reason ? ` · ${l.reason}` : ''}</td><td style={{ textAlign: 'right' }}>{inr(l.principal)}</td><td style={{ textAlign: 'right' }}>{inr(l.instalment)}</td><td style={{ textAlign: 'right', fontWeight: 700 }}>{inr(l.balance)}</td><td>{l.status}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
};
