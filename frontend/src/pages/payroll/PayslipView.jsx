import { inr, monthLabel } from './payrollUtils';

// On-screen payslip, used by both HR and employees.
const Lines = ({ title, items, total, totalLabel }) => (
  <div style={{ flex: 1, minWidth: 240 }}>
    <div style={{ fontWeight: 700, marginBottom: 8 }}>{title}</div>
    <table className="custom-table" style={{ width: '100%' }}>
      <tbody>
        {items.length === 0 && <tr><td colSpan="2" style={{ color: 'hsl(var(--muted-foreground))' }}>None</td></tr>}
        {items.map(i => (
          <tr key={i.code + i.name}>
            <td>{i.name}{i.oneOff ? ' (one-off)' : ''}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(i.amount)}</td>
          </tr>
        ))}
        {totalLabel && (
          <tr style={{ fontWeight: 700 }}><td>{totalLabel}</td><td style={{ textAlign: 'right' }}>{inr(total)}</td></tr>
        )}
      </tbody>
    </table>
  </div>
);

const PayslipView = ({ entry }) => {
  if (!entry) return null;
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, justifyContent: 'space-between', marginBottom: 16, fontSize: '0.9rem' }}>
        <div><strong>{entry.employeeName}</strong> ({entry.employeeId})<br />{entry.designation || entry.dept}</div>
        <div style={{ textAlign: 'right' }}>
          <strong>{monthLabel(entry.month)}</strong><br />
          Paid days {entry.payableDays} of {entry.totalDays}{entry.lopDays ? ` · LOP ${entry.lopDays}` : ''}
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
        <Lines title="Earnings" items={entry.earnings || []} total={entry.gross} totalLabel="Gross earnings" />
        <Lines title="Deductions" items={entry.deductions || []} total={entry.totalDeductions} totalLabel="Total deductions" />
      </div>
      <div style={{ marginTop: 16, padding: '12px 16px', borderRadius: 10, background: 'hsl(var(--primary) / 0.08)', display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '1.05rem' }}>
        <span>Net pay</span><span>{inr(entry.net)}</span>
      </div>
      {(entry.employer || []).length > 0 && (
        <p style={{ fontSize: '0.8rem', color: 'hsl(var(--muted-foreground))', marginTop: 10 }}>
          Employer contributions (paid by the company, not deducted from you): {entry.employer.map(x => `${x.name} ${inr(x.amount)}`).join(' · ')}
        </p>
      )}
    </div>
  );
};

export default PayslipView;
