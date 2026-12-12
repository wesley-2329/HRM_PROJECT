import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/Toast';
import { inr, monthLabel, downloadForm16Pdf } from './payrollUtils';

const muted = { color: 'hsl(var(--muted-foreground))' };

// Financial year label for today: April 2026 to March 2027 -> '2026-27'
export const currentFy = () => {
  const d = new Date();
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
};

// How this month's TDS was worked out (shown to HR in the Adjust dialog).
export const TaxProjection = ({ p }) => (
  <details style={{ marginTop: 12, fontSize: '0.85rem' }}>
    <summary>How TDS was calculated (FY {p.financialYear}, {p.regime} regime)</summary>
    <table className="custom-table" style={{ marginTop: 8 }}>
      <tbody>
        <tr><td>Projected salary for the year</td><td style={{ textAlign: 'right' }}>{inr(p.projectedGross)}</td></tr>
        <tr><td>Standard deduction</td><td style={{ textAlign: 'right' }}>− {inr(p.standardDeduction)}</td></tr>
        {p.ptDeduction > 0 && <tr><td>Professional tax</td><td style={{ textAlign: 'right' }}>− {inr(p.ptDeduction)}</td></tr>}
        {(p.deductions || []).map(d => <tr key={d.key}><td>{d.name}</td><td style={{ textAlign: 'right' }}>− {inr(d.allowed)}</td></tr>)}
        <tr style={{ fontWeight: 700 }}><td>Taxable income</td><td style={{ textAlign: 'right' }}>{inr(p.taxable)}</td></tr>
        <tr><td>Tax on slabs</td><td style={{ textAlign: 'right' }}>{inr(p.slabTax)}</td></tr>
        {p.rebate > 0 && <tr><td>Rebate (section 87A)</td><td style={{ textAlign: 'right' }}>− {inr(p.rebate)}</td></tr>}
        {p.surcharge > 0 && <tr><td>Surcharge</td><td style={{ textAlign: 'right' }}>{inr(p.surcharge)}</td></tr>}
        <tr><td>Health and education cess</td><td style={{ textAlign: 'right' }}>{inr(p.cess)}</td></tr>
        <tr style={{ fontWeight: 700 }}><td>Tax for the year</td><td style={{ textAlign: 'right' }}>{inr(p.total)}</td></tr>
        <tr><td>Already deducted</td><td style={{ textAlign: 'right' }}>{inr(p.alreadyDeducted)}</td></tr>
        <tr><td>Months left (including this one)</td><td style={{ textAlign: 'right' }}>{p.monthsLeft}</td></tr>
      </tbody>
    </table>
  </details>
);

const FIELDS = [
  ['sec80C', 'Section 80C (PF, PPF, ELSS, LIC, tuition fees)', 'Old regime only, up to ₹1,50,000'],
  ['sec80D', 'Section 80D (health insurance)', 'Old regime only'],
  ['sec80CCD1B', 'NPS, section 80CCD(1B)', 'Old regime only, up to ₹50,000'],
  ['hraExemption', 'HRA exemption', 'Old regime only, as worked out from rent receipts'],
  ['homeLoanInterest', 'Home loan interest', 'Old regime only, up to ₹2,00,000'],
  ['otherDeductions', 'Other deductions', 'Old regime only'],
  ['previousEmployerIncome', 'Salary from a previous employer this year', 'Both regimes'],
  ['previousEmployerTds', 'TDS deducted by the previous employer', 'Both regimes']
];

// Employee: tax declaration for the year and the annual statement from locked months.
export const MyTaxSection = ({ regime }) => {
  const { showToast } = useToast();
  const fy = currentFy();
  const [form, setForm] = useState(null);
  const [statement, setStatement] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [d, s] = await Promise.all([api.get(`/payroll/my/declaration?fy=${fy}`), api.get(`/payroll/my/tax-statement?fy=${fy}`)]);
      const decl = d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : {};
      setForm(Object.fromEntries(FIELDS.map(([k]) => [k, decl[k] ?? ''])));
      setStatement(s.data && Array.isArray(s.data.tdsByMonth) ? s.data : null);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load your tax details.');
    }
  }, [fy]);
  useEffect(() => { load(); }, [load]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/payroll/my/declaration', { financialYear: fy, ...form });
      showToast('Tax declaration saved. It is used from the next payroll calculation.', 'success');
      await load();
    } catch (err) {
      showToast(err.response?.data?.message || 'Could not save the declaration.', 'error');
    } finally { setSaving(false); }
  };

  if (error) return <div className="card" role="alert" style={{ color: 'hsl(var(--danger))' }}>{error}</div>;
  if (!form) return <div className="card" aria-busy="true"><i className="fa-solid fa-spinner fa-spin"></i> Loading tax details…</div>;

  return (
    <div className="dashboard-layout">
      <div className="card">
        <div className="card-title">Tax declaration · FY {fy}</div>
        <p style={{ ...muted, fontSize: '0.85rem', marginTop: 0 }}>
          Your tax regime: <strong>{regime === 'old' ? 'Old regime' : 'New regime'}</strong> (set by HR).
          {regime !== 'old' && ' Deductions such as 80C do not reduce tax in the new regime, so only previous-employer figures are asked for here. If you want the old regime, ask HR before the year starts.'}
          {' '}Keep proofs ready: HR may ask for them before March.
        </p>
        <form onSubmit={save}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            {FIELDS.filter(([, , hint]) => regime === 'old' || hint === 'Both regimes').map(([k, label, hint]) => (
              <div className="form-group" key={k} style={{ marginBottom: 0 }}>
                <label htmlFor={`decl-${k}`}>{label} (₹ a year)</label>
                <input id={`decl-${k}`} type="number" min="0" step="1" className="form-control" value={form[k]}
                  onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} />
                <small style={muted}>{hint}</small>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save declaration'}</button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-title">Tax statement · FY {fy}</div>
        {!statement?.monthsIncluded ? (
          <p style={muted}>No locked payroll months in this financial year yet.</p>
        ) : (
          <>
            <table className="custom-table">
              <tbody>
                <tr><td>Salary this year ({statement.monthsIncluded} months{statement.previousEmployerIncome ? ', with previous employer' : ''})</td><td style={{ textAlign: 'right' }}>{inr(statement.grossSalary)}</td></tr>
                <tr><td>Standard deduction</td><td style={{ textAlign: 'right' }}>− {inr(statement.standardDeduction)}</td></tr>
                {statement.ptDeduction > 0 && <tr><td>Professional tax</td><td style={{ textAlign: 'right' }}>− {inr(statement.ptDeduction)}</td></tr>}
                {statement.deductionsTotal > 0 && <tr><td>Declared deductions</td><td style={{ textAlign: 'right' }}>− {inr(statement.deductionsTotal)}</td></tr>}
                <tr style={{ fontWeight: 700 }}><td>Taxable income so far</td><td style={{ textAlign: 'right' }}>{inr(statement.taxableIncome)}</td></tr>
                <tr><td>Tax on that income</td><td style={{ textAlign: 'right' }}>{inr(statement.tax?.total)}</td></tr>
                <tr><td>TDS deducted</td><td style={{ textAlign: 'right' }}>{inr(statement.tdsDeducted)}</td></tr>
              </tbody>
            </table>
            <details style={{ marginTop: 8, fontSize: '0.85rem' }}>
              <summary>TDS by month</summary>
              <ul>{statement.tdsByMonth.map(m => <li key={m.month}>{monthLabel(m.month)}: {inr(m.tds)} on {inr(m.gross)}</li>)}</ul>
            </details>
            <p style={{ ...muted, fontSize: '0.8rem' }}>{statement.note}</p>
            <button className="btn btn-secondary" onClick={() => { if (!downloadForm16Pdf(statement)) showToast('Could not create the PDF.', 'error'); }}>
              <i className="fa-solid fa-file-pdf"></i> Download Form 16 Part B
            </button>
          </>
        )}
      </div>
    </div>
  );
};
