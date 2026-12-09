require('dotenv').config();
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');

const { createMongoStore, createMemoryStore } = require('./src/store');
const { isAiConfigured, getAiProviderName, chatWithAI, analyzeReportImage } = require('./src/ai');

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const PUBLIC_DIR = path.join(__dirname, 'public');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.mimetype)) {
      const err = new Error('Please upload a PNG, JPG, or WEBP image.');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  }
});

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function safeCompare(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getConfiguredPasscodes() {
  return {
    admin: (process.env.ADMIN_PASSCODE || '').trim(),
    doctor: (process.env.DOCTOR_PASSCODE || '').trim()
  };
}

function requireRole(...roles) {
  return (req, res, next) => {
    const passcodes = getConfiguredPasscodes();
    const activePasscodes = roles.map((role) => passcodes[role]).filter(Boolean);
    if (activePasscodes.length === 0) return next();

    const headerPasscode = String(
      req.get('x-admin-passcode') || req.get('x-doctor-passcode') || req.get('x-portal-passcode') || ''
    ).trim();

    const authorized = roles.some((role) => {
      const expected = passcodes[role];
      return expected && safeCompare(expected, headerPasscode);
    });

    if (!authorized) {
      return res.status(401).json({ message: 'Valid portal passcode required.' });
    }
    return next();
  };
}

function buildCorsOptions() {
  const raw = (process.env.CORS_ORIGIN || '').trim();
  if (!raw || raw === '*') return undefined;
  const allowed = raw.split(',').map((item) => item.trim()).filter(Boolean);
  return {
    origin(origin, callback) {
      if (!origin || allowed.includes(origin)) return callback(null, true);
      const err = new Error('Origin not allowed by CORS');
      err.statusCode = 403;
      return callback(err);
    }
  };
}

function createApp(store) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"]
      }
    }
  }));

  app.use(cors(buildCorsOptions()));
  app.use(express.json({ limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many requests. Please wait a moment and try again.' }
  });

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'AI request limit reached. Please wait a minute and try again.' }
  });

  app.use('/api', apiLimiter);

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      database: store.isConnected() ? 'connected' : 'disconnected',
      storageMode: store.mode,
      aiConfigured: isAiConfigured(),
      aiProvider: getAiProviderName(),
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/auth/status', (req, res) => {
    const passcodes = getConfiguredPasscodes();
    res.json({
      adminProtected: Boolean(passcodes.admin),
      doctorProtected: Boolean(passcodes.doctor)
    });
  });

  app.post('/api/auth/verify', (req, res) => {
    const role = String(req.body?.role || '').trim();
    const passcode = String(req.body?.passcode || '').trim();
    const passcodes = getConfiguredPasscodes();
    const expected = role === 'admin' ? passcodes.admin : role === 'doctor' ? passcodes.doctor : null;

    if (expected === null) return res.status(400).json({ message: 'Invalid role.' });
    if (!expected) return res.json({ valid: true, protected: false });
    if (!safeCompare(expected, passcode)) {
      return res.status(401).json({ valid: false, message: 'Incorrect passcode.' });
    }
    return res.json({ valid: true, protected: true });
  });

  app.get('/api/appointments/lookup', asyncRoute(async (req, res) => {
    const contact = String(req.query.contact || '').trim();
    if (contact.length < 3) {
      return res.status(400).json({ message: 'Enter at least 3 characters of your phone number or email.' });
    }
    const appointments = await store.findAppointmentsByContact(contact);
    res.json({ appointments });
  }));

  app.post('/api/appointments', asyncRoute(async (req, res) => {
    const appointment = await store.createAppointment(req.body);
    res.status(201).json({ message: 'Appointment request saved', appointment });
  }));

  app.get('/api/appointments', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const doctor = req.query.doctor ? String(req.query.doctor).trim() : undefined;
    const status = req.query.status ? String(req.query.status).trim() : undefined;
    const appointments = await store.listAppointments({ doctor, status });
    res.json({ appointments });
  }));

  app.patch('/api/appointments/:id/status', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const appointment = await store.updateAppointmentStatus(req.params.id, req.body?.status);
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });
    res.json({ appointment });
  }));

  app.delete('/api/appointments/:id', requireRole('admin'), asyncRoute(async (req, res) => {
    const deleted = await store.deleteAppointment(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Appointment not found' });
    res.json({ message: 'Appointment deleted' });
  }));

  app.post('/api/feedback', asyncRoute(async (req, res) => {
    const feedback = await store.createFeedback(req.body);
    res.status(201).json({ feedback });
  }));

  app.get('/api/feedback', requireRole('admin'), asyncRoute(async (req, res) => {
    const feedback = await store.listFeedback();
    res.json({ feedback });
  }));

  app.post('/api/availability', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const availability = await store.createAvailability(req.body);
    res.status(201).json({ availability });
  }));

  app.get('/api/availability', asyncRoute(async (req, res) => {
    const doctor = req.query.doctor ? String(req.query.doctor).trim() : undefined;
    const availability = await store.listAvailability({ doctor });
    res.json({ availability });
  }));

  app.delete('/api/availability/:id', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const deleted = await store.deleteAvailability(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Availability entry not found' });
    res.json({ message: 'Availability entry deleted' });
  }));

  app.post('/api/attendance', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const attendance = await store.createAttendance(req.body);
    res.status(201).json({ attendance });
  }));

  app.get('/api/attendance', requireRole('admin', 'doctor'), asyncRoute(async (req, res) => {
    const doctor = req.query.doctor ? String(req.query.doctor).trim() : undefined;
    const attendance = await store.listAttendance({ doctor });
    res.json({ attendance });
  }));

  app.put('/api/announcement', requireRole('admin'), asyncRoute(async (req, res) => {
    const setting = await store.setAnnouncement(req.body?.message);
    res.json({ setting });
  }));

  app.get('/api/announcement', asyncRoute(async (req, res) => {
    const message = await store.getAnnouncement();
    res.json({ message });
  }));

  app.post('/api/ai/chat', aiLimiter, asyncRoute(async (req, res) => {
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ message: 'Please enter a health question.' });
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const result = await chatWithAI({ message, history });
    res.json(result);
  }));

  app.post('/api/ai/analyze-report', aiLimiter, upload.single('report'), asyncRoute(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ message: 'Please attach a PNG, JPG, or WEBP report image in the "report" field.' });
    }
    const result = await analyzeReportImage({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      originalName: req.file.originalname,
      size: req.file.size
    });
    res.json(result);
  }));

  app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API endpoint not found.' });
  });

  app.use(express.static(PUBLIC_DIR, { dotfiles: 'ignore' }));

  app.get('/patient', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'patient.html')));
  app.get('/doctor', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'doctor.html')));
  app.get('/administrator', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'administrator.html')));

  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: 'Image exceeds the 8 MB size limit.' });
      }
      return res.status(400).json({ message: err.message });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ message: 'Invalid JSON request body.' });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    if (err.name === 'CastError') {
      return res.status(400).json({ message: 'Invalid record ID.' });
    }
    console.error('Unhandled server error:', err);
    return res.status(500).json({ message: 'Server error. Check the backend terminal logs.' });
  });

  return app;
}

async function startServer() {
  const PORT = Number(process.env.PORT || 5000);
  const HOST = process.env.HOST || '0.0.0.0';
  const useMemoryDemo = process.env.DEMO_MEMORY_DB === 'true' && process.env.NODE_ENV !== 'production';

  let store;
  if (useMemoryDemo && !process.env.MONGODB_URI) {
    console.warn('Running with DEMO_MEMORY_DB=true (data resets on restart). Configure MONGODB_URI for persistent storage.');
    store = createMemoryStore();
  } else {
    if (!process.env.MONGODB_URI) {
      console.error('Missing MONGODB_URI. Copy .env.example to .env and set your MongoDB connection string.');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
    console.log('MongoDB connected');
    store = createMongoStore();
  }

  const app = createApp(store);
  const server = app.listen(PORT, HOST, () => {
    console.log(`MediAssist running at http://localhost:${PORT} (AI: ${getAiProviderName()})`);
  });

  const shutdown = async (signal) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      if (mongoose.connection.readyState === 1) {
        await mongoose.connection.close();
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Could not start server:', err.message);
    process.exit(1);
  });
}

module.exports = { createApp, startServer };
