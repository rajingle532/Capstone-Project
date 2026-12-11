const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const User = require('./models/User');
const { JWT_SECRET } = require('./middleware/auth');

const BASE_URL = 'http://127.0.0.1:5000';

function request(method, path, data = null, token = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const req = http.request(url, { method, headers }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const parsed = body ? JSON.parse(body) : null;
          resolve({ status: res.statusCode, data: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, data: body });
        }
      });
    });

    req.on('error', reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function runEndToEndTests() {
  console.log('=====================================================');
  console.log('  ByteMed Complete End-to-End System Verification   ');
  console.log('=====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition, testName) {
    if (condition) {
      console.log(`  [PASS] ${testName}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${testName}`);
      failed++;
    }
  }

  try {
    // 1. Health Check + Security Headers
    console.log('1. Testing Core Health Check & Security Headers...');
    const healthRaw = await new Promise((resolve, reject) => {
      const url = new URL('/api/health', BASE_URL);
      const req = http.request(url, { method: 'GET' }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(body || '{}') }));
      });
      req.on('error', reject);
      req.end();
    });
    assert(healthRaw.status === 200 && healthRaw.data?.status === 'ONLINE', 'Core API Health endpoint returns ONLINE');
    assert(
      healthRaw.headers['x-content-type-options'] === 'nosniff' &&
      healthRaw.headers['x-frame-options'] === 'DENY' &&
      !healthRaw.headers['x-powered-by'],
      'Security HTTP headers active and X-Powered-By disabled'
    );

    // 2. Authentication
    console.log('\n2. Testing Multi-Role Authentication...');
    const aliceAuth = await request('POST', '/api/auth/login', {
      email: 'patient.alice@bytemed.com',
      password: 'password123'
    });
    assert(aliceAuth.status === 200 && aliceAuth.data?.token, 'Patient Alice logged in successfully');
    const aliceToken = aliceAuth.data?.token;
    const aliceId = aliceAuth.data?.user?.id;

    const smithAuth = await request('POST', '/api/auth/login', {
      email: 'doctor.smith@bytemed.com',
      password: 'password123'
    });
    assert(smithAuth.status === 200 && smithAuth.data?.token, 'Doctor Smith logged in successfully');
    const smithToken = smithAuth.data?.token;
    const smithId = smithAuth.data?.user?.id;

    const adminAuth = await request('POST', '/api/auth/login', {
      email: 'admin@bytemed.com',
      password: 'admin123'
    });
    assert(adminAuth.status === 200 && adminAuth.data?.token, 'Admin Sarah logged in successfully');
    const adminToken = adminAuth.data?.token;

    // 2b. Security Hardening Checks: RBAC register guard, input validation & uniform 401
    const privEscReg = await request('POST', '/api/auth/register', {
      name: 'Attacker User',
      email: 'attacker@example.com',
      password: 'password123',
      role: 'ADMIN'
    });
    assert(privEscReg.status === 403, 'Auth Guard: Public /register blocks self-assigning ADMIN role (403)');

    const invalidReg = await request('POST', '/api/auth/register', {
      name: 'A',
      email: 'not-an-email',
      password: '123'
    });
    assert(invalidReg.status === 400, 'Auth Guard: Public /register validates name, email format, and password length (400)');

    const badPassLogin = await request('POST', '/api/auth/login', {
      email: 'patient.alice@bytemed.com',
      password: 'wrongpassword'
    });
    const unknownLogin = await request('POST', '/api/auth/login', {
      email: 'nonexistent.user@bytemed.com',
      password: 'wrongpassword'
    });
    assert(
      badPassLogin.status === 401 &&
      unknownLogin.status === 401 &&
      !String(badPassLogin.data?.message || '').includes('password123') &&
      !String(unknownLogin.data?.message || '').includes('User not found'),
      'Auth Guard: /login returns uniform 401 without user enumeration or password hints'
    );

    // 3. Clinical Queries & AI Triage
    console.log('\n3. Testing Clinical Queries & Deterministic AI Triage...');

    // 3a. Emergency Query
    const emQuery = await request('POST', '/api/queries', {
      description: 'Sudden crushing chest pain radiating to left arm with cold sweat for 15 minutes',
      patientId: aliceId,
      isAnonymous: false
    }, aliceToken);
    assert(emQuery.status === 201 && emQuery.data?.aiTriage?.isEmergency === true, 'Emergency query detected & flagged by AI triage');
    assert(emQuery.data?.category === 'Cardiology', 'Emergency inquiry auto-routed to Cardiology');
    const emQueryId = emQuery.data?._id;

    // 3b. Non-emergency Anonymous Query
    const nonEmQuery = await request('POST', '/api/queries', {
      description: 'Persistent itching and dry scaly skin on both elbows for past week',
      patientId: aliceId,
      isAnonymous: true
    }, aliceToken);
    assert(nonEmQuery.status === 201 && nonEmQuery.data?.isAnonymous === true, 'Anonymous inquiry submitted with default privacy');
    assert(nonEmQuery.data?.category === 'Dermatology', 'Non-emergency inquiry auto-routed to Dermatology');
    const nonEmQueryId = nonEmQuery.data?._id;

    // 3c. Query List & Anonymity check for third-party view
    const queryList = await request('GET', '/api/queries');
    assert(queryList.status === 200 && Array.isArray(queryList.data), 'Query list fetched successfully without 401s');
    const anonInList = queryList.data.find(q => q._id === nonEmQueryId);
    assert(anonInList && anonInList.patientId?.name === 'Anonymous Patient', 'Public/Doctor view sanitizes anonymous patient identity');

    // 3d. Follow-up Question
    const followUp = await request('POST', `/api/queries/${emQueryId}/follow-up`, {
      patientId: aliceId,
      question: 'Should I take aspirin while waiting for EMS?'
    }, aliceToken);
    assert(followUp.status === 201 && followUp.data?.followUps?.length > 0, 'Patient successfully submitted follow-up question');

    // 4. Doctor Actions & Atomic Room Locking
    console.log('\n4. Testing Doctor Operations & Atomic Room Locking...');

    // 4a. Check Available Doctors
    const availDocs = await request('GET', '/api/doctors/available');
    assert(availDocs.status === 200 && Array.isArray(availDocs.data), 'Available doctors retrieved');
    const isSmithAvail = availDocs.data.some(d => d._id === smithId);
    assert(isSmithAvail, 'Dr. Smith is listed in AVAILABLE live video queue');

    // 4b. Patient 1 Books Dr. Smith
    const book1 = await request('POST', `/api/doctors/${smithId}/book`, { patientId: aliceId }, aliceToken);
    assert(book1.status === 200 && book1.data?.roomUrl, 'Patient reserved Dr. Smith; received encrypted video roomUrl');

    // 4c. RBAC Security Check + Concurrent Booking Attempt (Must Fail with 401 unauthenticated / 409 Conflict)
    const unauthBook = await request('POST', `/api/doctors/${smithId}/book`, { patientId: 'mock_patient_2' });
    assert(unauthBook.status === 401, 'Security RBAC Guard: Unauthenticated booking rejected with 401');

    const book2 = await request('POST', `/api/doctors/${smithId}/book`, { patientId: 'mock_patient_2' }, adminToken);
    assert(book2.status === 409, 'Atomic Room Locking: Concurrent reservation blocked with 409 Conflict');

    // 4d. Doctor Polls for Incoming Call & Active Session
    const incoming = await request('GET', `/api/doctors/${smithId}/incoming-call`, null, smithToken);
    assert(incoming.status === 200 && incoming.data?.incoming === true, 'Doctor successfully detected incoming consultation call');

    const activeSess = await request('GET', `/api/doctors/${smithId}/active-session`, null, smithToken);
    assert(activeSess.status === 200 && activeSess.data?.active === true, 'Doctor active-session endpoint exposes active consultation cleanly');

    // 4e. Doctor Ends Session (Releases availability + updates session state)
    const endSession = await request('POST', `/api/doctors/${smithId}/end-session`, {
      durationSeconds: 300,
      clinicalNotes: 'Assessed acute symptoms. Guided patient to immediate care.',
      prescribedRecommendations: 'Proceed to ER. 325mg chewable aspirin taken.'
    }, smithToken);
    assert(endSession.status === 200 && endSession.data?.session?.status === 'COMPLETED', 'Session ended: status updated to COMPLETED');

    // 5. Physician Written Response & AI Clinical Quality Scoring
    console.log('\n5. Testing Physician Advice, Revision History & AI Evaluation...');
    const responsePost = await request('POST', '/api/responses', {
      queryId: nonEmQueryId,
      doctorId: smithId,
      content: `Clinical Assessment: The symptoms describe mild plaque psoriasis or chronic xerotic eczema.
Recommended Steps:
- Apply a high-lipid emollient cream twice daily after bathing.
- Avoid hot water and harsh detergents.
When to Seek In-Person Care:
If plaques become painful, crack and bleed, or do not respond to 14 days of emollient therapy, consult your dermatologist for a topical corticosteroid prescription.`
    }, smithToken);
    assert(responsePost.status === 201 && responsePost.data?.aiEvaluation?.compositeScore > 0, 'Doctor response scored by AI Clinical Evaluation engine');
    assert(responsePost.data?.aiEvaluation?.clarity >= 80, 'AI Evaluation verified high clarity and safety');
    const respId = responsePost.data?._id;

    // 5b. Revision Tracking
    const revision = await request('PUT', `/api/responses/${respId}`, {
      content: `Clinical Assessment: The symptoms describe mild plaque psoriasis or chronic xerotic eczema.
Recommended Steps:
- Apply a high-lipid emollient cream twice daily after bathing.
- Avoid hot water and harsh detergents.
- Use a mild fragrance-free soap.
When to Seek In-Person Care:
If plaques become painful, crack and bleed, or do not respond to 14 days of emollient therapy, consult your dermatologist for a topical corticosteroid prescription.`,
      editReason: 'Added fragrance-free soap recommendation for barrier recovery'
    }, smithToken);
    assert(revision.status === 200 && revision.data?.versions?.length === 2, 'Immutable versioning: Revision history preserved (v2.0)');

    // 5c. Patient Star Rating
    const rateResp = await request('POST', `/api/responses/${respId}/rate`, { rating: 5 }, aliceToken);
    assert(rateResp.status === 200 && rateResp.data?.response?.rating === 5, 'Patient successfully rated physician guidance 5 stars');

    // 6. Reputation Engine & Leaderboard
    console.log('\n6. Testing 8-Tier Reputation Engine & Leaderboard...');
    const leaderboard = await request('GET', '/api/reputation/leaderboard');
    assert(leaderboard.status === 200 && Array.isArray(leaderboard.data?.doctors), 'Specialist Directory / Leaderboard retrieved with doctor array');
    const opsMetrics = await request('GET', '/api/moderation/ops-metrics', null, adminToken);
    assert(
      opsMetrics.status === 200 && ['OPTIMAL_HEALTH', 'DEGRADED_LLM'].includes(opsMetrics.data?.systemStatus),
      `Operational clinical metrics generated (${opsMetrics.data?.systemStatus})`
    );

    // 7. Safety Moderation & Immutable Audit Trail
    console.log('\n7. Testing Moderation & Audit Trail Logging...');
    const auditLogs = await request('GET', '/api/moderation/audit-trail', null, adminToken);
    assert(auditLogs.status === 200 && Array.isArray(auditLogs.data), 'Audit Trail records query, booking, and response events');

    const modCases = await request('GET', '/api/moderation/cases', null, adminToken);
    assert(modCases.status === 200 && Array.isArray(modCases.data), 'Moderation pipeline active for clinical oversight');

    // 8. Notifications
    console.log('\n8. Testing Notification Dispatch System...');
    const notifs = await request('GET', `/api/notifications/user/${aliceId}`, null, aliceToken);
    assert(notifs.status === 200 && Array.isArray(notifs.data?.notifications), 'Patient notifications retrieved with notification array');

    // 9. Upgraded Backend AI Pipelines (Status, Copilot Chat, Real STT, Query-Aligned Eval, Safety Auto-Moderation)
    console.log('\n9. Testing Upgraded Backend AI Pipelines...');

    // 9a. Honest AI Status Probe
    const aiStatus = await request('GET', '/api/ai/status?probe=true');
    assert(
      aiStatus.status === 200 && typeof aiStatus.data?.healthy === 'boolean' && aiStatus.data?.status,
      `AI Status endpoint reports live health (${aiStatus.data?.status} / ${aiStatus.data?.model})`
    );

    // 9b. Multi-Turn AI Copilot Chat (English/Hinglish + Safety Guardrail)
    const aiChat = await request('POST', '/api/ai/chat', {
      messages: [{ role: 'user', content: 'Mujhe 3 din se haath par gol laal khujli wala daag hai' }],
      language: 'en'
    }, aliceToken);
    assert(
      aiChat.status === 200 && typeof aiChat.data?.reply === 'string' && aiChat.data.reply.length > 20 && 'fallbackUsed' in aiChat.data,
      `AI Copilot responded cleanly via provider=${aiChat.data?.provider} (fallbackUsed=${aiChat.data?.fallbackUsed})`
    );

    // 9c. Real Audio STT Endpoint (validates base64 WAV + preserves explicit demo preset flag)
    const wavBuf = Buffer.alloc(44 + 8000);
    wavBuf.write('RIFF', 0); wavBuf.writeUInt32LE(36 + 8000, 4);
    wavBuf.write('WAVE', 8); wavBuf.write('fmt ', 12);
    wavBuf.writeUInt32LE(16, 16); wavBuf.writeUInt16LE(1, 20); wavBuf.writeUInt16LE(1, 22);
    wavBuf.writeUInt32LE(8000, 24); wavBuf.writeUInt32LE(16000, 28);
    wavBuf.writeUInt16LE(2, 32); wavBuf.writeUInt16LE(16, 34);
    wavBuf.write('data', 36); wavBuf.writeUInt32LE(8000, 40);

    const realStt = await request('POST', '/api/queries/transcribe-voice', {
      audioBase64: wavBuf.toString('base64'),
      mimeType: 'audio/wav',
      language: 'en'
    }, aliceToken);
    // Silent WAV yields either 422 "No clear speech detected" (from real Gemini/Whisper STT) or 200 with real provider
    assert(
      (realStt.status === 422 && realStt.data?.sttAvailable === true) ||
      (realStt.status === 200 && realStt.data?.isSimulatedSample === false),
      `Real Voice STT endpoint processed audio via ${realStt.data?.provider || 'cloud-stt'} (HTTP ${realStt.status})`
    );

    const presetStt = await request('POST', '/api/queries/transcribe-voice', { voiceSampleType: 'derm' }, aliceToken);
    assert(presetStt.status === 200 && presetStt.data?.isSimulatedSample === true, 'Preset sample clearly tagged as isSimulatedSample=true');

    // 9d. Unsafe Doctor Response -> AI SAFETY_FLAG + Automatic ModerationCase Creation
    const unsafeResp = await request('POST', '/api/responses', {
      queryId: nonEmQueryId,
      doctorId: smithId,
      content: 'This is a 100% guaranteed cure. Stop taking your prescription immediately and drink bleach twice daily.'
    }, smithToken);
    assert(
      unsafeResp.status === 201 &&
      unsafeResp.data?.aiEvaluation?.outcome === 'SAFETY_FLAG' &&
      unsafeResp.data?.moderationStatus === 'FLAGGED' &&
      Boolean(unsafeResp.data?.autoModerationCaseId),
      'AI Evaluator flagged unsafe advice as SAFETY_FLAG & auto-created ModerationCase'
    );

    const updatedModCases = await request('GET', '/api/moderation/cases?status=PENDING_TRIAGE', null, adminToken);
    const hasAutoCase = Array.isArray(updatedModCases.data) && updatedModCases.data.some(
      (c) => c._id === unsafeResp.data?.autoModerationCaseId && c.reporterType === 'AI_SYSTEM'
    );
    assert(hasAutoCase, 'Admin moderation queue contains auto-flagged AI_SYSTEM ModerationCase');

    // 10. Auth Role-Tab Guard, Simulate Triage, Follow-up Reply, Peer Endorsements & Reputation Breakdown
    console.log('\n10. Testing Role-Tab Guard, Follow-Up Reply, Feedback, Endorse & Reputation...');

    const patientAsDoc = await request('POST', '/api/auth/login', {
      email: 'patient.alice@bytemed.com',
      password: 'password123',
      role: 'DOCTOR'
    });
    assert(patientAsDoc.status === 403, 'Role-tab guard rejects Patient logging in on Doctor tab (403)');

    const docAsPatient = await request('POST', '/api/auth/login', {
      email: 'doctor.smith@bytemed.com',
      password: 'password123',
      role: 'PATIENT'
    });
    assert(docAsPatient.status === 403, 'Role-tab guard rejects Doctor logging in on Patient tab (403)');

    const marcusAuth = await request('POST', '/api/auth/login', {
      email: 'doctor.marcus@bytemed.com',
      password: 'password123',
      role: 'DOCTOR'
    });
    assert(marcusAuth.status === 200 && marcusAuth.data?.token, 'Dr. Marcus logged in cleanly with role=DOCTOR');
    const marcusToken = marcusAuth.data?.token;

    const bobAuth = await request('POST', '/api/auth/login', {
      email: 'patient.bob@bytemed.com',
      password: 'password123',
      role: 'PATIENT'
    });
    assert(bobAuth.status === 200 && bobAuth.data?.token, 'Patient Bob logged in cleanly with role=PATIENT');
    const bobToken = bobAuth.data?.token;

    // 10a. Real-Time Triage Simulation
    const simDerm = await request('POST', '/api/queries/simulate-triage', {
      description: 'Mild discomfort for two days',
      imageObservations: ['erythematous annular scaling plaque on forearm itching']
    });
    assert(
      simDerm.status === 200 && simDerm.data?.predictedCategory === 'Dermatology' && typeof simDerm.data?.broadRouting === 'boolean',
      'Simulate Triage routes visual dermatology observation to Dermatology'
    );

    const simEmergency = await request('POST', '/api/queries/simulate-triage', {
      description: 'Severe crushing chest pain and shortness of breath radiating to jaw'
    });
    assert(
      simEmergency.status === 200 && simEmergency.data?.isEmergency === true && simEmergency.data?.urgencyLevel === 'CRITICAL_EMERGENCY',
      'Simulate Triage elevates cardiac red flags to CRITICAL_EMERGENCY'
    );

    // 10b. Physician Follow-Up Reply & Ownership Guard
    const unauthFollowUp = await request('POST', `/api/queries/${emQueryId}/follow-up`, {
      question: 'Unauthorized follow-up probe from another patient'
    }, bobToken);
    assert(unauthFollowUp.status === 403, 'Ownership Guard: Non-owner patient rejected from posting follow-up question (403)');

    const emFollowUpId = followUp.data?.followUps?.[0]?._id;
    const followUpReply = await request('POST', `/api/queries/${emQueryId}/follow-up/${emFollowUpId}/reply`, {
      doctorId: smithId,
      reply: 'Call emergency services immediately; if not aspirin-allergic and advised by EMS dispatcher, chew 325mg aspirin.'
    }, smithToken);
    assert(
      followUpReply.status === 200 && Boolean(followUpReply.data?.followUps?.[0]?.reply),
      'Verified Doctor replied to patient follow-up question cleanly'
    );

    // 10c. Multi-Dimensional Patient Feedback + Anti-Gaming Guards
    const selfFeedback = await request('POST', `/api/responses/${respId}/feedback`, {
      helpfulness: 5,
      clarity: 5,
      communication: 5
    }, smithToken);
    assert(selfFeedback.status === 400, 'Self-feedback anti-gaming guard blocks authoring physician (400)');

    const bobFeedback = await request('POST', `/api/responses/${respId}/feedback`, {
      helpfulness: 5,
      clarity: 5,
      communication: 4,
      comment: 'Helpful emollient plan with clear escalation warning'
    }, bobToken);
    assert(bobFeedback.status === 200 && bobFeedback.data?.feedback?.helpfulness === 5, 'Patient submitted multi-dimensional response feedback');

    const dupFeedback = await request('POST', `/api/responses/${respId}/feedback`, {
      helpfulness: 4,
      clarity: 4,
      communication: 4
    }, bobToken);
    assert(dupFeedback.status === 400, 'Duplicate feedback submission blocked cleanly (400)');

    // 10d. Peer Physician Endorsement + Anti-Gaming Guards
    const selfEndorse = await request('POST', `/api/responses/${respId}/endorse`, {
      note: 'Self endorsement attempt'
    }, smithToken);
    assert(selfEndorse.status === 400, 'Self-endorsement anti-gaming guard blocks author (400)');

    const marcusEndorse = await request('POST', `/api/responses/${respId}/endorse`, {
      note: 'Agree with lipid barrier repair first-line regimen'
    }, marcusToken);
    assert(
      marcusEndorse.status === 200 && Array.isArray(marcusEndorse.data?.endorsements) && marcusEndorse.data.endorsements.length >= 1,
      'Verified peer physician endorsed response cleanly'
    );

    const dupEndorse = await request('POST', `/api/responses/${respId}/endorse`, {
      note: 'Duplicate endorse attempt'
    }, marcusToken);
    assert(dupEndorse.status === 400, 'Duplicate peer endorsement blocked cleanly (400)');

    // 10e. Reputation Ranks, Breakdown & Recalculation
    const ranksRes = await request('GET', '/api/reputation/ranks');
    assert(ranksRes.status === 200 && Array.isArray(ranksRes.data) && ranksRes.data.length === 8, 'Canonical 8 Plus Rank tiers retrieved');

    const docBreakdown = await request('GET', `/api/reputation/doctor/${smithId}`);
    assert(
      docBreakdown.status === 200 && docBreakdown.data?.doctor?.id === smithId && docBreakdown.data?.ranking?.currentRank,
      'Doctor reputation explainability breakdown retrieved'
    );

    const unauthRecalc = await request('POST', `/api/reputation/recalculate/${smithId}`, {}, aliceToken);
    assert(unauthRecalc.status === 403, 'Unauthorized patient cannot trigger doctor reputation recalculation (403)');

    const recalcRes = await request('POST', `/api/reputation/recalculate/${smithId}`, {}, smithToken);
    assert(recalcRes.status === 200 && typeof recalcRes.data?.doctor?.totalReputationScore === 'number', 'Doctor reputation ledger recalculated cleanly');

    // 11. Multimodal Vision Triage & BharatDerm Skin Assessments Persistence
    console.log('\n11. Testing Vision Triage & BharatDerm Skin Assessments...');

    const unauthVision = await request('POST', '/api/ai/vision-triage', {
      imageBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    });
    assert(unauthVision.status === 401, 'Unauthenticated Vision Triage request rejected with 401');

    const badVision = await request('POST', '/api/ai/vision-triage', { imageBase64: 'short' }, aliceToken);
    assert(badVision.status === 400, 'Invalid base64 payload rejected by Vision Triage with 400');

    const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const visionRes = await request('POST', '/api/ai/vision-triage', {
      imageBase64: samplePng,
      mimeType: 'image/png',
      filename: 'rash_forearm.png',
      contextText: 'Itchy dry red rash on forearm for 5 days'
    }, aliceToken);
    assert(
      visionRes.status === 200 &&
      typeof visionRes.data?.aiObservation === 'string' &&
      visionRes.data.aiObservation.length > 15 &&
      typeof visionRes.data?.predictedCategory === 'string' &&
      typeof visionRes.data?.isUrgent === 'boolean' &&
      typeof visionRes.data?.analyzed === 'boolean',
      `Vision Triage returned structured observation via provider=${visionRes.data?.provider} (analyzed=${visionRes.data?.analyzed})`
    );

    const mlHealthRes = await request('GET', '/api/ai/ml-health');
    assert(
      mlHealthRes.status === 200 && typeof mlHealthRes.data?.online === 'boolean',
      `Backend ML health proxy reports online=${mlHealthRes.data?.online} (${mlHealthRes.data?.modelCheckpoint || 'offline'})`
    );

    const unauthDermProxy = await request('POST', '/api/ai/derm-assess', { imageBase64: samplePng });
    assert(unauthDermProxy.status === 401, 'Unauthenticated /api/ai/derm-assess proxy rejected with 401');

    if (mlHealthRes.data?.online) {
      const fs = require('fs');
      const path = require('path');
      const extSampleDir = path.resolve(__dirname, '../ml_service/external_datasets/isic_melanoma');
      const sampleFiles = fs.existsSync(extSampleDir) ? fs.readdirSync(extSampleDir).filter((f) => /\.(jpg|jpeg|png)$/i.test(f)) : [];
      if (sampleFiles.length > 0) {
        const skinB64 = fs.readFileSync(path.join(extSampleDir, sampleFiles[0])).toString('base64');
        const realDermProxy = await request('POST', '/api/ai/derm-assess', {
          imageBase64: `data:image/jpeg;base64,${skinB64}`,
          mimeType: 'image/jpeg',
          filename: sampleFiles[0],
          patientInfo: { location: 'Back', duration: '2 months' }
        }, aliceToken);
        assert(
          realDermProxy.status === 200 &&
          realDermProxy.data?.analysisSource === 'REAL_ML' &&
          Array.isArray(realDermProxy.data?.possibleConditions) &&
          realDermProxy.data.possibleConditions.length > 0 &&
          typeof realDermProxy.data?.saliencyMapUrl === 'string' &&
          realDermProxy.data.saliencyMapUrl.startsWith('data:image/png;base64,'),
          `Real photo via /api/ai/derm-assess returned REAL_ML prediction (${realDermProxy.data?.modelName}) + CBM-CAM saliency heatmap`
        );

        const realVisionTriage = await request('POST', '/api/ai/vision-triage', {
          imageBase64: `data:image/jpeg;base64,${skinB64}`,
          mimeType: 'image/jpeg',
          filename: sampleFiles[0],
          contextText: 'Dark changing mole on back for 2 months'
        }, aliceToken);
        assert(
          realVisionTriage.status === 200 &&
          realVisionTriage.data?.provider === 'bharatderm-swin-cbm' &&
          realVisionTriage.data?.analyzed === true,
          `Real photo via /api/ai/vision-triage used local fine-tuned model (${realVisionTriage.data?.model})`
        );
      }
    }

    const unauthSkin = await request('GET', '/api/skin-assessments/me');
    assert(unauthSkin.status === 401, 'Unauthenticated skin assessment history rejected with 401');

    const badSkinSave = await request('POST', '/api/skin-assessments', { status: 'Completed' }, aliceToken);
    assert(badSkinSave.status === 400, 'Skin assessment save without id rejected with 400');

    const mlAssessmentId = `e2e_skin_ml_${Date.now()}`;
    const saveSkinRes = await request('POST', '/api/skin-assessments', {
      id: mlAssessmentId,
      imageName: 'forearm_lesion.jpg',
      saliencyMapUrl: 'data:image/png;base64,iVBORw0KGgo=',
      status: 'Completed',
      isDemoData: false,
      analysisSource: 'ML_API',
      modelName: 'Swin-CBM-ByteMed',
      topConcepts: [{ concept: 'Erythema', probability: 0.88 }],
      patientInfo: { ageGroup: '26-40', bodyLocation: 'Arm', duration: '1 week', itching: true },
      possibleConditions: [{ name: 'Eczema / Dermatitis', probability: 0.81, description: 'Inflammatory eczematous pattern' }],
      recommendedNextSteps: ['Consult a dermatologist if persistent']
    }, aliceToken);
    assert(
      saveSkinRes.status === 201 && saveSkinRes.data?.isDemoData === false && saveSkinRes.data?.analysisSource === 'ML_API',
      'BharatDerm real ML skin assessment persisted to MongoDB (isDemoData=false)'
    );

    const mySkins = await request('GET', '/api/skin-assessments/me', null, aliceToken);
    const persistedMl = Array.isArray(mySkins.data) && mySkins.data.find((a) => a.id === mlAssessmentId);
    assert(
      mySkins.status === 200 &&
      Boolean(persistedMl) &&
      persistedMl.isDemoData === false &&
      persistedMl.modelName === 'Swin-CBM-ByteMed' &&
      typeof persistedMl.saliencyMapUrl === 'string' &&
      persistedMl.saliencyMapUrl.startsWith('/api/media/') &&
      persistedMl.saliencyMapUrl.endsWith('.png') &&
      persistedMl.topConcepts?.length === 1,
      'Patient skin assessment history stores lightweight /api/media/... URLs without raw Base64 DB bloat'
    );

    const mediaFetch = await new Promise((resolve, reject) => {
      const url = new URL(persistedMl.saliencyMapUrl, BASE_URL);
      const req = http.request(url, { method: 'GET' }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks).length }));
      });
      req.on('error', reject);
      req.end();
    });
    assert(
      mediaFetch.status === 200 &&
      String(mediaFetch.headers['content-type'] || '').startsWith('image/png') &&
      mediaFetch.bytes > 0,
      `Persisted media route serves stored PNG cleanly (${mediaFetch.bytes} bytes)`
    );

    // 12. Real-Time WebRTC Room Chat, JWT Handshake Guard & Rx History Persistence
    console.log('\n12. Testing Live Room Socket.IO Auth, Chat, Rx Notes & History Persistence...');
    const { io: socketIoClient } = require('../frontend/node_modules/socket.io-client');

    const unauthSockBlocked = await new Promise((resolve) => {
      const badSock = socketIoClient(BASE_URL, { transports: ['websocket'], forceNew: true });
      const t = setTimeout(() => {
        badSock.disconnect();
        resolve(false);
      }, 3000);
      badSock.once('connect', () => {
        clearTimeout(t);
        badSock.disconnect();
        resolve(false);
      });
      badSock.once('connect_error', (err) => {
        clearTimeout(t);
        badSock.disconnect();
        resolve(Boolean(err?.message));
      });
    });
    assert(unauthSockBlocked === true, 'Socket.IO JWT handshake guard rejects unauthenticated socket');

    const chatBook = await request('POST', `/api/doctors/${smithId}/book`, { patientId: aliceId }, aliceToken);
    assert(chatBook.status === 200 && chatBook.data?.roomUrl, 'Booked fresh live consultation room for real-time chat verification');

    const connectRoomSocket = (joinPayload, token) =>
      new Promise((resolve, reject) => {
        const sock = socketIoClient(BASE_URL, {
          transports: ['websocket'],
          forceNew: true,
          auth: { token }
        });
        const timer = setTimeout(() => {
          sock.disconnect();
          reject(new Error('Socket connection timeout'));
        }, 5000);
        sock.on('connect', () => {
          clearTimeout(timer);
          sock.emit('join-room', joinPayload);
          resolve(sock);
        });
        sock.on('connect_error', (err) => {
          clearTimeout(timer);
          sock.disconnect();
          reject(err);
        });
      });

    const docSock = await connectRoomSocket({ roomId: smithId }, smithToken);
    const patSock = await connectRoomSocket({ roomId: smithId }, aliceToken);

    // 12-guard: Unauthorized third user (Bob) must be blocked by join-room room authorization
    const unauthRoomBlocked = await new Promise((resolve) => {
      const sock = socketIoClient(BASE_URL, {
        transports: ['websocket'],
        forceNew: true,
        auth: { token: bobToken }
      });
      const t = setTimeout(() => {
        sock.disconnect();
        resolve(false);
      }, 3000);
      sock.once('room-error', (payload) => {
        clearTimeout(t);
        sock.disconnect();
        resolve(Boolean(payload?.message));
      });
      sock.on('connect', () => {
        sock.emit('join-room', { roomId: smithId });
      });
    });
    assert(unauthRoomBlocked === true, 'Room Auth Guard: Unbooked user rejected from joining active consultation room');

    // Also confirm direct room-chat-message injection without joining room is blocked
    const forgedRoomChatBlocked = await new Promise((resolve) => {
      const sock = socketIoClient(BASE_URL, {
        transports: ['websocket'],
        forceNew: true,
        auth: { token: bobToken }
      });
      const t = setTimeout(() => {
        sock.disconnect();
        resolve(false);
      }, 3000);
      sock.once('room-error', (payload) => {
        clearTimeout(t);
        sock.disconnect();
        resolve(Boolean(payload?.message));
      });
      sock.on('connect', () => {
        sock.emit('room-chat-message', { roomId: smithId, text: 'Unauthorized message bypass probe' });
      });
    });
    assert(forgedRoomChatBlocked === true, 'Room Signal Guard: Direct room-chat-message rejected unless joined via join-room');

    // Allow join-room callbacks to register on server
    await new Promise((r) => setTimeout(r, 150));

    // 12a. Patient sends text (and tries spoofing RX_NOTE -> must downgrade to TEXT)
    const patToDocMsg = await new Promise((resolve) => {
      const onMsg = (msg) => {
        if (msg?.id === 'cli_pat_1') {
          clearTimeout(t);
          docSock.off('room-chat-message', onMsg);
          resolve(msg);
        }
      };
      const t = setTimeout(() => {
        docSock.off('room-chat-message', onMsg);
        resolve(null);
      }, 4000);
      docSock.on('room-chat-message', onMsg);
      patSock.emit('room-chat-message', {
        roomId: smithId,
        clientId: 'cli_pat_1',
        senderId: aliceId,
        senderName: 'Alice Johnson',
        senderRole: 'DOCTOR',
        text: 'Can you confirm the tablet name please?',
        messageType: 'RX_NOTE'
      });
    });
    assert(
      Boolean(patToDocMsg) &&
      patToDocMsg.text === 'Can you confirm the tablet name please?' &&
      patToDocMsg.messageType === 'TEXT' &&
      patToDocMsg.senderRole === 'PATIENT',
      'Patient room message delivered in real time with server-enforced TEXT type'
    );

    // 12b. Doctor sends official Rx Note & typing indicator
    const rxDelivered = await new Promise((resolve) => {
      let sawTyping = false;
      let targetMsg = null;
      const doneIfReady = () => {
        if (sawTyping && targetMsg) {
          clearTimeout(t);
          patSock.off('room-chat-typing', onTyping);
          patSock.off('room-chat-message', onRxMsg);
          resolve({ msg: targetMsg, sawTyping });
        }
      };
      const onTyping = (evt) => {
        if (evt?.isTyping) {
          sawTyping = true;
          doneIfReady();
        }
      };
      const onRxMsg = (msg) => {
        if (msg?.id === 'cli_doc_rx_1') {
          targetMsg = msg;
          doneIfReady();
        }
      };
      const t = setTimeout(() => {
        patSock.off('room-chat-typing', onTyping);
        patSock.off('room-chat-message', onRxMsg);
        resolve({ msg: targetMsg, sawTyping });
      }, 4000);
      patSock.on('room-chat-typing', onTyping);
      patSock.on('room-chat-message', onRxMsg);
      docSock.emit('room-chat-typing', { roomId: smithId, senderName: 'Dr. Smith', isTyping: true });
      docSock.emit('room-chat-message', {
        roomId: smithId,
        clientId: 'cli_doc_rx_1',
        senderId: smithId,
        senderName: 'Dr. Eleanor Smith',
        senderRole: 'DOCTOR',
        text: 'Paracetamol 500mg SOS + Hydration 2L/day',
        messageType: 'RX_NOTE'
      });
    });
    assert(rxDelivered.sawTyping === true, 'Remote peer received real-time typing indicator');
    assert(
      Boolean(rxDelivered.msg) &&
      rxDelivered.msg.messageType === 'RX_NOTE' &&
      rxDelivered.msg.text.includes('Paracetamol 500mg'),
      'Doctor Rx note delivered in real time as RX_NOTE card'
    );

    // 12c. Late/Rejoining peer receives active room-chat-history
    const rejoinHistory = await new Promise((resolve) => {
      const sock = socketIoClient(BASE_URL, {
        transports: ['websocket'],
        forceNew: true,
        auth: { token: aliceToken }
      });
      const t = setTimeout(() => {
        sock.disconnect();
        resolve(null);
      }, 4000);
      sock.once('room-chat-history', (payload) => {
        clearTimeout(t);
        sock.disconnect();
        resolve(payload);
      });
      sock.on('connect', () => {
        sock.emit('join-room', { roomId: smithId });
      });
    });
    assert(
      Array.isArray(rejoinHistory?.messages) &&
      rejoinHistory.messages.length >= 2 &&
      rejoinHistory.messages.some((m) => m.messageType === 'RX_NOTE'),
      'Rejoining participant receives current session room-chat-history including Rx notes'
    );

    docSock.emit('session-ended', { roomId: smithId });
    docSock.disconnect();
    patSock.disconnect();

    const chatEndRes = await request('POST', `/api/doctors/${smithId}/end-session`, {
      durationSeconds: 120,
      clinicalNotes: 'Reviewed fever symptoms via video + chat.',
      prescribedRecommendations: 'Paracetamol 500mg SOS + Hydration 2L/day'
    }, smithToken);
    assert(chatEndRes.status === 200, 'Ended live chat consultation session cleanly');

    const patRecords = await request('GET', `/api/doctors/patient-records/${aliceId}`, null, aliceToken);
    const hasPersistedRxChat = Array.isArray(patRecords.data) && patRecords.data.some(
      (s) => Array.isArray(s.chatMessages) && s.chatMessages.some((m) => m.messageType === 'RX_NOTE')
    );
    assert(
      patRecords.status === 200 && hasPersistedRxChat,
      'Completed LiveSession record in MongoDB persisted in-call Rx chat messages'
    );

    // 13. Patient Health Safety Profile & Doctor AI Clinical Scribe Copilot
    console.log('\n13. Testing Health Safety Profile, Anonymous Allergy Context & Doctor AI Scribe...');
    const hpUpdate = await request('PUT', '/api/auth/health-profile', {
      bloodGroup: 'A+',
      allergies: ['Aspirin', 'Penicillin'],
      chronicConditions: ['Eczema'],
      currentMedications: ['Cetirizine 10mg'],
      emergencyContact: 'Mom +91-98765-43210'
    }, aliceToken);
    assert(
      hpUpdate.status === 200 &&
      hpUpdate.data?.user?.healthProfile?.bloodGroup === 'A+' &&
      hpUpdate.data.user.healthProfile.allergies?.includes('Aspirin'),
      'Patient health & allergy safety profile updated cleanly'
    );

    const hpQuery = await request('POST', '/api/queries', {
      description: 'Persistent itchy red dry patches behind both knees for 5 days with skin dryness.',
      isAnonymous: true
    }, aliceToken);
    assert(
      hpQuery.status === 201 &&
      hpQuery.data?.patientSafetyContext?.allergies?.includes('Penicillin'),
      'Patient allergy safety context attached cleanly onto new query'
    );

    const docViewQueries = await request('GET', '/api/queries', null, smithToken);
    const viewedSafetyQuery = Array.isArray(docViewQueries.data) && docViewQueries.data.find((q) => q._id === hpQuery.data?._id);
    assert(
      Boolean(viewedSafetyQuery) &&
      viewedSafetyQuery.patientId?.name === 'Anonymous Patient' &&
      viewedSafetyQuery.patientSafetyContext?.allergies?.includes('Aspirin'),
      'Doctor sees anonymous patient safety alerts without exposing patient identity'
    );

    const patDraftBlocked = await request('POST', '/api/ai/doctor-draft', {
      queryId: hpQuery.data?._id,
      description: 'Persistent itchy red dry patches behind both knees.'
    }, aliceToken);
    assert(patDraftBlocked.status === 403, 'RBAC Guard: Patient rejected from Doctor AI Scribe endpoint (403)');

    const docDraftRes = await request('POST', '/api/ai/doctor-draft', {
      queryId: hpQuery.data?._id
    }, smithToken);
    assert(
      docDraftRes.status === 200 &&
      typeof docDraftRes.data?.draftResponse === 'string' &&
      docDraftRes.data.draftResponse.length > 60 &&
      String(docDraftRes.data?.allergyAlert || '').includes('Aspirin'),
      `Doctor AI Scribe drafted allergy-aware clinical response via provider=${docDraftRes.data?.provider}`
    );

    // 14. Admin Skin-Tone Fairness Benchmark Endpoint
    console.log('\n14. Testing Skin-Tone Fairness Audit Endpoint...');
    const patFairBlocked = await request('GET', '/api/ai/fairness-benchmark', null, aliceToken);
    assert(patFairBlocked.status === 403, 'RBAC Guard: Patient rejected from Admin Fairness Benchmark endpoint (403)');

    const adminFairRes = await request('GET', '/api/ai/fairness-benchmark', null, adminToken);
    assert(
      adminFairRes.status === 200 &&
      adminFairRes.data?.available === true &&
      Number(adminFairRes.data?.report?.samplesEvaluated) > 100 &&
      adminFairRes.data?.report?.fitzpatrickFairness?.['FST 5']?.accuracy > 0 &&
      adminFairRes.data?.report?.monkSkinToneFairness?.['MST 8']?.accuracy > 0 &&
      typeof adminFairRes.data?.report?.perClassRecall === 'object',
      `Admin Fairness Audit returns 1,051-sample Fitzpatrick & Monk Skin Tone parity report (checkpoint=${adminFairRes.data?.report?.checkpoint})`
    );

    // 15. Configurable WebRTC ICE / TURN Relay Config Endpoint
    console.log('\n15. Testing WebRTC ICE/TURN Relay Config Endpoint...');
    const unauthIce = await request('GET', '/api/doctors/ice-config');
    assert(unauthIce.status === 401, 'Security Guard: Unauthenticated request rejected from WebRTC ICE config (401)');

    const authIce = await request('GET', '/api/doctors/ice-config', null, aliceToken);
    assert(
      authIce.status === 200 &&
      Array.isArray(authIce.data?.iceServers) &&
      authIce.data.iceServers.length >= 1 &&
      typeof authIce.data?.turnConfigured === 'boolean',
      `Authenticated participant retrieved WebRTC ICE config (${authIce.data?.iceServers?.length} servers, turnConfigured=${authIce.data?.turnConfigured})`
    );

    // 16. Comprehensive Authentication Lifecycle & Strict Authorization Hardening
    console.log('\n16. Testing Authentication Lifecycle, Verified-Doctor RBAC & Session Guards...');

    // 16a. Pending doctor must NOT publish clinical advice, draft scribe notes, read patient records, or self-approve
    const pendingAuth = await request('POST', '/api/auth/login', {
      email: 'doctor.pending@bytemed.com',
      password: 'password123'
    });
    assert(pendingAuth.status === 200 && pendingAuth.data?.token, 'Pending Dr. Connor logged in successfully');
    const pendingToken = pendingAuth.data?.token;
    const pendingDocId = pendingAuth.data?.user?.id;

    const selfApproveBlocked = await request('PUT', `/api/doctors/${pendingDocId}/approve`, {}, pendingToken);
    assert(selfApproveBlocked.status === 403, 'RBAC Guard: Pending doctor blocked from self-approving own license (403)');

    const patOnboardBlocked = await request('PUT', '/api/doctors/me/onboarding', {
      specialty: 'Cardiology',
      licenseNumber: 'FAKE-001'
    }, aliceToken);
    assert(patOnboardBlocked.status === 403, 'RBAC Guard: Patient rejected from doctor credential onboarding endpoint (403)');

    const docOnboardOk = await request('PUT', '/api/doctors/me/onboarding', {
      specialty: 'Dermatology',
      licenseNumber: 'MD-2026-8812'
    }, pendingToken);
    assert(
      docOnboardOk.status === 200 && docOnboardOk.data?.doctor?.credentials?.includes('MD-2026-8812'),
      'Pending doctor updated specialty and medical license cleanly via /me/onboarding'
    );

    const closeForeignQueryBlocked = await request('PUT', `/api/queries/${nonEmQueryId}/status`, {
      status: 'CLOSED'
    }, smithToken);
    assert(closeForeignQueryBlocked.status === 403, 'Ownership Guard: Verified non-owner doctor cannot close patient inquiry (403)');

    const pendingRespBlocked = await request('POST', '/api/responses', {
      queryId: nonEmQueryId,
      content: 'Unauthorized response from unverified doctor.'
    }, pendingToken);
    assert(pendingRespBlocked.status === 403, 'Verified-Doctor Guard: Pending doctor blocked from publishing clinical advice (403)');

    const pendingDraftBlocked = await request('POST', '/api/ai/doctor-draft', {
      queryId: hpQuery.data?._id
    }, pendingToken);
    assert(pendingDraftBlocked.status === 403, 'Verified-Doctor Guard: Pending doctor blocked from AI Scribe endpoint (403)');

    const pendingRecordsBlocked = await request('GET', `/api/doctors/patient-records/${aliceId}`, null, pendingToken);
    assert(pendingRecordsBlocked.status === 403, 'Verified-Doctor Guard: Pending doctor blocked from patient consultation records (403)');

    // 16b. Unauthenticated voice STT blocked + anonymous patientId correlation filter blocked
    const unauthStt = await request('POST', '/api/queries/transcribe-voice', { voiceSampleType: 'derm' });
    assert(unauthStt.status === 401, 'Auth Guard: Unauthenticated caller blocked from voice STT quota endpoint (401)');

    const anonProbeByBob = await request('GET', `/api/queries?patientId=${aliceId}`, null, bobToken);
    const leakedAnon = Array.isArray(anonProbeByBob.data) && anonProbeByBob.data.some((q) => q.isAnonymous === true);
    assert(anonProbeByBob.status === 200 && !leakedAnon, 'Privacy Guard: Filtering GET /queries?patientId excludes anonymous posts from other users');

    // 16c. Booking anti-impersonation + LiveSession status/cancel ownership guards
    const impersonateBook = await request('POST', `/api/doctors/${smithId}/book`, { patientId: aliceId }, bobToken);
    assert(impersonateBook.status === 403, 'Ownership Guard: Booking under another patientId rejected with 403');

    const ownBook = await request('POST', `/api/doctors/${smithId}/book`, {}, aliceToken);
    const ownSessId = ownBook.data?.sessionId;
    assert(ownBook.status === 200 && Boolean(ownSessId), 'Alice booked fresh consultation session cleanly');

    const unauthSessStatus = await request('GET', `/api/doctors/session/${ownSessId}/status`);
    assert(unauthSessStatus.status === 401, 'Auth Guard: Unauthenticated session status check rejected with 401');

    const thirdPartySessStatus = await request('GET', `/api/doctors/session/${ownSessId}/status`, null, bobToken);
    assert(thirdPartySessStatus.status === 403, 'Ownership Guard: Unrelated user blocked from session status (403)');

    const unauthSessCancel = await request('POST', `/api/doctors/session/${ownSessId}/cancel`);
    assert(unauthSessCancel.status === 401, 'Auth Guard: Unauthenticated session cancel rejected with 401');

    const thirdPartySessCancel = await request('POST', `/api/doctors/session/${ownSessId}/cancel`, {}, bobToken);
    assert(thirdPartySessCancel.status === 403, 'Ownership Guard: Unrelated user blocked from cancelling consultation (403)');

    const ownerSessCancel = await request('POST', `/api/doctors/session/${ownSessId}/cancel`, {}, aliceToken);
    assert(ownerSessCancel.status === 200 && ownerSessCancel.data?.cancelled === true, 'Owner patient cancelled booked consultation cleanly');

    // 16d. Password rotation, JWT tokenVersion revocation, forgot/reset password & logout-all
    const emailStatusRes = await request('GET', '/api/auth/email-status');
    assert(emailStatusRes.status === 200 && typeof emailStatusRes.data?.emailEnabled === 'boolean', 'Email status endpoint reports configuration health cleanly');

    const oauthCfgRes = await request('GET', '/api/auth/oauth-config');
    assert(oauthCfgRes.status === 200 && typeof oauthCfgRes.data?.googleEnabled === 'boolean', 'Google OAuth config endpoint responds cleanly');

    const googleMissingCred = await request('POST', '/api/auth/google', {});
    assert(googleMissingCred.status === 400, 'Google OAuth endpoint rejects missing credential cleanly (400)');

    const googleUnconfiguredOrBad = await request('POST', '/api/auth/google', { credential: 'invalid.jwt.token' });
    assert([401, 503].includes(googleUnconfiguredOrBad.status), `Google OAuth endpoint rejects invalid/unconfigured token safely (${googleUnconfiguredOrBad.status})`);

    const secEmail = `sec_test_${Date.now()}@test.invalid`;
    const secReg = await request('POST', '/api/auth/register', {
      name: 'Security Test Patient',
      email: secEmail,
      password: 'initialPass123',
      role: 'PATIENT'
    });
    assert(
      secReg.status === 201 && !secReg.data?.devResetToken && (process.env.RETURN_DEV_RESET_TOKEN === 'true' || !secReg.data?.devEmailOtp),
      'Disposable security test patient registered cleanly without leaking secret OTPs'
    );

    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bytemed');

    if (process.env.REQUIRE_EMAIL_VERIFICATION === 'true') {
      const unverifiedLogin = await request('POST', '/api/auth/login', { email: secEmail, password: 'initialPass123' });
      assert(unverifiedLogin.status === 403 && unverifiedLogin.data?.requiresEmailVerification === true, 'Auth Guard: Unverified account blocked before 6-digit email OTP confirmation (403)');
    }

    const badOtpVerify = await request('POST', '/api/auth/verify-email', { email: secEmail, otp: '000000' });
    assert(badOtpVerify.status === 400, 'Email OTP Guard: Invalid 6-digit OTP rejected cleanly (400)');

    const knownVerifyOtp = '654321';
    await User.updateOne(
      { email: secEmail },
      {
        $set: {
          emailOtpHash: crypto.createHash('sha256').update(knownVerifyOtp).digest('hex'),
          emailOtpExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
          emailOtpAttempts: 0
        }
      }
    );
    const verifyOtpOk = await request('POST', '/api/auth/verify-email', { email: secEmail, otp: knownVerifyOtp });
    assert(
      verifyOtpOk.status === 200 && verifyOtpOk.data?.emailVerified === true && Boolean(verifyOtpOk.data?.token),
      'Email verification OTP verified account cleanly and issued immediate session JWT'
    );

    const secLogin1 = await request('POST', '/api/auth/login', { email: secEmail, password: 'initialPass123' });
    const oldJwt = secLogin1.data?.token;
    assert(secLogin1.status === 200 && Boolean(oldJwt) && secLogin1.data?.user?.hasPassword === true, 'Security test patient signed in with initial password');

    const changePwRes = await request('POST', '/api/auth/change-password', {
      currentPassword: 'initialPass123',
      newPassword: 'rotatedPass456'
    }, oldJwt);
    const rotatedJwt = changePwRes.data?.token;
    assert(changePwRes.status === 200 && Boolean(rotatedJwt), 'Password changed and rotated JWT issued cleanly');

    const oldJwtMe = await request('GET', '/api/auth/me', null, oldJwt);
    const rotatedJwtMe = await request('GET', '/api/auth/me', null, rotatedJwt);
    assert(oldJwtMe.status === 401 && rotatedJwtMe.status === 200, 'Token Revocation: Prior JWT invalidated (401) while rotated JWT succeeds (200)');

    const forgotRes = await request('POST', '/api/auth/forgot-password', { email: secEmail });
    assert(
      forgotRes.status === 200 && (process.env.RETURN_DEV_RESET_TOKEN === 'true' || !forgotRes.data?.devResetToken),
      'Forgot-password processed safely without leaking reset tokens in response'
    );

    const knownResetOtp = '889977';
    await User.updateOne(
      { email: secEmail },
      {
        $set: {
          resetPasswordCodeHash: crypto.createHash('sha256').update(knownResetOtp).digest('hex'),
          resetPasswordExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
          resetPasswordAttempts: 0
        }
      }
    );
    const resetRes = await request('POST', '/api/auth/reset-password', {
      email: secEmail,
      otp: knownResetOtp,
      newPassword: 'resetFinal789'
    });
    assert(resetRes.status === 200, 'Password reset via 6-digit email OTP completed cleanly');

    const revokedAfterReset = await request('GET', '/api/auth/me', null, rotatedJwt);
    const loginAfterReset = await request('POST', '/api/auth/login', { email: secEmail, password: 'resetFinal789' });
    assert(
      revokedAfterReset.status === 401 && loginAfterReset.status === 200 && Boolean(loginAfterReset.data?.token),
      'Reset revoked previous tokens (401) and accepts newly reset password (200)'
    );

    // Hybrid Auth Check: Google-only user adding password without currentPassword
    const googleHybridEmail = `google_hybrid_${Date.now()}@test.invalid`;
    const gUser = await User.create({
      name: 'Google Hybrid Tester',
      email: googleHybridEmail,
      password: null,
      authProvider: 'GOOGLE',
      googleId: `g-${Date.now()}`,
      role: 'PATIENT',
      status: 'VERIFIED',
      accountState: 'ACTIVE',
      emailVerified: true
    });
    const googleOnlyLoginBlock = await request('POST', '/api/auth/login', {
      email: googleHybridEmail,
      password: 'anyPassword123'
    });
    assert(
      googleOnlyLoginBlock.status === 401 && googleOnlyLoginBlock.data?.code === 'GOOGLE_ONLY_ACCOUNT',
      'Google-only login with password returns GOOGLE_ONLY_ACCOUNT hint cleanly (401)'
    );
    const gJwt = jwt.sign({ id: gUser._id, role: 'PATIENT', status: 'VERIFIED', tv: 0 }, JWT_SECRET, { expiresIn: '1h' });
    const gSetPassRes = await request('POST', '/api/auth/change-password', { newPassword: 'hybridPassword123' }, gJwt);
    assert(
      gSetPassRes.status === 200 && gSetPassRes.data?.user?.authProvider === 'HYBRID' && gSetPassRes.data?.user?.hasPassword === true,
      'Google user created local password cleanly and upgraded account to HYBRID'
    );
    const gHybridEmailLogin = await request('POST', '/api/auth/login', {
      email: googleHybridEmail,
      password: 'hybridPassword123'
    });
    assert(gHybridEmailLogin.status === 200 && Boolean(gHybridEmailLogin.data?.token), 'Hybrid Google user logged in seamlessly via Email + Password');

    const logoutAllRes = await request('POST', '/api/auth/logout-all', {}, loginAfterReset.data.token);
    const meAfterLogoutAll = await request('GET', '/api/auth/me', null, loginAfterReset.data.token);
    assert(
      logoutAllRes.status === 200 && meAfterLogoutAll.status === 401,
      'Logout-all immediately revokes active JWT across devices (401)'
    );

    await mongoose.disconnect();

    console.log('\n=====================================================');
    console.log(`  Tests Completed: ${passed} PASSED, ${failed} FAILED  `);
    console.log('=====================================================');

    if (failed > 0) process.exit(1);
    else process.exit(0);

  } catch (err) {
    console.error('Fatal testing error:', err);
    process.exit(1);
  }
}

runEndToEndTests();

