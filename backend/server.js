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

// Real-time WebRTC Signaling & Clinical Sync (Doc 1: Sec 10, Doc 2: Sec 6)
io.on('connection', (socket) => {
  socket.on('register-user', ({ userId, role }) => {
    if (userId) socket.join(`user:${userId}`);
    if (role) socket.join(`role:${role}`);
  });

  socket.on('join-room', ({ roomId, userId, userName, role }) => {
    if (!roomId) return;
    socket.data.roomId = roomId;
    socket.data.userId = userId;
    socket.data.userName = userName;
    socket.join(roomId);
    socket.to(roomId).emit('user-joined', { socketId: socket.id, userId, userName, role });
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
