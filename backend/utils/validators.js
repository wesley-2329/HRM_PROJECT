// Shared field rules. The same rules live in frontend/src/utils/validators.js; keep the two in step.
// Each check returns an error message, or '' when the value is valid. Empty values are allowed
// unless `required` is set, so optional fields stay optional.

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const blank = (v) => v === undefined || v === null || String(v).trim() === '';

const rules = {
  // 10 digits; a leading +91 / 91 / 0 and spaces or dashes are tolerated (Bugs 007, 087)
  phone: (v) => (/^\d{10}$/.test(String(v).replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, ''))
    ? '' : 'Phone number must be exactly 10 digits.'),
  aadhaar: (v) => (/^\d{12}$/.test(String(v).replace(/[\s-]/g, '')) ? '' : 'Aadhaar must be exactly 12 digits.'),
  pan: (v) => (/^[A-Z]{5}\d{4}[A-Z]$/.test(String(v).trim().toUpperCase()) ? '' : 'PAN must look like ABCDE1234F.'),
  ifsc: (v) => (/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(v).trim().toUpperCase()) ? '' : 'IFSC must look like SBIN0001234.'),
  bankAccount: (v) => (/^\d{9,18}$/.test(String(v).replace(/\s/g, '')) ? '' : 'Bank account number must be 9 to 18 digits.'),
  uan: (v) => (/^\d{12}$/.test(String(v).replace(/\s/g, '')) ? '' : 'UAN must be exactly 12 digits.'),
  pincode: (v) => (/^[1-9]\d{5}$/.test(String(v).trim()) ? '' : 'PIN code must be 6 digits.'),
  email: (v) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim()) ? '' : 'Enter a valid email address.'),
  // Names, designations and job titles must contain at least one letter (Bug 081)
  text: (v) => (/[A-Za-z]/.test(String(v)) ? '' : 'Must contain letters, not only numbers or symbols.'),
  amount: (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? '' : 'Amount must be a number of 0 or more.')
};

const check = (rule, value, { required = false, label } = {}) => {
  if (blank(value)) return required ? `${label || 'This field'} is required.` : '';
  const fn = rules[rule];
  if (!fn) throw new Error(`Unknown validation rule: ${rule}`);
  return fn(value);
};

// validate({ phone: ['phone', body.phone], aadhaar: ['aadhaar', body.aadhaar, { required: true }] })
// returns { field: message } for the fields that fail.
const validate = (spec) => {
  const errors = {};
  for (const [field, [rule, value, opts]] of Object.entries(spec)) {
    const msg = check(rule, value, { label: field, ...(opts || {}) });
    if (msg) errors[field] = msg;
  }
  return errors;
};

// Express helper: answers 400 with the first message (and all field errors) when something fails.
const rejectInvalid = (res, spec) => {
  const errors = validate(spec);
  const fields = Object.keys(errors);
  if (!fields.length) return false;
  res.status(400).json({ message: errors[fields[0]], errors });
  return true;
};

const normalise = {
  phone: (v) => (blank(v) ? v : String(v).replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0(?=\d{10}$))/, '')),
  aadhaar: (v) => (blank(v) ? v : digits(v)),
  pan: (v) => (blank(v) ? v : String(v).trim().toUpperCase()),
  ifsc: (v) => (blank(v) ? v : String(v).trim().toUpperCase())
};

module.exports = { rules, check, validate, rejectInvalid, normalise };
