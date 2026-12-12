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

// Form 16 Part B (salary and tax computation) from the annual tax statement. Part A (TDS deposited,
// with challan details) is downloaded from TRACES by the employer; this file does not replace it.
export const downloadForm16Pdf = (st, companyName = 'HR Orbit') => {
  const rs = (n) => `Rs. ${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const t = st.tax || {};
  const rows = [
    ['1. Gross salary (locked months' + (st.previousEmployerIncome ? ', incl. previous employer' : '') + ')', rs(st.grossSalary)],
    ['2. Standard deduction u/s 16(ia)', rs(st.standardDeduction)],
    ...(st.ptDeduction ? [['3. Professional tax u/s 16(iii)', rs(st.ptDeduction)]] : []),
    ...(st.deductions || []).map(d => [`   ${d.name}`, rs(d.allowed)]),
    ['Total taxable income', rs(st.taxableIncome)],
    ['Tax on total income', rs(t.slabTax)],
    ['Rebate u/s 87A', rs(t.rebate)],
    ['Surcharge', rs(t.surcharge)],
    ['Health and education cess', rs(t.cess)],
    ['Tax payable', rs(t.total)],
    ['TDS deducted (incl. previous employer)', rs(st.tdsDeducted)],
    ['Balance (payable + / refundable -)', rs(st.balance)]
  ];
  const ok = downloadPdfDocument({
    title: `${companyName} - Form 16 Part B`,
    subtitle: `Financial year ${st.financialYear} (${st.regime === 'old' ? 'old' : 'new'} tax regime)`,
    docNumber: `F16B-${st.employee?.id}-${st.financialYear}`,
    recipient: `${st.employee?.name || ''} (${st.employee?.id || ''})`,
    metadata: [
      { label: 'Employee', value: `${st.employee?.name || '-'} (${st.employee?.id || '-'})` },
      { label: 'PAN', value: st.pan || 'Not available' },
      { label: 'Designation', value: st.employee?.designation || '-' },
      { label: 'Months included', value: String(st.monthsIncluded) }
    ],
    sections: [
      { heading: 'Details of salary paid and tax deducted', table: { headers: ['Particulars', 'Amount'], colWidths: [360, 135], rows } },
      { heading: 'TDS by month', table: { headers: ['Month', 'Salary', 'TDS'], colWidths: [200, 150, 145], rows: (st.tdsByMonth || []).map(m => [monthLabel(m.month), rs(m.gross), rs(m.tds)]) } },
      { heading: 'Notes', paragraphs: ['Part A (TDS deposited with the government) is issued from the TRACES portal and must be attached.', 'Prepared from locked payroll months in HR Orbit. Verify with your CA before issue.'] }
    ],
    footer: `${companyName} payroll - Form 16 Part B`
  }, `Form16_PartB_${st.employee?.id}_${st.financialYear}.pdf`);
  return ok !== false;
};
