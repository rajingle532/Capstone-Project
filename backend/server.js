const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const queryRoutes = require('./routes/queryRoutes');
const responseRoutes = require('./routes/responseRoutes');
const doctorRoutes = require('./routes/doctorRoutes');
const reputationRoutes = require('./routes/reputationRoutes');
const moderationRoutes = require('./routes/moderationRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const skinAssessmentRoutes = require('./routes/skinAssessmentRoutes');
const aiChatRoutes = require('./routes/aiChatRoutes');
const mediaRoutes = require('./routes/mediaRoutes');
const { startReservationWorker } = require('./services/reservationWorker');
const realtimeBus = require('./services/realtimeBus');
const LiveSession = require('./models/LiveSession');
const User = require('./models/User');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { verifyJwtAndLoadActiveUser } = require('./middleware/auth');

function resolveCorsOrigin() {
  const raw = (process.env.CORS_ORIGIN || '').trim();
  if (raw && raw !== '*') {
    return raw
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn('[ByteMed CORS] CORS_ORIGIN is not configured in production; blocking arbitrary cross-origin browser requests.');
    return false;
  }
  return [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173'
  ];
}

const corsOrigin = resolveCorsOrigin();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  }
});
realtimeBus.init(io);

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

const authRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 80,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});
const sensitiveAuthLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 35,
  message: 'Too many security or login attempts. Please wait 5 minutes and try again.',
});
const aiRateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 120,
  message: 'AI rate limit reached. Please wait briefly before sending more requests.',
});

// Active room in-memory chat cache (scoped to current call; cleared on session-ended)
const activeRoomChats = new Map();

function resolveAuthorizedRoom(socket, data) {
  const joinedRoom = socket.data.roomId;
  if (!joinedRoom) return null;
  const requested = data?.roomId ? String(data.roomId).trim() : joinedRoom;
  return requested === joinedRoom ? joinedRoom : null;
}

// Authenticate every Socket.IO handshake using shared JWT + accountState + tokenVersion verification
io.use(async (socket, next) => {
  try {
    const rawAuth = socket.handshake.auth?.token || socket.handshake.headers?.authorization || '';
    const token = String(rawAuth).replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return next(new Error('Authentication required for real-time consultation channel.'));
    }
    const user = await verifyJwtAndLoadActiveUser(token);
    socket.data.verifiedUserId = user._id.toString();
    socket.data.verifiedRole = user.role;
    socket.data.verifiedName = user.name;
    return next();
  } catch (err) {
    return next(new Error(err.message || 'Invalid or expired real-time session token.'));
  }
});

// Real-time WebRTC Signaling & Clinical Sync (Doc 1: Sec 10, Doc 2: Sec 6)
io.on('connection', (socket) => {
  socket.on('register-user', () => {
    if (socket.data.verifiedUserId) socket.join(`user:${socket.data.verifiedUserId}`);
    if (socket.data.verifiedRole) socket.join(`role:${socket.data.verifiedRole}`);
  });

  socket.on('join-room', async ({ roomId }) => {
    if (!roomId) return;
    const cleanRoomId = String(roomId).trim();
    const userId = socket.data.verifiedUserId;
    const role = socket.data.verifiedRole;
    const userName = socket.data.verifiedName || 'Participant';

    try {
      const activeSession = await LiveSession.findOne({
        doctorId: cleanRoomId,
        status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] }
      })
        .sort({ startedAt: -1 })
        .select('_id doctorId patientId chatMessages');

      const isAuthorized =
        role === 'ADMIN' ||
        userId === cleanRoomId ||
        (activeSession?.patientId && activeSession.patientId.toString() === userId);

      if (!isAuthorized) {
        socket.emit('room-error', {
          roomId: cleanRoomId,
          message: 'Unauthorized: you do not have an active consultation booking in this room.'
        });
        return;
      }

      socket.data.roomId = cleanRoomId;
      socket.data.userId = userId;
      socket.data.userName = userName;
      socket.data.role = role;
      socket.join(cleanRoomId);
      socket.to(cleanRoomId).emit('user-joined', { socketId: socket.id, userId, userName, role });

      // Replay current session chat history for rejoining or late-joining peer
      const activeSessionId = activeSession?._id?.toString() || null;

      let cached = activeRoomChats.get(cleanRoomId);
      if (cached && activeSessionId && cached.sessionId && cached.sessionId !== activeSessionId) {
        activeRoomChats.delete(cleanRoomId);
        cached = null;
      }

      let history = cached?.messages;
      if (!history && activeSession?.chatMessages?.length) {
        history = activeSession.chatMessages.map((m) => ({
          id: m._id?.toString() || `${new Date(m.sentAt).getTime()}`,
          roomId: cleanRoomId,
          senderId: m.senderId,
          senderName: m.senderName,
          senderRole: m.senderRole,
          text: m.text,
          messageType: m.messageType || 'TEXT',
          sentAt: m.sentAt
        }));
        activeRoomChats.set(cleanRoomId, { sessionId: activeSessionId, messages: history });
      }
      if (Array.isArray(history) && history.length > 0) {
        socket.emit('room-chat-history', { roomId: cleanRoomId, messages: history });
      }
    } catch (err) {
      console.warn('[Socket room-chat-history error]:', err.message);
    }
  });

  socket.on('room-chat-message', async (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (!targetRoom) {
      socket.emit('room-error', { message: 'Join an authorized consultation room before sending messages.' });
      return;
    }
    const rawText = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!rawText) return;

    const cleanText = rawText.slice(0, 1200);
    const senderRole = socket.data.verifiedRole || socket.data.role || 'PATIENT';
    const messageType =
      data?.messageType === 'RX_NOTE' && senderRole === 'DOCTOR' ? 'RX_NOTE' : 'TEXT';
    const baseName = socket.data.verifiedName || socket.data.userName || 'Participant';
    const displaySenderName = senderRole === 'DOCTOR' && !/^Dr\./i.test(baseName)
      ? `Dr. ${baseName}`
      : baseName;

    const msgPayload = {
      id: data?.clientId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      roomId: targetRoom,
      senderId: String(socket.data.verifiedUserId || socket.data.userId || socket.id),
      senderName: String(displaySenderName).slice(0, 80),
      senderRole,
      text: cleanText,
      messageType,
      sentAt: new Date().toISOString()
    };

    const prevEntry = activeRoomChats.get(targetRoom) || { sessionId: null, messages: [] };
    const nextHistory = [...(prevEntry.messages || []), msgPayload].slice(-100);
    activeRoomChats.set(targetRoom, { sessionId: prevEntry.sessionId, messages: nextHistory });

    io.to(targetRoom).emit('room-chat-message', msgPayload);

    // Best-effort persistence onto active LiveSession record
    try {
      const updatedSession = await LiveSession.findOneAndUpdate(
        {
          doctorId: targetRoom,
          status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] }
        },
        {
          $push: {
            chatMessages: {
              senderId: msgPayload.senderId,
              senderName: msgPayload.senderName,
              senderRole: msgPayload.senderRole,
              text: msgPayload.text,
              messageType: msgPayload.messageType,
              sentAt: new Date(msgPayload.sentAt)
            }
          }
        },
        { sort: { startedAt: -1 }, returnDocument: 'after' }
      );
      if (updatedSession?._id && activeRoomChats.has(targetRoom)) {
        const latestEntry = activeRoomChats.get(targetRoom);
        latestEntry.sessionId = updatedSession._id.toString();
      }
    } catch (err) {
      console.warn('[Socket chat persist warning]:', err.message);
    }
  });

  socket.on('room-chat-typing', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (!targetRoom) return;
    socket.to(targetRoom).emit('room-chat-typing', {
      senderId: socket.data.userId || socket.id,
      senderName: data?.senderName || socket.data.userName || 'Participant',
      isTyping: Boolean(data?.isTyping)
    });
  });

  socket.on('ready', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (targetRoom) socket.to(targetRoom).emit('ready', { socketId: socket.id });
  });

  socket.on('offer', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (targetRoom && data?.offer) {
      socket.to(targetRoom).emit('offer', { offer: data.offer, senderSocketId: socket.id });
    }
  });

  socket.on('answer', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (targetRoom && data?.answer) {
      socket.to(targetRoom).emit('answer', { answer: data.answer, senderSocketId: socket.id });
    }
  });

  socket.on('ice-candidate', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (targetRoom && data?.candidate) {
      socket.to(targetRoom).emit('ice-candidate', { candidate: data.candidate, senderSocketId: socket.id });
    }
  });

  socket.on('session-ended', (data) => {
    const targetRoom = resolveAuthorizedRoom(socket, data);
    if (targetRoom) {
      activeRoomChats.delete(targetRoom);
      socket.to(targetRoom).emit('session-ended', { sessionId: data?.sessionId || null });
    }
  });

  socket.on('disconnect', () => {
    if (socket.data.roomId) {
      socket.to(socket.data.roomId).emit('user-left', {
        socketId: socket.id,
        userId: socket.data.userId,
        userName: socket.data.userName
      });
    }
  });
});

// API Routes
app.use('/api/auth/login', sensitiveAuthLimiter);
app.use('/api/auth/forgot-password', sensitiveAuthLimiter);
app.use('/api/auth/reset-password', sensitiveAuthLimiter);
app.use('/api/auth/verify-email', sensitiveAuthLimiter);
app.use('/api/auth', authRateLimiter, authRoutes);
app.use('/api/queries', queryRoutes);
app.use('/api/responses', responseRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/reputation', reputationRoutes);
app.use('/api/moderation', moderationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/skin-assessments', skinAssessmentRoutes);
app.use('/api/ai', aiRateLimiter, aiChatRoutes);
app.use('/api/media', mediaRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'ByteMed Healthcare Core API',
    timestamp: new Date()
  });
});

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bytemed';

async function ensureBootstrapAdmin() {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
  if (!adminEmail || adminPassword.length < 6) return;

  const existing = await User.findOne({ email: adminEmail }).select('_id');
  if (existing) return;

  const passwordHash = await bcrypt.hash(adminPassword, 10);
  await User.create({
    name: 'Platform Administrator',
    email: adminEmail,
    password: passwordHash,
    role: 'ADMIN',
    status: 'VERIFIED',
    accountState: 'ACTIVE',
    emailVerified: true,
    authProvider: 'LOCAL',
    lastActiveAt: new Date(),
  });
  console.log(`[ByteMed Init] Bootstrapped Admin account: ${adminEmail}`);
}

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB');
    await ensureBootstrapAdmin().catch((err) => {
      console.warn('[ByteMed Init] Admin bootstrap skipped:', err.message);
    });
    // Start background reservation lease recovery worker
    startReservationWorker(20000);
    server.listen(PORT, () => {
      console.log(`ByteMed Core Server & WebRTC Signaling running on port ${PORT}`);
    });
  })
  .catch(err => console.error('MongoDB connection error:', err));
