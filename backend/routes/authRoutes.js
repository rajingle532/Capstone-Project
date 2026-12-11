const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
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
const MAX_OTP_ATTEMPTS = 5;
let cachedGoogleClientId = '';
let cachedGoogleClient = null;

function getGoogleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || '').trim();
}

async function verifyGoogleIdToken(idToken) {
  const clientId = getGoogleClientId();
  if (!clientId) {
    const err = new Error('Google Sign-In is not configured on the server yet.');
    err.status = 503;
    throw err;
  }
  if (!cachedGoogleClient || cachedGoogleClientId !== clientId) {
    cachedGoogleClient = new OAuth2Client(clientId);
    cachedGoogleClientId = clientId;
  }
  try {
    const ticket = await cachedGoogleClient.verifyIdToken({
      idToken,
      audience: clientId,
    });
    return ticket.getPayload();
  } catch {
    const err = new Error('Invalid or expired Google Sign-In credential.');
    err.status = 401;
    throw err;
  }
}

async function verifyGoogleAccessToken(accessToken, fetchImpl = fetch) {
  const clientId = getGoogleClientId();
  if (!clientId) {
    const err = new Error('Google Sign-In is not configured on the server yet.');
    err.status = 503;
    throw err;
  }

  try {
    const infoResp = await fetchImpl(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!infoResp.ok) {
      const err = new Error('Invalid or expired Google Sign-In session.');
      err.status = 401;
      throw err;
    }
    const tokenInfo = await infoResp.json();
    const tokenAud = String(tokenInfo?.aud || tokenInfo?.azp || '').trim();
    if (!tokenAud || tokenAud !== clientId) {
      const err = new Error('Google token audience mismatch. Please retry Sign-In.');
      err.status = 401;
      throw err;
    }

    const userInfoResp = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!userInfoResp.ok) {
      const err = new Error('Could not verify your Google profile details.');
      err.status = 401;
      throw err;
    }
    const profile = await userInfoResp.json();
    const subMatch = !tokenInfo?.sub || !profile?.sub || String(tokenInfo.sub) === String(profile.sub);
    if (!subMatch) {
      const err = new Error('Google profile verification mismatch.');
      err.status = 401;
      throw err;
    }
    return {
      ...profile,
      email_verified: profile?.email_verified === true || tokenInfo?.email_verified === 'true' || tokenInfo?.email_verified === true,
    };
  } catch (err) {
    if (err.status) throw err;
    const wrapped = new Error('Invalid or expired Google Sign-In credential.');
    wrapped.status = 401;
    throw wrapped;
  }
}

function validateRoleTab(user, role) {
  const requestedRole = typeof role === 'string' ? role.trim().toUpperCase() : null;
  if (
    (requestedRole === 'PATIENT' || requestedRole === 'DOCTOR') &&
    user.role !== 'ADMIN' &&
    user.role !== 'MODERATOR' &&
    user.role !== requestedRole
  ) {
    const expectedTab = user.role === 'DOCTOR' ? 'Doctor' : 'Patient';
    return {
      ok: false,
      message: `This account is registered as a ${expectedTab}. Please switch to the ${expectedTab} tab to sign in.`,
    };
  }
  return { ok: true };
}

function isEmailVerificationRequired() {
  return process.env.REQUIRE_EMAIL_VERIFICATION === 'true';
}

function isDevTokenLeakAllowed() {
  return process.env.NODE_ENV !== 'production' && process.env.RETURN_DEV_RESET_TOKEN === 'true';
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
    authProvider: user.authProvider || 'LOCAL',
    hasPassword: Boolean(user.password),
    avatarUrl: user.avatarUrl || '',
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
    if (existingUser) {
      if (existingUser.authProvider === 'GOOGLE' && !existingUser.password) {
        return res.status(409).json({
          message: 'This email is already registered with Google Sign-In. Click "Continue with Google" or use "Forgot password?" on sign-in to add a password.',
        });
      }
      return res.status(400).json({ message: 'An account with this email already exists. Try signing in instead.' });
    }
    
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
      emailOtpAttempts: 0,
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

    if (!user.password) {
      return res.status(401).json({
        code: 'GOOGLE_ONLY_ACCOUNT',
        message: 'This account uses Google Sign-In. Click "Continue with Google" below or set a password via Forgot password.',
      });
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

    const tabCheck = validateRoleTab(user, role);
    if (!tabCheck.ok) {
      return res.status(403).json({ message: tabCheck.message });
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
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ message: 'New password must be between 6 and 128 characters long.' });
    }

    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ message: 'User not found.' });

    const settingInitialPassword = !user.password;
    if (!settingInitialPassword) {
      if (typeof currentPassword !== 'string' || !currentPassword) {
        return res.status(400).json({ message: 'Provide both current and new password.' });
      }
      if (currentPassword === newPassword) {
        return res.status(400).json({ message: 'New password must differ from your current password.' });
      }
      const matches = await bcrypt.compare(currentPassword, user.password);
      if (!matches) {
        return res.status(401).json({ message: 'Current password is incorrect.' });
      }
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.authProvider = user.googleId ? 'HYBRID' : (user.authProvider || 'LOCAL');
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: settingInitialPassword ? 'PASSWORD_CREATED' : 'PASSWORD_CHANGED',
      targetType: 'USER',
      targetId: user._id,
      details: { tokenVersion: user.tokenVersion, authProvider: user.authProvider },
    });

    const token = issueAuthToken(user);
    return res.json({
      message: settingInitialPassword
        ? 'Password added cleanly! You can now sign in with Google or Email + Password.'
        : 'Password updated and previous sessions revoked.',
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
    const rawResetOtp = generateSixDigitOtp();
    user.resetPasswordTokenHash = hashResetToken(rawResetToken);
    user.resetPasswordCodeHash = hashResetToken(rawResetOtp);
    user.resetPasswordExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    user.resetPasswordAttempts = 0;
    await user.save();

    const emailDelivery = await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetToken: rawResetToken,
      resetOtp: rawResetOtp,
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
        ? 'Password reset code & link sent to your email! Check your inbox (and Spam folder).'
        : genericMsg,
      emailSent: emailDelivery.sent,
      ...(isDevTokenLeakAllowed() && !emailDelivery.sent
        ? { devResetToken: rawResetToken, devResetOtp: rawResetOtp }
        : {}),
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

    if (!user.emailOtpHash || !user.emailOtpExpiresAt || user.emailOtpExpiresAt <= new Date()) {
      return res.status(400).json({ message: 'Invalid or expired verification code.' });
    }

    const otpHash = hashResetToken(cleanOtp);
    if (user.emailOtpHash !== otpHash) {
      user.emailOtpAttempts = Number(user.emailOtpAttempts ?? 0) + 1;
      if (user.emailOtpAttempts >= MAX_OTP_ATTEMPTS) {
        user.emailOtpHash = null;
        user.emailOtpExpiresAt = null;
        await user.save();
        return res.status(429).json({
          message: 'Too many invalid verification attempts. Please request a fresh 6-digit code.',
        });
      }
      await user.save();
      return res.status(400).json({ message: 'Invalid or expired verification code.' });
    }

    user.emailVerified = true;
    user.emailOtpHash = null;
    user.emailOtpExpiresAt = null;
    user.emailOtpAttempts = 0;
    user.lastLoginAt = new Date();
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
      message: 'Email verified successfully! Signing you in...',
      emailVerified: true,
      token: issueAuthToken(user),
      user: serializeUser(user),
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
    user.emailOtpAttempts = 0;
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
    const { token, email, otp, newPassword } = req.body || {};
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanOtp = typeof otp === 'string' ? otp.trim() : '';

    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ message: 'New password must be between 6 and 128 characters long.' });
    }

    let user = null;
    if (cleanToken) {
      const tokenHash = hashResetToken(cleanToken);
      user = await User.findOne({
        resetPasswordTokenHash: tokenHash,
        resetPasswordExpiresAt: { $gt: new Date() },
      });
    } else if (EMAIL_REGEX.test(cleanEmail) && /^\d{6}$/.test(cleanOtp)) {
      const candidate = await User.findOne({ email: cleanEmail });
      if (candidate && candidate.resetPasswordCodeHash && candidate.resetPasswordExpiresAt > new Date()) {
        const otpHash = hashResetToken(cleanOtp);
        if (candidate.resetPasswordCodeHash === otpHash) {
          user = candidate;
        } else {
          candidate.resetPasswordAttempts = Number(candidate.resetPasswordAttempts ?? 0) + 1;
          if (candidate.resetPasswordAttempts >= MAX_OTP_ATTEMPTS) {
            candidate.resetPasswordTokenHash = null;
            candidate.resetPasswordCodeHash = null;
            candidate.resetPasswordExpiresAt = null;
            await candidate.save();
            return res.status(429).json({
              message: 'Too many invalid reset attempts. Please request a fresh password reset email.',
            });
          }
          await candidate.save();
        }
      }
    } else {
      return res.status(400).json({ message: 'Provide a valid 6-digit reset code and registered email, or use the reset link.' });
    }

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired password reset code.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.authProvider = user.googleId ? 'HYBRID' : (user.authProvider || 'LOCAL');
    user.emailVerified = true;
    user.resetPasswordTokenHash = null;
    user.resetPasswordCodeHash = null;
    user.resetPasswordExpiresAt = null;
    user.resetPasswordAttempts = 0;
    user.tokenVersion = Number(user.tokenVersion ?? 0) + 1;
    await user.save();

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetType: 'USER',
      targetId: user._id,
      details: { tokenVersion: user.tokenVersion, authProvider: user.authProvider },
    });

    return res.json({ message: 'Password updated successfully! You can now sign in with your new password.' });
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

router.get('/oauth-config', (req, res) => {
  const clientId = getGoogleClientId();
  return res.json({
    googleEnabled: Boolean(clientId),
    googleClientId: clientId || null,
  });
});

async function handleGooglePayload({ payload, role, specialty, credentials }) {
  const cleanEmail = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const googleSub = typeof payload?.sub === 'string' ? payload.sub.trim() : '';
  if (!EMAIL_REGEX.test(cleanEmail) || payload?.email_verified !== true || !googleSub) {
    const err = new Error('Google account email could not be verified.');
    err.status = 401;
    throw err;
  }

  let user = await User.findOne({ $or: [{ googleId: googleSub }, { email: cleanEmail }] });
  let isNewUser = false;

  if (user) {
    if (user.accountState === 'SUSPENDED' || user.accountState === 'DEACTIVATED') {
      const err = new Error('This account has been suspended or deactivated by trust & safety moderators.');
      err.status = 403;
      throw err;
    }
    const tabCheck = validateRoleTab(user, role);
    if (!tabCheck.ok) {
      const err = new Error(tabCheck.message);
      err.status = 403;
      throw err;
    }

    user.googleId = user.googleId || googleSub;
    user.emailVerified = true;
    user.emailOtpHash = null;
    user.emailOtpExpiresAt = null;
    if (!user.avatarUrl && payload.picture) {
      user.avatarUrl = String(payload.picture).slice(0, 500);
    }
    user.authProvider = user.password ? 'HYBRID' : 'GOOGLE';
    user.lastLoginAt = new Date();
    await user.save();
  } else {
    const requestedRole = typeof role === 'string' && role.trim() ? role.trim().toUpperCase() : 'PATIENT';
    if (!PUBLIC_REGISTER_ROLES.has(requestedRole)) {
      const err = new Error('Public Google registration is restricted to Patient and Doctor accounts.');
      err.status = 403;
      throw err;
    }

    const displayName = String(payload?.name || cleanEmail.split('@')[0] || 'ByteMed User').trim().slice(0, 100);
    user = new User({
      name: displayName.length >= 2 ? displayName : 'ByteMed User',
      email: cleanEmail,
      password: null,
      authProvider: 'GOOGLE',
      googleId: googleSub,
      avatarUrl: payload?.picture ? String(payload.picture).slice(0, 500) : '',
      role: requestedRole,
      credentials: requestedRole === 'DOCTOR' ? (credentials || 'Google OAuth Onboarding — Pending License Review') : null,
      specialty: requestedRole === 'DOCTOR' ? (specialty || 'General') : undefined,
      status: requestedRole === 'DOCTOR' ? 'PENDING' : 'VERIFIED',
      accountState: 'ACTIVE',
      emailVerified: true,
      totalReputationScore: requestedRole === 'DOCTOR' ? 100 : 0,
      plusRank: 'Plus 1 (+)',
      rankNumber: 1,
      lastLoginAt: new Date(),
    });
    await user.save();
    isNewUser = true;

    await logAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'USER_REGISTERED',
      targetType: 'USER',
      targetId: user._id,
      details: { role: user.role, email: user.email, authProvider: 'GOOGLE' },
    });
  }

  return {
    token: issueAuthToken(user),
    user: serializeUser(user),
    isNewUser,
  };
}

router.post('/google', async (req, res) => {
  try {
    const { credential, accessToken, role, specialty, credentials } = req.body || {};
    const hasCredential = typeof credential === 'string' && Boolean(credential.trim());
    const hasAccessToken = typeof accessToken === 'string' && Boolean(accessToken.trim());
    if (!hasCredential && !hasAccessToken) {
      return res.status(400).json({ message: 'Google Sign-In credential or access token is required.' });
    }
    const payload = hasCredential
      ? await verifyGoogleIdToken(credential.trim())
      : await verifyGoogleAccessToken(accessToken.trim());
    const authResult = await handleGooglePayload({ payload, role, specialty, credentials });
    return res.json(authResult);
  } catch (err) {
    const status = err.status || (String(err.message || '').toLowerCase().includes('token') ? 401 : 500);
    return res.status(status).json({ message: err.message || 'Google Sign-In failed.' });
  }
});

router.handleGooglePayload = handleGooglePayload;
router.verifyGoogleAccessToken = verifyGoogleAccessToken;
router.serializeUser = serializeUser;

module.exports = router;
