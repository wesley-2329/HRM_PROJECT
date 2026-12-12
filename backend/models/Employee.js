const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const EmployeeSchema = new mongoose.Schema({
  id: {
    type: String,
    required: true,
    unique: true
  },
  name: {
    type: String,
    required: true
  },
  role: {
    type: String,
    required: true
  },
  dept: {
    type: String,
    required: true
  },
  joined: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true, // login looks emails up in lowercase
    trim: true
  },
  password: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['Approved', 'Pending', 'Rejected'],
    default: 'Pending'
  },
  // Set when the account came from the public registration form (REGISTRATION_MODE=approval keeps it Pending until HR approves)
  selfRegistered: {
    type: Boolean,
    default: false
  },
  avatar: {
    type: String,
    default: ''
  },
  profilePicture: {
    type: String,
    default: ''
  },
  profileImage: {
    type: String,
    default: ''
  },
  aadhaar: {
    type: String,
    required: true
  },
  phone: {
    type: String,
    required: true
  },
  address: {
    door: { type: String, default: '' },
    street: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    pin: { type: String, default: '' }
  },
  emergency: {
    name: { type: String, default: '' },
    relation: { type: String, default: '' },
    phone: { type: String, default: '' }
  },
  blood: {
    type: String,
    default: 'O+'
  },
  dob: {
    type: String,
    default: '1990-01-01'
  },
  gender: {
    type: String,
    default: 'Male'
  },
  documents: {
    type: Map,
    of: String,
    default: {}
  },
  parentStatus: {
    type: String,
    default: 'No'
  },
  licenseNumber: {
    type: String,
    default: ''
  },
  licenseExpiry: {
    type: String,
    default: ''
  },
  certifications: {
    type: Array,
    default: []
  },
  isTeamLead: {
    type: Boolean,
    default: false
  },
  teamLeadId: {
    type: String,
    default: ''
  },
  branch: {
    type: String,
    default: ''
  },
  businessUnit: {
    type: String,
    default: ''
  },
  costCenter: {
    type: String,
    default: ''
  },
  grade: {
    type: String,
    default: ''
  },
  designation: {
    type: String,
    default: ''
  },
  functionalManagerId: {
    type: String,
    default: ''
  },
  secondaryManagerId: {
    type: String,
    default: ''
  },
  projectManagerId: {
    type: String,
    default: ''
  },
  hrManagerId: {
    type: String,
    default: ''
  },
  mentorId: {
    type: String,
    default: ''
  },
  buddyId: {
    type: String,
    default: ''
  },
  skipManagerId: {
    type: String,
    default: ''
  },
  escalationManagerId: {
    type: String,
    default: ''
  },
  companyCode: {
    type: String,
    default: ''
  },
  regionCode: {
    type: String,
    default: ''
  },
  positionCode: {
    type: String,
    default: ''
  },
  onboardingCompleted: {
    type: Boolean,
    default: false
  },
  employeeCategory: {
    type: String,
    enum: ['Permanent', 'Probationer', 'Trainee', 'Contract', 'Consultant'],
    default: 'Probationer'
  },
  probationStatus: {
    type: String,
    enum: ['Under Probation', 'Review Pending', 'Confirmed', 'Extended', 'Separated', 'N/A'],
    default: 'Under Probation'
  },
  // Leave days already taken in `year` before the company started using HR Orbit (set by bulk import)
  openingLeaveUsed: {
    year: { type: Number },
    Casual: { type: Number, default: 0, min: 0 },
    Sick: { type: Number, default: 0, min: 0 },
    Earned: { type: Number, default: 0, min: 0 }
  }
}, { timestamps: true, id: false });

// Hash password before saving
EmployeeSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

// Compare password method
EmployeeSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('Employee', EmployeeSchema);
