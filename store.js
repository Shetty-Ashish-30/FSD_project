const crypto = require('crypto');
const mongoose = require('mongoose');

const VISIT_TYPES = ['In-person at hospital', 'Video consultation'];
const APPOINTMENT_STATUSES = ['Pending', 'Confirmed', 'Declined'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SLOT_MINUTES = [15, 30, 45, 60];
const ATTENDANCE_STATUSES = ['Present', 'On leave', 'Not available', 'Busy'];
const RATING_EMOJIS = { 5: '😍', 4: '🙂', 3: '😐', 2: '🙁', 1: '😠' };

const appointmentSchema = new mongoose.Schema({
  patientName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  patientContact: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
  hospital: { type: String, required: true, trim: true, maxlength: 120 },
  doctor: { type: String, required: true, trim: true, maxlength: 120 },
  appointmentDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  visitType: { type: String, enum: VISIT_TYPES, default: 'In-person at hospital' },
  status: { type: String, enum: APPOINTMENT_STATUSES, default: 'Pending' }
}, { timestamps: true });

const feedbackSchema = new mongoose.Schema({
  name: { type: String, trim: true, maxlength: 100, default: 'Anonymous' },
  topic: { type: String, required: true, trim: true, maxlength: 80 },
  message: { type: String, required: true, trim: true, minlength: 2, maxlength: 1000 },
  rating: { type: Number, min: 1, max: 5, required: true },
  ratingEmoji: { type: String, default: '🙂' }
}, { timestamps: true });

const availabilitySchema = new mongoose.Schema({
  doctor: { type: String, required: true, trim: true, maxlength: 120 },
  hospital: { type: String, default: 'Not specified', trim: true, maxlength: 120 },
  day: { type: String, required: true, enum: DAYS },
  startTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  endTime: { type: String, required: true, match: /^\d{2}:\d{2}$/ },
  slotMinutes: { type: Number, enum: SLOT_MINUTES, default: 30 }
}, { timestamps: true });

const attendanceSchema = new mongoose.Schema({
  doctor: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, required: true, enum: ATTENDANCE_STATUSES },
  date: { type: String, match: /^\d{4}-\d{2}-\d{2}$/, default: () => new Date().toISOString().slice(0, 10) }
}, { timestamps: true });

const settingsSchema = new mongoose.Schema({
  key: { type: String, unique: true, required: true },
  message: { type: String, default: '', maxlength: 180 }
}, { timestamps: true });

const Appointment = mongoose.models.Appointment || mongoose.model('Appointment', appointmentSchema);
const Feedback = mongoose.models.Feedback || mongoose.model('Feedback', feedbackSchema);
const Availability = mongoose.models.Availability || mongoose.model('Availability', availabilitySchema);
const Attendance = mongoose.models.Attendance || mongoose.model('Attendance', attendanceSchema);
const Setting = mongoose.models.Setting || mongoose.model('Setting', settingsSchema);

function validationError(message) {
  const err = new Error(message);
  err.name = 'ValidationError';
  return err;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeAppointmentInput(body = {}) {
  const patientName = String(body.patientName || '').trim();
  const patientContact = String(body.patientContact || '').trim();
  const hospital = String(body.hospital || '').trim();
  const doctor = String(body.doctor || '').trim();
  const appointmentDate = String(body.appointmentDate || '').trim();
  const visitType = VISIT_TYPES.includes(body.visitType) ? body.visitType : 'In-person at hospital';

  if (patientName.length < 2 || patientName.length > 100) throw validationError('Please enter a valid full name (2-100 characters).');
  if (patientContact.length < 3 || patientContact.length > 120) throw validationError('Please enter a valid phone number or email.');
  if (!hospital || hospital.length > 120) throw validationError('Please select a hospital.');
  if (!doctor || doctor.length > 120) throw validationError('Please select a doctor.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)) throw validationError('Please choose a valid appointment date (YYYY-MM-DD).');

  return { patientName, patientContact, hospital, doctor, appointmentDate, visitType, status: 'Pending' };
}

function normalizeFeedbackInput(body = {}) {
  const rawName = String(body.name || '').trim();
  const name = rawName ? rawName.slice(0, 100) : 'Anonymous';
  const topic = String(body.topic || '').trim();
  const message = String(body.message || '').trim();
  const rating = Number(body.rating);

  if (!topic || topic.length > 80) throw validationError('Please select a feedback topic.');
  if (message.length < 2 || message.length > 1000) throw validationError('Please enter feedback between 2 and 1000 characters.');
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw validationError('Please select a rating between 1 and 5.');

  return { name, topic, message, rating, ratingEmoji: RATING_EMOJIS[rating] || '🙂' };
}

function normalizeAvailabilityInput(body = {}) {
  const doctor = String(body.doctor || '').trim();
  const hospital = String(body.hospital || 'Not specified').trim() || 'Not specified';
  const day = String(body.day || '').trim();
  const startTime = String(body.startTime || '').trim();
  const endTime = String(body.endTime || '').trim();
  const slotMinutes = Number(body.slotMinutes || 30);

  if (!doctor || doctor.length > 120) throw validationError('Please select a doctor.');
  if (!DAYS.includes(day)) throw validationError('Please choose a valid day of the week.');
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) throw validationError('Start and end times must use HH:MM format.');
  if (startTime >= endTime) throw validationError('End time must be later than start time.');
  if (!SLOT_MINUTES.includes(slotMinutes)) throw validationError('Slot duration must be 15, 30, 45, or 60 minutes.');

  return { doctor, hospital: hospital.slice(0, 120), day, startTime, endTime, slotMinutes };
}

function normalizeAttendanceInput(body = {}) {
  const doctor = String(body.doctor || '').trim();
  const status = String(body.status || '').trim();
  const date = body.date ? String(body.date).trim() : new Date().toISOString().slice(0, 10);

  if (!doctor || doctor.length > 120) throw validationError('Please select a doctor.');
  if (!ATTENDANCE_STATUSES.includes(status)) throw validationError('Invalid attendance status.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw validationError('Invalid attendance date.');

  return { doctor, status, date };
}

/**
 * Creates a MongoDB-backed repository using Mongoose models.
 */
function createMongoStore() {
  return {
    mode: 'mongodb',
    isConnected: () => mongoose.connection.readyState === 1,
    async createAppointment(body) {
      return Appointment.create(normalizeAppointmentInput(body));
    },
    async listAppointments({ doctor, status } = {}) {
      const filter = {};
      if (doctor) filter.doctor = doctor;
      if (status && APPOINTMENT_STATUSES.includes(status)) filter.status = status;
      return Appointment.find(filter).sort({ createdAt: -1 }).limit(300).lean();
    },
    async findAppointmentsByContact(contact) {
      const query = String(contact || '').trim();
      if (query.length < 3) return [];
      const regex = new RegExp(`^${escapeRegex(query)}$`, 'i');
      return Appointment.find({ patientContact: regex })
        .select('patientName hospital doctor appointmentDate visitType status createdAt')
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
    },
    async updateAppointmentStatus(id, status) {
      if (!APPOINTMENT_STATUSES.includes(status)) throw validationError('Invalid appointment status.');
      return Appointment.findByIdAndUpdate(id, { status }, { new: true, runValidators: true }).lean();
    },
    async deleteAppointment(id) {
      return Appointment.findByIdAndDelete(id).lean();
    },
    async createFeedback(body) {
      return Feedback.create(normalizeFeedbackInput(body));
    },
    async listFeedback() {
      return Feedback.find().sort({ createdAt: -1 }).limit(300).lean();
    },
    async createAvailability(body) {
      return Availability.create(normalizeAvailabilityInput(body));
    },
    async listAvailability({ doctor } = {}) {
      const filter = doctor ? { doctor } : {};
      return Availability.find(filter).sort({ createdAt: -1 }).limit(300).lean();
    },
    async deleteAvailability(id) {
      return Availability.findByIdAndDelete(id).lean();
    },
    async createAttendance(body) {
      return Attendance.create(normalizeAttendanceInput(body));
    },
    async listAttendance({ doctor } = {}) {
      const filter = doctor ? { doctor } : {};
      return Attendance.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    },
    async getAnnouncement() {
      const setting = await Setting.findOne({ key: 'patient-announcement' }).lean();
      return setting?.message || '';
    },
    async setAnnouncement(message) {
      const clean = String(message || '').trim().slice(0, 180);
      return Setting.findOneAndUpdate(
        { key: 'patient-announcement' },
        { message: clean },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      ).lean();
    }
  };
}

/**
 * Creates an in-memory repository for automated tests and explicit demo previews.
 */
function createMemoryStore() {
  const appointments = [];
  const feedback = [];
  const availability = [];
  const attendance = [];
  let announcement = '';

  const makeId = () => crypto.randomBytes(12).toString('hex');
  const validId = (id) => /^[a-f0-9]{24}$/i.test(String(id || ''));

  return {
    mode: 'memory',
    isConnected: () => true,
    async createAppointment(body) {
      const item = { _id: makeId(), ...normalizeAppointmentInput(body), createdAt: new Date().toISOString() };
      appointments.unshift(item);
      return item;
    },
    async listAppointments({ doctor, status } = {}) {
      return appointments.filter((item) => (!doctor || item.doctor === doctor) && (!status || item.status === status));
    },
    async findAppointmentsByContact(contact) {
      const target = String(contact || '').trim().toLowerCase();
      if (target.length < 3) return [];
      return appointments
        .filter((item) => item.patientContact.toLowerCase() === target)
        .map(({ _id, patientName, hospital, doctor, appointmentDate, visitType, status, createdAt }) => ({
          _id, patientName, hospital, doctor, appointmentDate, visitType, status, createdAt
        }));
    },
    async updateAppointmentStatus(id, status) {
      if (!validId(id)) {
        const err = new Error('Invalid record ID');
        err.name = 'CastError';
        throw err;
      }
      if (!APPOINTMENT_STATUSES.includes(status)) throw validationError('Invalid appointment status.');
      const found = appointments.find((item) => item._id === id);
      if (!found) return null;
      found.status = status;
      return found;
    },
    async deleteAppointment(id) {
      if (!validId(id)) {
        const err = new Error('Invalid record ID');
        err.name = 'CastError';
        throw err;
      }
      const idx = appointments.findIndex((item) => item._id === id);
      if (idx === -1) return null;
      return appointments.splice(idx, 1)[0];
    },
    async createFeedback(body) {
      const item = { _id: makeId(), ...normalizeFeedbackInput(body), createdAt: new Date().toISOString() };
      feedback.unshift(item);
      return item;
    },
    async listFeedback() {
      return [...feedback];
    },
    async createAvailability(body) {
      const item = { _id: makeId(), ...normalizeAvailabilityInput(body), createdAt: new Date().toISOString() };
      availability.unshift(item);
      return item;
    },
    async listAvailability({ doctor } = {}) {
      return availability.filter((item) => !doctor || item.doctor === doctor);
    },
    async deleteAvailability(id) {
      if (!validId(id)) {
        const err = new Error('Invalid record ID');
        err.name = 'CastError';
        throw err;
      }
      const idx = availability.findIndex((item) => item._id === id);
      if (idx === -1) return null;
      return availability.splice(idx, 1)[0];
    },
    async createAttendance(body) {
      const item = { _id: makeId(), ...normalizeAttendanceInput(body), createdAt: new Date().toISOString() };
      attendance.unshift(item);
      return item;
    },
    async listAttendance({ doctor } = {}) {
      return attendance.filter((item) => !doctor || item.doctor === doctor);
    },
    async getAnnouncement() {
      return announcement;
    },
    async setAnnouncement(message) {
      announcement = String(message || '').trim().slice(0, 180);
      return { key: 'patient-announcement', message: announcement };
    }
  };
}

module.exports = {
  createMongoStore,
  createMemoryStore,
  APPOINTMENT_STATUSES,
  VISIT_TYPES,
  DAYS,
  ATTENDANCE_STATUSES
};
