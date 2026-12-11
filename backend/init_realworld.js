const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const User = require('./models/User');
const Query = require('./models/Query');
const Response = require('./models/Response');
const ContributionLedger = require('./models/ContributionLedger');
const ModerationCase = require('./models/ModerationCase');
const AuditEvent = require('./models/AuditEvent');
const Notification = require('./models/Notification');
const LiveSession = require('./models/LiveSession');
const Feedback = require('./models/Feedback');
const SkinAssessment = require('./models/SkinAssessment');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bytemed';
const WIPE_ALL_USERS = process.argv.includes('--wipe-all');

const DEMO_SEED_EMAIL_REGEX = /^(patient\.|doctor\.|security\.test\.|sec_test_|google_hybrid_).+@|\.invalid$/i;

async function initRealWorld() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log('[ByteMed Init] Connected to MongoDB.');

    // Clear all clinical/demo transactional & history collections so accounts start clean
    const [
      qRes,
      rRes,
      cRes,
      mRes,
      aRes,
      nRes,
      sRes,
      fRes,
      skinRes,
    ] = await Promise.all([
      Query.deleteMany({}),
      Response.deleteMany({}),
      ContributionLedger.deleteMany({}),
      ModerationCase.deleteMany({}),
      AuditEvent.deleteMany({}),
      Notification.deleteMany({}),
      LiveSession.deleteMany({}),
      Feedback.deleteMany({}),
      SkinAssessment.deleteMany({}),
    ]);

    console.log(
      `[ByteMed Init] Cleared collections — Queries: ${qRes.deletedCount}, Responses: ${rRes.deletedCount}, Sessions: ${sRes.deletedCount}, SkinAssessments: ${skinRes.deletedCount}, Ledger/Audit/Notifications/Moderation/Feedback: ${cRes.deletedCount + aRes.deletedCount + nRes.deletedCount + mRes.deletedCount + fRes.deletedCount}`
    );

    if (WIPE_ALL_USERS) {
      const uRes = await User.deleteMany({ role: { $ne: 'ADMIN' } });
      console.log(`[ByteMed Init] --wipe-all specified: removed ${uRes.deletedCount} non-admin users.`);
    } else {
      const demoDel = await User.deleteMany({
        $or: [
          { email: { $regex: DEMO_SEED_EMAIL_REGEX } },
          { email: { $regex: /@bytemed\.com$/i }, role: { $ne: 'ADMIN' } },
        ],
      });
      console.log(`[ByteMed Init] Removed ${demoDel.deletedCount} seeded demo accounts.`);
    }

    const adminEmail = (process.env.ADMIN_EMAIL || 'admin@bytemed.com').trim().toLowerCase();
    const existingAdmin = await User.findOne({ email: adminEmail });
    if (!existingAdmin) {
      const adminPassword = process.env.ADMIN_PASSWORD || 'ByteMedAdmin!2026';
      const passwordHash = await bcrypt.hash(adminPassword, 10);
      await User.create({
        name: 'Platform Administrator',
        email: adminEmail,
        passwordHash,
        role: 'ADMIN',
        isVerified: true,
        isEmailVerified: true,
        authProvider: 'LOCAL',
        lastActiveAt: new Date(),
      });
      console.log(`[ByteMed Init] Created bootstrap Admin user: ${adminEmail}`);
    } else {
      console.log(`[ByteMed Init] Preserved Admin user: ${adminEmail}`);
    }

    const remainingUsers = await User.countDocuments({});
    console.log(`[ByteMed Init] Done. Remaining user accounts in DB: ${remainingUsers}`);
    process.exit(0);
  } catch (err) {
    console.error('[ByteMed Init] Error:', err);
    process.exit(1);
  }
}

initRealWorld();
