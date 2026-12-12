// Loan recovery schedule. Pure functions.

// Amount recovered so far for each loan, from the deduction lines of locked payroll entries.
const recoveredByLoan = (lockedEntries) => {
  const out = new Map();
  for (const e of lockedEntries || []) {
    for (const d of e.deductions || []) {
      if (d.code === 'LOAN' && d.loanId) out.set(d.loanId, (out.get(d.loanId) || 0) + (Number(d.amount) || 0));
    }
  }
  return out;
};

// This month's recovery lines for one employee: the instalment, or what is left if less.
const recoveriesFor = (loans, month, recovered) => (loans || [])
  .filter(l => l.status === 'Active' && l.startMonth <= month)
  .map(l => {
    const id = String(l._id);
    const left = Math.max(0, Math.round(l.principal - (recovered.get(id) || 0)));
    return { loanId: id, name: `${l.kind} recovery`, amount: Math.min(Math.round(l.instalment), left) };
  })
  .filter(r => r.amount > 0);

const loanStatus = (loan, recovered) => {
  const done = Math.round(recovered.get(String(loan._id)) || 0);
  const balance = Math.max(0, Math.round(loan.principal - done));
  return { recovered: done, balance, instalmentsLeft: loan.instalment > 0 ? Math.ceil(balance / loan.instalment) : 0 };
};

module.exports = { recoveredByLoan, recoveriesFor, loanStatus };
