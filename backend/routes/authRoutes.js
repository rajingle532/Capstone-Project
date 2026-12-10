const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAudit } = require('../services/auditService');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth');
const {
  getEmailStatus,
  sendVerificationOtpEmail,
  sendPasswordResetEmail,
} = require('../services/emailService');

const router = express.Router();
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PUBLIC_REGISTER_ROLES = new Set(['PATIENT', 'DOCTOR']);
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000;

function isEmailVerificationRequired() {
  return process.env.REQUIRE_EMAIL_VERIFICATION === 'true';
}

function isDevTokenLeakAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.RETURN_DEV_RESET_TOKEN !== 'false';
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function issueAuthToken(user) {
  return jwt.sign(
    { id: user._id, role: user.role, status: user.status, tv: Number(user.tokenVersion ?? 0) },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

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
    emailVerified: user.emailVerified !== false,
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
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 100) : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({ message: 'Please provide a valid full name (at least 2 characters).' });
    }
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ message: 'Password must be between 6 and 128 characters long.' });
    }

    const requestedRole = typeof role === 'string' && role.trim() ? role.trim().toUpperCase() : 'PATIENT';
    if (!PUBLIC_REGISTER_ROLES.has(requestedRole)) {
      return res.status(403).json({
        message: 'Public registration is restricted to Patient and Doctor accounts.'
      });
    }

    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) return res.status(400).json({ message: 'User already exists' });
    
    const rawOtp = generateSixDigitOtp();
    const hashedPassword = await bcrypt.hash(rawPassword, 10);
    const user = new User({
      name: cleanName,
      email: cleanEmail,
      password: hashedPassword,
      role: requestedRole,
      credentials: requestedRole === 'DOCTOR' ? credentials : null,
      specialty: requestedRole === 'DOCTOR' ? (specialty || 'General') : undefined,
      bio: typeof bio === 'string' ? bio.trim().slice(0, 1000) : '',
      status: requestedRole === 'DOCTOR' ? 'PENDING' : 'VERIFIED',
      accountState: 'ACTIVE',
      emailVerified: false,
      emailOtpHash: hashResetToken(rawOtp),
      emailOtpExpiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      totalReputationScore: requestedRole === 'DOCTOR' ? 100 : 0,
      plusRank: 'Plus 1 (+)',
      rankNumber: 1
    });
    
    await user.save();

    const emailDelivery = await sendVerificationOtpEmail({
      to: user.email,
      name: user.name,
      otp: rawOtp,
    });

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: user._id,
      details: { role: user.role, email: user.email, verificationEmailSent: emailDelivery.sent }
    });

    const requireVerification = isEmailVerificationRequired();
    res.status(201).json({ 
      message: emailDelivery.sent
        ? 'Account created! Enter the 6-digit verification code sent to your email.'
        : 'User created successfully',
      requiresVerification: requireVerification || emailDelivery.sent,
      emailSent: emailDelivery.sent,
      ...(isDevTokenLeakAllowed() && !emailDelivery.sent ? { devEmailOtp: rawOtp } : {}),
      user: { 
        id: user._id, 
        name: user.name, 
        email: user.email, 
        role: user.role,
        status: user.status,
        emailVerified: user.emailVerified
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
    
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    // Try both raw and trimmed password
    let isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch && cleanPassword !== password) {
      isMatch = await bcrypt.compare(cleanPassword, user.password);
    }

    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    if (user.accountState === 'SUSPENDED' || user.accountState === 'DEACTIVATED') {
      return res.status(403).json({ message: 'This account has been suspended or deactivated by trust & safety moderators.' });
    }

    if (isEmailVerificationRequired() && user.emailVerified === false) {
      return res.status(403).json({
        message: 'Please verify your email address with the 6-digit OTP sent to your inbox before signing in.',
        requiresEmailVerification: true,
        email: user.email,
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

    user.lastLoginAt = new Date();
    await user.save();

    const token = issueAuthToken(user);

    res.json({
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/me', authenticateToken, (req, res) => {
  res.json({
    user: serializeUser(req.user),
  });
});

router.post('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ message: 'Provide both current and new password.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ message: 'New password must be between 6 and 128 characters long.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'New password must differ from your current password.' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) {
      return res.status(401).json({ message: 'Current password is incorrect.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'PASSWORD_CHANGED',
      targetType: 'USER',
      targetId: user._id,
      details: { tokenVersion: user.tokenVersion },
    });

    const token = issueAuthToken(user);
    return res.json({
      message: 'Password updated and previous sessions revoked.',
      token,
      user: serializeUser(user),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/logout-all', authenticateToken, async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $inc: { tokenVersion: 1 } },
      { returnDocument: 'after' }
    ).select('-password');
    if (!user) return res.status(404).json({ message: 'User not found.' });

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'SESSIONS_REVOKED',
      targetType: 'USER',
      targetId: user._id,
      details: { tokenVersion: user.tokenVersion },
    });

    return res.json({ message: 'All active sessions have been revoked. Please sign in again.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/forgot-password', async (req, res) => {
  try {
    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    const user = await User.findOne({ email: cleanEmail });
    const genericMsg = 'If an active ByteMed account matches that email, password reset instructions have been issued.';

    if (!user || user.accountState === 'SUSPENDED' || user.accountState === 'DEACTIVATED') {
      return res.json({ message: genericMsg });
    }

    const rawResetToken = crypto.randomBytes(24).toString('hex');
    user.resetPasswordTokenHash = hashResetToken(rawResetToken);
    user.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await user.save();

    const emailDelivery = await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetToken: rawResetToken,
    });

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'USER',
      targetId: user._id,
      details: { expiresInMinutes: 15, emailSent: emailDelivery.sent },
    });

    return res.json({
      message: emailDelivery.sent
        ? 'Password reset email sent! Check your inbox (and Spam folder) for the link or token.'
        : genericMsg,
      emailSent: emailDelivery.sent,
      ...(isDevTokenLeakAllowed() && !emailDelivery.sent ? { devResetToken: rawResetToken } : {}),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/email-status', (req, res) => {
  const status = getEmailStatus();
  return res.json({
    emailEnabled: status.emailEnabled,
    provider: status.provider,
    requireVerification: isEmailVerificationRequired(),
  });
});

router.post('/verify-email', async (req, res) => {
  try {
    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const cleanOtp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    if (!EMAIL_REGEX.test(cleanEmail) || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ message: 'Provide a valid email address and 6-digit numeric OTP.' });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired verification code.' });
    }
    if (user.emailVerified === true) {
      return res.json({ message: 'Email address is already verified.', emailVerified: true });
    }

    const otpHash = hashResetToken(cleanOtp);
    if (!user.emailOtpHash || user.emailOtpHash !== otpHash || !user.emailOtpExpiresAt || user.emailOtpExpiresAt <= new Date()) {
      return res.status(400).json({ message: 'Invalid or expired verification code.' });
    }

    user.emailVerified = true;
    user.emailOtpHash = null;
    user.emailOtpExpiresAt = null;
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'EMAIL_VERIFIED',
      targetType: 'USER',
      targetId: user._id,
      details: { email: user.email },
    });

    return res.json({
      message: 'Email verified successfully! You can now sign in.',
      emailVerified: true,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/resend-verification', async (req, res) => {
  try {
    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    const genericMsg = 'If this account is pending email verification, a fresh 6-digit code has been dispatched.';
    const user = await User.findOne({ email: cleanEmail });
    if (!user || user.emailVerified === true || user.accountState === 'SUSPENDED' || user.accountState === 'DEACTIVATED') {
      return res.json({ message: genericMsg, emailSent: false });
    }

    const rawOtp = generateSixDigitOtp();
    user.emailOtpHash = hashResetToken(rawOtp);
    user.emailOtpExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await user.save();

    const emailDelivery = await sendVerificationOtpEmail({
      to: user.email,
      name: user.name,
      otp: rawOtp,
    });

    return res.json({
      message: emailDelivery.sent
        ? 'A new 6-digit verification OTP has been sent to your email.'
        : genericMsg,
      emailSent: emailDelivery.sent,
      ...(isDevTokenLeakAllowed() && !emailDelivery.sent ? { devEmailOtp: rawOtp } : {}),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const { token, newPassword } = req.body || {};
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken || typeof newPassword !== 'string') {
      return res.status(400).json({ message: 'Reset token and new password are required.' });
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ message: 'Password must be between 6 and 128 characters long.' });
    }

    const tokenHash = hashResetToken(cleanToken);
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpiresAt: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired password reset token.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.resetPasswordTokenHash = null;
    user.resetPasswordExpiresAt = null;
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'USER',
      targetId: user._id,
      details: { tokenVersion: user.tokenVersion },
    });

    return res.json({ message: 'Password has been reset successfully. You can now sign in.' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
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
