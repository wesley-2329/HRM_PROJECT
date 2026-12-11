// Modules that are switched off. Their code is kept; set a flag to true once the module has real data behind it.
// payroll: on. Salary structures, payroll runs and payslips are stored on the server (backend/routes/payroll.js).
export const FEATURES = {
  payroll: true
};

export const PAYROLL_MODULES = ['payroll-management', 'payroll-processing', 'emp-payroll', 'emp-payslips', 'emp-expenses'];
export const isModuleEnabled = (id) => FEATURES.payroll || !PAYROLL_MODULES.includes(id);
