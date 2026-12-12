import { useEffect, useState } from 'react';
import api from '../../api';
import { useToast } from '../../components/Toast';
import Modal from '../../components/Modal';
import PayslipView from './PayslipView';
import { inr, monthLabel, downloadPayslipPdf } from './payrollUtils';
import { MyTaxSection } from './TaxPanels';
import { MyLoans } from './PayrollExtras';

// Employee self-service: own salary structure and payslips from locked payroll runs only.
const MyPayroll = () => {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [structure, setStructure] = useState(null);
  const [profile, setProfile] = useState(null);
  const [payslips, setPayslips] = useState([]);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [s, p] = await Promise.all([api.get('/payroll/my/structure'), api.get('/payroll/my/payslips')]);
        if (!alive) return;
        setStructure(s.data?.structure || null);
        setProfile(s.data?.profile || null);
        setPayslips(Array.isArray(p.data) ? p.data : []);
      } catch (err) {
        if (alive) setError(err.response?.data?.message || 'Could not load your payroll details.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  const fixedGross = (structure?.components || []).reduce((s, c) => s + (Number(c.monthly) || 0), 0);
  const latest = payslips[0];

  if (loading) return <div className="card" aria-busy="true"><i className="fa-solid fa-spinner fa-spin"></i> Loading your payroll…</div>;
  if (error) return <div className="card" role="alert" style={{ color: 'hsl(var(--danger))' }}>{error}</div>;

  return (
    <div>
      <div className="metric-grid">
        <div className="metric-card primary">
          <div><span className="metric-label">Monthly gross (current salary)</span><div className="metric-val">{structure ? inr(fixedGross) : '--'}</div></div>
          <div className="metric-icon-box"><i className="fa-solid fa-money-bill-wave"></i></div>
        </div>
        <div className="metric-card danger">
          <div><span className="metric-label">Last month's deductions</span><div className="metric-val">{latest ? inr(latest.totalDeductions) : '--'}</div></div>
          <div className="metric-icon-box"><i className="fa-solid fa-file-invoice-dollar"></i></div>
        </div>
        <div className="metric-card success">
          <div><span className="metric-label">Last net pay{latest ? ` (${monthLabel(latest.month)})` : ''}</span><div className="metric-val">{latest ? inr(latest.net) : '--'}</div></div>
          <div className="metric-icon-box"><i className="fa-solid fa-wallet"></i></div>
        </div>
      </div>

      <div className="dashboard-layout">
        <div className="card">
          <div className="card-title">My salary structure</div>
          {!structure ? (
            <p style={{ color: 'hsl(var(--muted-foreground))' }}>HR has not set up your salary in HR Orbit yet.</p>
          ) : (
            <>
              <p style={{ fontSize: '0.85rem', color: 'hsl(var(--muted-foreground))', marginTop: 0 }}>
                Effective from {monthLabel(structure.effectiveFrom)}{structure.ctcAnnual ? ` · Annual CTC ${inr(structure.ctcAnnual)}` : ''}
              </p>
              <div className="table-responsive">
                <table className="custom-table">
                  <thead><tr><th>Component</th><th style={{ textAlign: 'right' }}>Monthly</th></tr></thead>
                  <tbody>
                    {structure.components.map(c => <tr key={c.code}><td>{c.name}</td><td style={{ textAlign: 'right' }}>{inr(c.monthly)}</td></tr>)}
                    <tr style={{ fontWeight: 700 }}><td>Gross</td><td style={{ textAlign: 'right' }}>{inr(fixedGross)}</td></tr>
                  </tbody>
                </table>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'hsl(var(--muted-foreground))' }}>
                PF {structure.pfApplicable ? 'applies' : 'does not apply'} · ESI {structure.esiApplicable ? 'applies if gross is within the limit' : 'does not apply'}
                {structure.ptState ? ` · Professional Tax: ${structure.ptState}` : ''}
                {profile?.accountNumber ? ` · Salary account ${profile.accountNumber}` : ''}
              </p>
            </>
          )}
        </div>

        <div className="card">
          <div className="card-title">My payslips</div>
          {payslips.length === 0 ? (
            <p style={{ color: 'hsl(var(--muted-foreground))' }}>No payslips yet. They appear here once HR locks a month's payroll.</p>
          ) : (
            <div className="table-responsive">
              <table className="custom-table">
                <thead><tr><th>Month</th><th style={{ textAlign: 'right' }}>Net paid</th><th>Actions</th></tr></thead>
                <tbody>
                  {payslips.map(p => (
                    <tr key={p._id}>
                      <td>{monthLabel(p.month)}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{inr(p.net)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: '0.8rem', marginRight: 6 }} onClick={() => setOpen(p)}>View</button>
                        <button className="btn btn-primary" style={{ padding: '4px 10px', fontSize: '0.8rem' }} onClick={() => {
                          if (downloadPayslipPdf(p)) showToast(`Payslip for ${monthLabel(p.month)} downloaded.`, 'success');
                          else showToast('Could not create the PDF.', 'error');
                        }}><i className="fa-solid fa-download"></i> PDF</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <MyLoans />

      <div style={{ marginTop: 20 }}><MyTaxSection regime={profile?.taxRegime} /></div>

      <Modal isOpen={!!open} onClose={() => setOpen(null)} title={open ? `Payslip · ${monthLabel(open.month)}` : ''} dismissible>
        <PayslipView entry={open} />
      </Modal>
    </div>
  );
};

export default MyPayroll;
