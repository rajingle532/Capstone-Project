const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const cors = require('cors');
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
const { startReservationWorker } = require('./services/reservationWorker');
const realtimeBus = require('./services/realtimeBus');
const LiveSession = require('./models/LiveSession');

const corsOrigin = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
  : '*';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
  }
});
realtimeBus.init(io);

app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Active room in-memory chat cache (scoped to current call; cleared on session-ended)
const activeRoomChats = new Map();

// Real-time WebRTC Signaling & Clinical Sync (Doc 1: Sec 10, Doc 2: Sec 6)
io.on('connection', (socket) => {
  socket.on('register-user', ({ userId, role }) => {
    if (userId) socket.join(`user:${userId}`);
    if (role) socket.join(`role:${role}`);
  });

  socket.on('join-room', async ({ roomId, userId, userName, role }) => {
    if (!roomId) return;
    socket.data.roomId = roomId;
    socket.data.userId = userId;
    socket.data.userName = userName;
    socket.data.role = role;
    socket.join(roomId);
    socket.to(roomId).emit('user-joined', { socketId: socket.id, userId, userName, role });

    // Replay current session chat history for rejoining or late-joining peer
    try {
      const activeSession = await LiveSession.findOne({
        doctorId: roomId,
        status: { $in: ['RESERVED', 'CONNECTING', 'IN_SESSION'] }
      })
        .sort({ startedAt: -1 })
        .select('_id chatMessages');
      const activeSessionId = activeSession?._id?.toString() || null;

      let cached = activeRoomChats.get(roomId);
      if (cached && activeSessionId && cached.sessionId && cached.sessionId !== activeSessionId) {
        activeRoomChats.delete(roomId);
        cached = null;
      }

      let history = cached?.messages;
      if (!history && activeSession?.chatMessages?.length) {
        history = activeSession.chatMessages.map((m) => ({
          id: m._id?.toString() || `${new Date(m.sentAt).getTime()}`,
          roomId,
          senderId: m.senderId,
          senderName: m.senderName,
          senderRole: m.senderRole,
          text: m.text,
          messageType: m.messageType || 'TEXT',
          sentAt: m.sentAt
        }));
        activeRoomChats.set(roomId, { sessionId: activeSessionId, messages: history });
      }
      if (Array.isArray(history) && history.length > 0) {
        socket.emit('room-chat-history', { roomId, messages: history });
      }
    } catch (err) {
      console.warn('[Socket room-chat-history error]:', err.message);
    }
  });

  socket.on('room-chat-message', async (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
    const rawText = typeof data?.text === 'string' ? data.text.trim() : '';
    if (!targetRoom || !rawText) return;

    const cleanText = rawText.slice(0, 1200);
    const senderRole = socket.data.role || data?.senderRole || 'PATIENT';
    const messageType =
      data?.messageType === 'RX_NOTE' && senderRole === 'DOCTOR' ? 'RX_NOTE' : 'TEXT';

    const msgPayload = {
      id: data?.clientId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      roomId: targetRoom,
      senderId: String(socket.data.userId || data?.senderId || socket.id),
      senderName: String(socket.data.userName || data?.senderName || 'Participant').slice(0, 80),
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
    const targetRoom = data?.roomId || socket.data.roomId;
    if (!targetRoom) return;
    socket.to(targetRoom).emit('room-chat-typing', {
      senderId: socket.data.userId || socket.id,
      senderName: data?.senderName || socket.data.userName || 'Participant',
      isTyping: Boolean(data?.isTyping)
    });
  });

  socket.on('ready', (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
    if (targetRoom) socket.to(targetRoom).emit('ready', { socketId: socket.id });
  });

  socket.on('offer', (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
    if (targetRoom && data?.offer) {
      socket.to(targetRoom).emit('offer', { offer: data.offer, senderSocketId: socket.id });
    }
  });

  socket.on('answer', (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
    if (targetRoom && data?.answer) {
      socket.to(targetRoom).emit('answer', { answer: data.answer, senderSocketId: socket.id });
    }
  });

  socket.on('ice-candidate', (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
    if (targetRoom && data?.candidate) {
      socket.to(targetRoom).emit('ice-candidate', { candidate: data.candidate, senderSocketId: socket.id });
    }
  });

  socket.on('session-ended', (data) => {
    const targetRoom = data?.roomId || socket.data.roomId;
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
app.use('/api/auth', authRoutes);
app.use('/api/queries', queryRoutes);
app.use('/api/responses', responseRoutes);
app.use('/api/doctors', doctorRoutes);
app.use('/api/reputation', reputationRoutes);
app.use('/api/moderation', moderationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/skin-assessments', skinAssessmentRoutes);
app.use('/api/ai', aiChatRoutes);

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

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log('Connected to MongoDB');
    // Start background reservation lease recovery worker
    startReservationWorker(20000);
    server.listen(PORT, () => {
      console.log(`ByteMed Core Server & WebRTC Signaling running on port ${PORT}`);
    });
  })
  .catch(err => console.error('MongoDB connection error:', err));
