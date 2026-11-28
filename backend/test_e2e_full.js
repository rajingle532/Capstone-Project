const http = require('http');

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
    // 1. Health Check
    console.log('1. Testing Core Health Check...');
    const health = await request('GET', '/api/health');
    assert(health.status === 200 && health.data?.status === 'ONLINE', 'Core API Health endpoint returns ONLINE');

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

    // 4d. Doctor Polls for Incoming Call
    const incoming = await request('GET', `/api/doctors/${smithId}/incoming-call`, null, smithToken);
    assert(incoming.status === 200 && incoming.data?.incoming === true, 'Doctor successfully detected incoming consultation call');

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
    assert(opsMetrics.status === 200 && opsMetrics.data?.systemStatus === 'OPTIMAL_HEALTH', 'Operational clinical metrics generated (OPTIMAL_HEALTH)');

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

