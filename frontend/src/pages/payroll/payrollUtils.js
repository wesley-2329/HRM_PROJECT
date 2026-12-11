// Shared helpers for the payroll screens (HR Payroll Hub and the employee's My Payroll).
import { downloadPdfDocument } from '../../utils/pdfGenerator';

export const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

export const monthLabel = (m) => {
  if (!/^\d{4}-\d{2}$/.test(m || '')) return m || '';
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const STATUS_BADGE = { Calculated: 'badge-warning', Approved: 'badge-info', Locked: 'badge-success' };

// Payslip PDF from a stored payroll entry (the same numbers HR approved; nothing recalculated here).
export const downloadPayslipPdf = (entry, companyName = 'HR Orbit') => {
  const rs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const ded = entry.deductions || [];
  const earn = entry.earnings || [];
  const rows = Math.max(earn.length, ded.length);
  const table = [];
  for (let i = 0; i < rows; i++) {
    const e = earn[i]; const d = ded[i];
    table.push([e ? e.name : '', e ? rs(e.amount) : '', d ? d.name : '', d ? rs(d.amount) : '']);
  }
  table.push(['GROSS EARNINGS', rs(entry.gross), 'TOTAL DEDUCTIONS', rs(entry.totalDeductions)]);
  const ok = downloadPdfDocument({
    title: `${companyName} - Payslip`,
    subtitle: `Pay period: ${monthLabel(entry.month)}`,
    docNumber: `PAY-${entry.employeeId}-${entry.month}`,
    recipient: `${entry.employeeName} (${entry.employeeId})`,
    metadata: [
      { label: 'Employee', value: `${entry.employeeName} (${entry.employeeId})` },
      { label: 'Department', value: entry.dept || '-' },
      { label: 'Designation', value: entry.designation || '-' },
      { label: 'Paid days', value: `${entry.payableDays} of ${entry.totalDays}${entry.lopDays ? ` (LOP ${entry.lopDays})` : ''}` },
      { label: 'PAN / UAN', value: `${entry.statutory?.pan || '-'} / ${entry.statutory?.uan || '-'}` },
      { label: 'Bank', value: entry.bank?.accountNumber ? `${entry.bank.bankName || ''} ${entry.bank.accountNumber}` : '-' }
    ],
    sections: [
      { heading: 'Earnings and deductions', table: { headers: ['Earnings', 'Amount', 'Deductions', 'Amount'], colWidths: [150, 95, 155, 95], rows: table } },
      { heading: `Net pay: ${rs(entry.net)}`, paragraphs: [
        `Employer contributions (not part of take-home): ${(entry.employer || []).map(x => `${x.name} ${rs(x.amount)}`).join(', ') || 'none'}.`,
        'This is a system-generated payslip.'
      ] }
    ],
    footer: `${companyName} payroll - generated from the locked payroll run`
  }, `Payslip_${entry.employeeId}_${entry.month}.pdf`);
  return ok !== false;
};
