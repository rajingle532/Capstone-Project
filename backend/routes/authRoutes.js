const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAudit } = require('../services/auditService');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'bytemed_secret_key';

function sanitizeStringList(input, maxItems = 15, maxLen = 80) {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
    ? input.split(',')
    : [];
  const seen = new Set();
  const clean = [];
  for (const raw of arr) {
    const val = String(raw || '').trim().slice(0, maxLen);
    if (!val) continue;
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      clean.push(val);
    }
    if (clean.length >= maxItems) break;
  }
  return clean;
}

function serializeUser(user) {
  const hp = user.healthProfile || {};
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    accountState: user.accountState,
    specialty: user.specialty,
    plusRank: user.plusRank,
    rankNumber: user.rankNumber,
    totalReputationScore: user.totalReputationScore,
    averageAiScore: user.averageAiScore,
    averagePatientRating: user.averagePatientRating,
    contributionsCount: user.contributionsCount,
    liveSessionsCount: user.liveSessionsCount,
    availability: user.availability,
    healthProfile: {
      bloodGroup: hp.bloodGroup || '',
      allergies: Array.isArray(hp.allergies) ? hp.allergies : [],
      chronicConditions: Array.isArray(hp.chronicConditions) ? hp.chronicConditions : [],
      currentMedications: Array.isArray(hp.currentMedications) ? hp.currentMedications : [],
      emergencyContact: hp.emergencyContact || '',
      updatedAt: hp.updatedAt || null,
    },
  };
}

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role, credentials, specialty, bio } = req.body;
    const existingUser = await User.findOne({ email });
    
    if (existingUser) return res.status(400).json({ message: 'User already exists' });
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = new User({
      name,
      email,
      password: hashedPassword,
      role: role || 'PATIENT',
      credentials: role === 'DOCTOR' ? credentials : null,
      specialty: role === 'DOCTOR' ? (specialty || 'General') : undefined,
      bio: bio || '',
      status: role === 'DOCTOR' ? 'PENDING' : 'VERIFIED',
      accountState: 'ACTIVE',
      totalReputationScore: role === 'DOCTOR' ? 100 : 0,
      plusRank: 'Plus 1 (+)',
      rankNumber: 1
    });
    
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: user._id,
      details: { role: user.role, email: user.email }
    });

    res.status(201).json({ 
      message: 'User created successfully', 
      user: { 
        id: user._id, 
        name: user.name, 
        email: user.email, 
        role: user.role,
        status: user.status 
      } 
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password, role } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Please provide both email and password.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    // Case-insensitive email lookup
    const user = await User.findOne({ 
      $or: [
        { email: cleanEmail },
        { email: email.trim() }
      ]
    });
    
    if (!user) return res.status(404).json({ message: 'User not found' });
    
    if (user.accountState === 'SUSPENDED') {
      return res.status(403).json({ message: 'This account has been suspended by trust & safety moderators.' });
    }

    // Try both raw and trimmed password
    let isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch && cleanPassword !== password) {
      isMatch = await bcrypt.compare(cleanPassword, user.password);
    }

    if (!isMatch) {
      return res.status(400).json({ 
        message: 'Invalid credentials. For demo accounts, the password is: password123' 
      });
    }

    const requestedRole = typeof role === 'string' ? role.trim().toUpperCase() : null;
    if (
      (requestedRole === 'PATIENT' || requestedRole === 'DOCTOR') &&
      user.role !== 'ADMIN' &&
      user.role !== 'MODERATOR' &&
      user.role !== requestedRole
    ) {
      const expectedTab = user.role === 'DOCTOR' ? 'Doctor' : 'Patient';
      return res.status(403).json({
        message: `This account is registered as a ${expectedTab}. Please switch to the ${expectedTab} tab to sign in.`
      });
    }
    
    const token = jwt.sign(
      { id: user._id, role: user.role, status: user.status }, 
      JWT_SECRET, 
      { expiresIn: '7d' }
    );

    res.json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).json({ message: 'No token provided' });
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json({
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(401).json({ message: 'Invalid token' });
  }
});

router.put('/health-profile', authenticateToken, async (req, res) => {
  try {
    const { bloodGroup = '', allergies = [], chronicConditions = [], currentMedications = [], emergencyContact = '' } = req.body || {};
    const validBloodGroups = new Set(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);
    const cleanBlood = String(bloodGroup || '').trim().toUpperCase();
    if (!validBloodGroups.has(cleanBlood)) {
      return res.status(400).json({ message: 'Invalid blood group specified.' });
    }

    const updatedProfile = {
      bloodGroup: cleanBlood,
      allergies: sanitizeStringList(allergies),
      chronicConditions: sanitizeStringList(chronicConditions),
      currentMedications: sanitizeStringList(currentMedications),
      emergencyContact: String(emergencyContact || '').trim().slice(0, 120),
      updatedAt: new Date(),
    };

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { healthProfile: updatedProfile } },
      { returnDocument: 'after' }
    ).select('-password');

    await logAudit({
      actorId: req.user._id,
      actorRole: req.user.role,
      action: 'HEALTH_PROFILE_UPDATED',
      targetType: 'USER',
      targetId: req.user._id,
      details: {
        allergyCount: updatedProfile.allergies.length,
        conditionCount: updatedProfile.chronicConditions.length,
      },
    });

    res.json({
      message: 'Health safety profile updated cleanly',
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
