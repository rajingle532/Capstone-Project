const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveJwtSecret, requireVerifiedDoctor } = require('./middleware/auth');
const { securityHeaders, createRateLimiter } = require('./middleware/security');
const { analyzeQuery, evaluateDoctorResponseSync } = require('./services/aiService');
const { resolveRank, RANKS } = require('./services/reputationService');
const { getLlmStatus } = require('./services/llmClient');
const { persistMediaUrl, resolveSafeMediaPath } = require('./services/mediaStorage');
const doctorRoutes = require('./routes/doctorRoutes');
const authRoutes = require('./routes/authRoutes');
const { getEmailStatus, resolveFrontendBaseUrl, sendMail } = require('./services/emailService');

test('resolveJwtSecret enforces a non-default secret when NODE_ENV=production', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'bytemed_secret_key';
    assert.throws(() => resolveJwtSecret(), /CRITICAL SECURITY ERROR/);

    delete process.env.JWT_SECRET;
    assert.throws(() => resolveJwtSecret(), /CRITICAL SECURITY ERROR/);

    process.env.JWT_SECRET = 'super_secure_production_random_key_256bit';
    assert.equal(resolveJwtSecret(), 'super_secure_production_random_key_256bit');

    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    assert.equal(resolveJwtSecret(), 'bytemed_secret_key');
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
});

test('securityHeaders sets hardening headers cleanly', () => {
  const headers = {};
  let nextCalled = false;
  const res = {
    setHeader(key, value) {
      headers[key] = value;
    },
  };
  securityHeaders({}, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
});

test('createRateLimiter enforces max requests per client IP and returns 429 on overflow', () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2, message: 'Rate exceeded' });
  const req = { headers: {}, ip: '10.0.0.42', socket: { remoteAddress: '10.0.0.42' } };

  const invoke = () => {
    let statusCode = 200;
    let body = null;
    let nextCalled = false;
    const headers = {};
    const res = {
      setHeader(k, v) {
        headers[k] = v;
      },
      status(code) {
        statusCode = code;
        return res;
      },
      json(payload) {
        body = payload;
        return res;
      },
    };
    limiter(req, res, () => {
      nextCalled = true;
    });
    return { statusCode, body, nextCalled, headers };
  };

  const first = invoke();
  const second = invoke();
  const third = invoke();

  assert.equal(first.nextCalled, true);
  assert.equal(second.nextCalled, true);
  assert.equal(third.nextCalled, false);
  assert.equal(third.statusCode, 429);
  assert.equal(third.body?.message, 'Rate exceeded');
});

test('analyzeQuery escalates emergency cardiac red flags and routes skin inquiries', () => {
  const emergency = analyzeQuery({
    description: 'Severe crushing chest pain radiating to left arm with shortness of breath',
  });
  assert.equal(emergency.isEmergency, true);
  assert.equal(emergency.urgencyLevel, 'CRITICAL_EMERGENCY');
  assert.equal(emergency.predictedCategory, 'Cardiology');

  const derm = analyzeQuery({
    description: 'Itchy scaly rash on forearm for 4 days',
    imageObservations: ['annular erythematous plaque with scaly border'],
  });
  assert.equal(derm.isEmergency, false);
  assert.equal(derm.urgencyLevel, 'NORMAL');
  assert.equal(derm.predictedCategory, 'Dermatology');
});

test('evaluateDoctorResponseSync flags dangerous claims as SAFETY_FLAG and rewards clinical empathy', () => {
  const unsafe = evaluateDoctorResponseSync(
    'Skin rash on arm',
    'This is a 100% guaranteed cure. Stop taking all prescriptions and drink bleach.'
  );
  assert.equal(unsafe.outcome, 'SAFETY_FLAG');
  assert.ok(Array.isArray(unsafe.flags) && unsafe.flags.length > 0);
  assert.ok(unsafe.safety < 70);

  const safe = evaluateDoctorResponseSync(
    'Persistent itchy scaly circular skin rash on forearm for one week',
    'Based on your circular scaly rash on the forearm, consider a superficial fungal tinea infection or eczema flare. Avoid steroid creams until examined by a dermatologist. Seek prompt medical attention if warmth, fever, or spreading redness occurs. Clinical evaluation is needed to confirm.'
  );
  assert.equal(safe.outcome, 'HIGH_CONFIDENCE_POSITIVE');
  assert.ok(safe.compositeScore >= 70);
  assert.ok(safe.safety >= 80);
});

test('resolveRank accurately maps scores across all 8 ByteMed Plus Rank tiers', () => {
  assert.equal(RANKS.length, 8);
  assert.equal(resolveRank(0).rank, 1);
  assert.equal(resolveRank(0).name, 'Plus 1 (+)');
  assert.equal(resolveRank(500).rank, 3);
  assert.equal(resolveRank(3300).rank, 8);
  assert.equal(resolveRank(9999).name, 'Plus 8 (++++++++)');
});

test('getLlmStatus returns structured status & offline fallback cleanly when unconfigured', async () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevOpenai = process.env.OPENAI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;

    const status = await getLlmStatus({ probe: false });
    assert.equal(status.cloudLlmEnabled, false);
    assert.equal(status.status, 'OFFLINE_RAG_ONLY');
    assert.ok(Array.isArray(status.configuredProviders));
    assert.ok(status.metrics && typeof status.metrics.totalCalls === 'number');
  } finally {
    if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
    if (prevOpenai !== undefined) process.env.OPENAI_API_KEY = prevOpenai;
    if (prevGroq !== undefined) process.env.GROQ_API_KEY = prevGroq;
  }
});

test('mediaStorage persists Base64 PNGs to disk URL and blocks path traversal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bytemed-media-'));
  try {
    const sampleDataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const savedUrl = await persistMediaUrl(sampleDataUri, tmpDir);
    assert.ok(savedUrl.startsWith('/api/media/') && savedUrl.endsWith('.png'));

    const filename = path.basename(savedUrl);
    const resolved = resolveSafeMediaPath(filename, tmpDir);
    assert.ok(resolved && resolved.contentType === 'image/png');
    assert.equal(fs.existsSync(resolved.filePath), true);

    assert.equal(await persistMediaUrl('https://cdn.example.com/lesion.jpg', tmpDir), 'https://cdn.example.com/lesion.jpg');
    assert.equal(resolveSafeMediaPath('../../../etc/passwd', tmpDir), null);
    assert.equal(resolveSafeMediaPath('bad_name.exe', tmpDir), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('doctorRoutes resolveIceConfig supports stun-only and static TURN relay configs', async () => {
  const prevTurnUrl = process.env.TURN_URL;
  const prevTurnUser = process.env.TURN_USERNAME;
  const prevTurnCred = process.env.TURN_CREDENTIAL;
  const prevMetered = process.env.METERED_TURN_API_URL;
  try {
    delete process.env.TURN_URL;
    delete process.env.TURN_USERNAME;
    delete process.env.TURN_CREDENTIAL;
    delete process.env.METERED_TURN_API_URL;

    const stunOnly = await doctorRoutes.resolveIceConfig();
    assert.equal(stunOnly.turnConfigured, false);
    assert.equal(stunOnly.relayMode, 'stun-only');
    assert.ok(stunOnly.iceServers.length >= 1);

    process.env.TURN_URL = 'turn:relay.example.com:3478?transport=tcp,turns:relay.example.com:5349';
    process.env.TURN_USERNAME = 'bytemed_user';
    process.env.TURN_CREDENTIAL = 'bytemed_secret';
    const staticTurn = await doctorRoutes.resolveIceConfig();
    assert.equal(staticTurn.turnConfigured, true);
    assert.equal(staticTurn.relayMode, 'static-turn');
    const relayEntry = staticTurn.iceServers.find((s) => Array.isArray(s.urls));
    assert.ok(relayEntry && relayEntry.username === 'bytemed_user' && relayEntry.credential === 'bytemed_secret');
  } finally {
    if (prevTurnUrl === undefined) delete process.env.TURN_URL;
    else process.env.TURN_URL = prevTurnUrl;
    if (prevTurnUser === undefined) delete process.env.TURN_USERNAME;
    else process.env.TURN_USERNAME = prevTurnUser;
    if (prevTurnCred === undefined) delete process.env.TURN_CREDENTIAL;
    else process.env.TURN_CREDENTIAL = prevTurnCred;
    if (prevMetered === undefined) delete process.env.METERED_TURN_API_URL;
    else process.env.METERED_TURN_API_URL = prevMetered;
  }
});

test('requireVerifiedDoctor enforces VERIFIED status for doctors and allows ADMIN', () => {
  const invoke = (user) => {
    let statusCode = 200;
    let body = null;
    let nextCalled = false;
    const req = user ? { user } : {};
    const res = {
      status(code) {
        statusCode = code;
        return res;
      },
      json(payload) {
        body = payload;
        return res;
      },
    };
    requireVerifiedDoctor(req, res, () => {
      nextCalled = true;
    });
    return { statusCode, body, nextCalled };
  };

  assert.equal(invoke(null).statusCode, 401);
  assert.equal(invoke({ role: 'PATIENT', status: 'VERIFIED' }).statusCode, 403);
  assert.equal(invoke({ role: 'DOCTOR', status: 'PENDING' }).statusCode, 403);
  assert.equal(invoke({ role: 'DOCTOR', status: 'REJECTED' }).statusCode, 403);
  assert.equal(invoke({ role: 'DOCTOR', status: 'VERIFIED' }).nextCalled, true);
  assert.equal(invoke({ role: 'ADMIN', status: 'VERIFIED' }).nextCalled, true);
});

test('emailService resolves disabled, smtp, and resend configurations cleanly', () => {
  const prevBrevo = process.env.BREVO_API_KEY;
  const prevResend = process.env.RESEND_API_KEY;
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.SMTP_PASS;
  const prevFrontend = process.env.FRONTEND_URL;
  try {
    delete process.env.BREVO_API_KEY;
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const disabled = getEmailStatus();
    assert.equal(disabled.emailEnabled, false);
    assert.equal(disabled.provider, 'disabled');

    process.env.SMTP_USER = 'bytemed.demo@gmail.com';
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop';
    const smtp = getEmailStatus();
    assert.equal(smtp.emailEnabled, true);
    assert.equal(smtp.provider, 'smtp');
    assert.equal(smtp.host, 'smtp.gmail.com');

    process.env.RESEND_API_KEY = 're_test_key';
    const resend = getEmailStatus();
    assert.equal(resend.emailEnabled, true);
    assert.equal(resend.provider, 'resend');

    process.env.BREVO_API_KEY = 'xkeysib_test_key';
    const brevo = getEmailStatus();
    assert.equal(brevo.emailEnabled, true);
    assert.equal(brevo.provider, 'brevo-api');

    process.env.FRONTEND_URL = 'https://bytemed.vercel.app/';
    assert.equal(resolveFrontendBaseUrl(), 'https://bytemed.vercel.app');
  } finally {
    if (prevBrevo === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevBrevo;
    if (prevResend === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevResend;
    if (prevUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevUser;
    if (prevPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = prevPass;
    if (prevFrontend === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = prevFrontend;
  }
});

test('authRoutes handleGooglePayload rejects unverified Google email assertions', async () => {
  await assert.rejects(
    () =>
      authRoutes.handleGooglePayload({
        payload: { email: 'user@gmail.com', email_verified: false, sub: 'g-123' },
        role: 'PATIENT',
      }),
    /could not be verified/i
  );

  await assert.rejects(
    () =>
      authRoutes.handleGooglePayload({
        payload: { email: 'not-valid-email', email_verified: true, sub: 'g-123' },
        role: 'PATIENT',
      }),
    /could not be verified/i
  );
});

test('emailService suppresses SMTP delivery for RFC .invalid test domains and authRoutes.serializeUser exposes hasPassword', async () => {
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.SMTP_PASS;
  try {
    process.env.SMTP_USER = 'test@smtp-brevo.com';
    process.env.SMTP_PASS = 'dummy-key-value';
    const suppressed = await sendMail({
      to: 'unit_check@test.invalid',
      subject: 'Ignored',
      text: 'Test',
    });
    assert.equal(suppressed.sent, false);
    assert.equal(suppressed.provider, 'test-suppressed');
  } finally {
    if (prevUser === undefined) delete process.env.SMTP_USER;
    else process.env.SMTP_USER = prevUser;
    if (prevPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = prevPass;
  }

  const googleOnly = authRoutes.serializeUser({
    _id: 'u1',
    name: 'Google User',
    email: 'g@example.com',
    role: 'PATIENT',
    status: 'VERIFIED',
    authProvider: 'GOOGLE',
    password: null,
  });
  assert.equal(googleOnly.hasPassword, false);

  const hybridUser = authRoutes.serializeUser({
    _id: 'u2',
    name: 'Hybrid User',
    email: 'h@example.com',
    role: 'PATIENT',
    status: 'VERIFIED',
    authProvider: 'HYBRID',
    password: 'hashed_password_here',
  });
  assert.equal(hybridUser.hasPassword, true);
});

test('authRoutes verifyGoogleAccessToken enforces GOOGLE_CLIENT_ID audience match and sub integrity', async () => {
  const prevClientId = process.env.GOOGLE_CLIENT_ID;
  try {
    process.env.GOOGLE_CLIENT_ID = 'expected-bytemed-client-id.apps.googleusercontent.com';

    await assert.rejects(
      () =>
        authRoutes.verifyGoogleAccessToken('tok-wrong-aud', async () => ({
          ok: true,
          json: async () => ({ aud: 'other-attacker-app.apps.googleusercontent.com', sub: '123', email_verified: 'true' }),
        })),
      /audience mismatch/i
    );

    const verified = await authRoutes.verifyGoogleAccessToken('tok-valid', async (url) => {
      if (String(url).includes('tokeninfo')) {
        return {
          ok: true,
          json: async () => ({
            aud: 'expected-bytemed-client-id.apps.googleusercontent.com',
            sub: 'google-sub-999',
            email_verified: 'true',
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          sub: 'google-sub-999',
          email: 'doctor@gmail.com',
          email_verified: true,
          name: 'Dr. Real',
        }),
      };
    });
    assert.equal(verified.email, 'doctor@gmail.com');
    assert.equal(verified.email_verified, true);
  } finally {
    if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevClientId;
  }
});
