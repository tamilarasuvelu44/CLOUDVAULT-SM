import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeFilename,
  sanitizeFolderName,
  detectCategory,
  formatBytes,
  isValidEmailFormat,
  isScriptableFile,
} from '../src/lib/validation.ts';
import {
  DEFAULT_QUOTA_BYTES,
  sha256Hex,
  generateShareToken,
  hashPassword,
  constantTimeEqual,
  encryptBytesAesGcm,
  decryptBytesAesGcm,
  splitIntoBase64Chunks,
  reassembleBase64Chunks,
} from '../src/lib/crypto.ts';
import { sanitizeStoragePath } from '../server/supabase.ts';
import { sanitizeObjectKey, createR2PresignedUrl } from '../server/cloudflare.ts';
import { checkRateLimit } from '../server/upstash.ts';
import {
  redactSensitiveText,
  stripPrototypeKeys,
  isAllowedSummarizeMime,
  hasJsonContentType,
} from '../server/security.ts';
import { computeLineDiff } from '../src/lib/diff.ts';
import { inspectFileSecurity } from '../src/lib/securityScanner.ts';
import {
  buildKnowledgeGraph,
  expandSelectionIds,
  getConnectedNodeIds,
} from '../src/lib/graphEngine.ts';

test('validation: sanitizeFilename blocks path separators and traversal', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), '.._.._etc_passwd'.replace(/\.\.+/g, '.'));
  assert.equal(sanitizeFilename('   '), 'untitled_file');
  assert.ok(sanitizeFilename('a'.repeat(400)).length <= 240);
});

test('validation: sanitizeFolderName strips illegal characters', () => {
  assert.equal(sanitizeFolderName('Invoices/2026:Q1*'), 'Invoices2026Q1');
});

test('validation: detectCategory classifies common formats accurately', () => {
  assert.equal(detectCategory('report.pdf', 'application/pdf'), 'document');
  assert.equal(detectCategory('photo.webp', 'image/webp'), 'image');
  assert.equal(detectCategory('budget.xlsx', ''), 'spreadsheet');
  assert.equal(detectCategory('deck.pptx', ''), 'presentation');
  assert.equal(detectCategory('archive.zip', ''), 'archive');
  assert.equal(detectCategory('app.tsx', ''), 'code');
});

test('validation: formatBytes formats edge and large values cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(-50), '0 B');
  assert.equal(formatBytes(1024), '1.0 KB');
  assert.equal(formatBytes(DEFAULT_QUOTA_BYTES), '5.0 GB');
});

test('validation: isValidEmailFormat accepts valid emails and rejects malformed ones', () => {
  assert.equal(isValidEmailFormat('user@cloudvault.io'), true);
  assert.equal(isValidEmailFormat('not-an-email'), false);
  assert.equal(isValidEmailFormat('a@b'), false);
});

test('crypto: quota constant is strictly 5 GB', () => {
  assert.equal(DEFAULT_QUOTA_BYTES, 5 * 1024 * 1024 * 1024);
});

test('crypto: sha256Hex returns deterministic 64-char hex digest', async () => {
  const hash = await sha256Hex('cloudvault');
  assert.equal(hash.length, 64);
  assert.equal(hash, await sha256Hex('cloudvault'));
  assert.notEqual(hash, await sha256Hex('cloudvault!'));
});

test('crypto: share tokens are 64-char unique hex values', () => {
  const a = generateShareToken();
  const b = generateShareToken();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, b);
});

test('crypto: PBKDF2 password hashing verifies matching passwords', async () => {
  const { hash, salt } = await hashPassword('SuperSecret#123');
  const checkSame = await hashPassword('SuperSecret#123', salt);
  const checkWrong = await hashPassword('WrongPass#999', salt);
  assert.equal(checkSame.hash, hash);
  assert.notEqual(checkWrong.hash, hash);
});

test('crypto: AES-256-GCM encrypt/decrypt round-trips and rejects wrong passphrase', async () => {
  const payload = new TextEncoder().encode('Confidential quarterly notes.');
  const { ciphertext, meta } = await encryptBytesAesGcm(payload, 'VaultKey!42');
  const decrypted = await decryptBytesAesGcm(ciphertext, 'VaultKey!42', meta);
  assert.equal(new TextDecoder().decode(decrypted), 'Confidential quarterly notes.');
  await assert.rejects(() => decryptBytesAesGcm(ciphertext, 'WrongKey!00', meta));
});

test('crypto: chunk split and reassemble preserve binary bytes', () => {
  const original = new Uint8Array(600_000);
  for (let i = 0; i < original.length; i++) original[i] = i % 251;
  const chunks = splitIntoBase64Chunks(original);
  assert.ok(chunks.length >= 2);
  const rebuilt = reassembleBase64Chunks(chunks);
  assert.deepEqual(rebuilt, original);
});

test('security: Supabase and R2 key sanitizers block path traversal', () => {
  assert.equal(sanitizeStoragePath('../../secret/file.pdf'), 'secret/file.pdf');
  assert.equal(sanitizeStoragePath('users\\abc\\..\\doc 1.pdf'), 'users/abc/doc_1.pdf');
  assert.equal(sanitizeObjectKey('../private/../report.pdf'), 'private/report.pdf');
});

test('security: R2 SigV4 presigned URL encodes valid signature params', () => {
  process.env.CLOUDFLARE_ACCOUNT_ID = 'testacct';
  process.env.CLOUDFLARE_R2_ACCESS_KEY_ID = 'testkey';
  process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = 'testsecret';
  process.env.CLOUDFLARE_R2_BUCKET = 'testbucket';
  const result = createR2PresignedUrl({
    objectKey: 'users/u1/test.pdf',
    method: 'GET',
    expiresInSeconds: 120,
  });
  const parsed = new URL(result.url);
  assert.equal(parsed.hostname, 'testacct.r2.cloudflarestorage.com');
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.ok(parsed.searchParams.get('X-Amz-Signature'));
  assert.equal(result.expiresInSeconds, 120);
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  delete process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  delete process.env.CLOUDFLARE_R2_BUCKET;
});

test('rateLimit: enforces limit and remaining count in fallback memory backend', async () => {
  const id = `unit-test-${Date.now()}`;
  const r1 = await checkRateLimit(id, 2, 60);
  const r2 = await checkRateLimit(id, 2, 60);
  const r3 = await checkRateLimit(id, 2, 60);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
});

test('security: constantTimeEqual compares strings accurately', () => {
  assert.equal(constantTimeEqual('abc123', 'abc123'), true);
  assert.equal(constantTimeEqual('abc123', 'abc124'), false);
  assert.equal(constantTimeEqual('short', 'longer'), false);
});

test('security: isScriptableFile flags SVG, HTML, and XML files', () => {
  assert.equal(isScriptableFile('logo.svg', 'image/svg+xml'), true);
  assert.equal(isScriptableFile('page.html', 'text/html'), true);
  assert.equal(isScriptableFile('feed.xml', 'application/xml'), true);
  assert.equal(isScriptableFile('photo.png', 'image/png'), false);
  assert.equal(isScriptableFile('report.pdf', 'application/pdf'), false);
});

test('security: redactSensitiveText masks API keys, bearer tokens, and JWTs', () => {
  const sample = 'Error AIzaSyFakeKeyValue1234567890123456 Bearer eyJhbGciOiJIUzI1NiJ9.abcdef12345.sig12345 password=secretpass';
  const redacted = redactSensitiveText(sample);
  assert.ok(!redacted.includes('AIzaSyFakeKeyValue'));
  assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.ok(!redacted.includes('secretpass'));
  assert.ok(redacted.includes('[REDACTED]'));
});

test('security: stripPrototypeKeys removes dangerous prototype keys recursively', () => {
  const parsed = JSON.parse('{"ok":1,"__proto__":{"polluted":true},"nested":{"constructor":"bad","safe":2}}');
  const cleaned = stripPrototypeKeys(parsed) as Record<string, unknown>;
  assert.equal(cleaned.ok, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  const nested = cleaned.nested as Record<string, unknown>;
  assert.equal(nested.safe, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(nested, 'constructor'), false);
});

test('security: isAllowedSummarizeMime and hasJsonContentType enforce strict allowlists', () => {
  assert.equal(isAllowedSummarizeMime('application/pdf'), true);
  assert.equal(isAllowedSummarizeMime('image/png'), true);
  assert.equal(isAllowedSummarizeMime('image/svg+xml'), false);
  assert.equal(isAllowedSummarizeMime('text/html'), false);
  assert.equal(hasJsonContentType('application/json; charset=utf-8'), true);
  assert.equal(hasJsonContentType('application/x-www-form-urlencoded'), false);
  assert.equal(hasJsonContentType(undefined), false);
});

test('diff: computeLineDiff detects unchanged, modified, added, and removed lines', () => {
  const result = computeLineDiff(
    'line1\nold-line\nremove-me',
    'line1\nnew-line\nadd-me-1\nadd-me-2',
  );
  assert.equal(result.unchangedCount, 1);
  assert.equal(result.modifiedCount, 1);
  assert.equal(result.removedCount, 1);
  assert.equal(result.addedCount, 2);
  assert.ok(result.lines.some((l) => l.type === 'modified' && l.oldText === 'remove-me' && l.newText === 'new-line'));
});

test('securityScanner: flags double-extension executable and PE magic bytes', () => {
  const res = inspectFileSecurity({
    filename: 'invoice.pdf.exe',
    mimeType: 'application/pdf',
    headerBytes: [0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00],
    textContent: '',
  });
  assert.equal(res.status, 'high_risk');
  assert.ok(res.riskScore >= 60);
  assert.ok(res.findings.some((f) => f.code === 'DOUBLE_EXT'));
});

test('securityScanner: flags suspicious URLs, API keys, and PDF JavaScript actions', () => {
  const res = inspectFileSecurity({
    filename: 'report.pdf',
    mimeType: 'application/pdf',
    headerBytes: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37],
    textContent: '/JavaScript (app.alert(1)) Visit http://phish-check.tk/login key=AIzaSyDummyTestKey1234567890123456789',
  });
  assert.notEqual(res.status, 'safe');
  assert.ok(res.urlsFound.length >= 1);
  assert.ok(res.piiTypes.length >= 1 || res.findings.length >= 2);
});

test('securityScanner: marks clean text file safe with honest scope note', () => {
  const res = inspectFileSecurity({
    filename: 'notes.txt',
    mimeType: 'text/plain',
    textContent: 'Meeting agenda for Q1 engineering review.',
  });
  assert.equal(res.status, 'safe');
  assert.equal(res.riskScore, 0);
  assert.ok(res.engineSummary.length > 0);
});

test('securityScanner: detects standard EICAR antivirus test signature as high_risk', () => {
  const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  const res = inspectFileSecurity({
    filename: 'eicar.txt',
    mimeType: 'text/plain',
    textContent: eicar,
  });
  assert.equal(res.status, 'high_risk');
  assert.ok(res.riskScore >= 90);
  assert.ok(res.findings.some((f) => f.code === 'EICAR_TEST_SIGNATURE'));
});

test('graphEngine: builds nodes, shared-topic edges, communities, hubs, and orphan files', () => {
  const folders = [
    { id: 'fld1', ownerId: 'u1', name: 'Finance', parentId: 'root', color: '#6366f1', isTrashed: false },
  ];
  const files = [
    {
      id: 'f1',
      ownerId: 'u1',
      name: 'Q1_Report.pdf',
      originalName: 'Q1_Report.pdf',
      folderId: 'fld1',
      mimeType: 'application/pdf',
      category: 'document' as const,
      sizeBytes: 12000,
      chunkCount: 1,
      checksumSha256: 'aaa',
      isEncrypted: true,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: 'Q1 budget overview',
      aiKeywords: ['budget'],
      aiCategory: 'finance',
      extractedTextPreview: '',
    },
    {
      id: 'f2',
      ownerId: 'u1',
      name: 'Q2_Plan.pdf',
      originalName: 'Q2_Plan.pdf',
      folderId: 'fld1',
      mimeType: 'application/pdf',
      category: 'document' as const,
      sizeBytes: 18000,
      chunkCount: 1,
      checksumSha256: 'bbb',
      isEncrypted: false,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: 'Q2 forecast',
      aiKeywords: ['budget'],
      aiCategory: 'finance',
      extractedTextPreview: '',
    },
    {
      id: 'f3',
      ownerId: 'u1',
      name: 'Isolated_Notes.txt',
      originalName: 'Isolated_Notes.txt',
      folderId: 'root',
      mimeType: 'text/plain',
      category: 'other' as const,
      sizeBytes: 400,
      chunkCount: 1,
      checksumSha256: 'ccc',
      isEncrypted: false,
      isStarred: false,
      isTrashed: false,
      versionNumber: 1,
      aiSummary: '',
      aiKeywords: [],
      aiCategory: '',
      extractedTextPreview: '',
    },
  ];
  const intel = [
    {
      id: 'i1',
      ownerId: 'u1',
      fileId: 'f1',
      filename: 'Q1_Report.pdf',
      documentType: 'Financial Report',
      summary: 'Q1 revenue summary',
      keyPoints: ['Revenue up'],
      topics: ['Budget'],
      tags: ['Q1'],
      people: ['Alice'],
      organizations: ['Acme'],
      dates: ['2026-01-15'],
      amounts: ['$100k'],
      locations: ['Seattle'],
      language: 'en',
      readingTimeMinutes: 2,
      suggestedFolder: 'Finance',
    },
    {
      id: 'i2',
      ownerId: 'u1',
      fileId: 'f2',
      filename: 'Q2_Plan.pdf',
      documentType: 'Plan',
      summary: 'Q2 planning',
      keyPoints: ['Hiring'],
      topics: ['Budget'],
      tags: ['Q2'],
      people: ['Alice'],
      organizations: [],
      dates: [],
      amounts: [],
      locations: [],
      language: 'en',
      readingTimeMinutes: 3,
      suggestedFolder: 'Finance',
    },
  ];

  const graph = buildKnowledgeGraph({ files, folders, intelligenceRecords: intel, layout: 'force' });
  assert.ok(graph.nodes.some((n) => n.id === 'file:f1' && n.kind === 'document'));
  assert.ok(graph.nodes.some((n) => n.id === 'person:alice' && n.kind === 'person'));
  assert.ok(graph.nodes.some((n) => n.id === 'org:acme' && n.kind === 'organization'));
  assert.ok(graph.nodes.some((n) => n.id === 'loc:seattle' && n.kind === 'location'));
  assert.ok(graph.edges.some((e) => e.kind === 'shared_topic'));
  assert.equal(graph.analytics.orphanFiles.length, 1);
  assert.equal(graph.analytics.orphanFiles[0].id, 'file:f3');
  assert.ok(graph.analytics.clusterCount >= 1);
  assert.ok(graph.analytics.topHubs[0].degree >= 2);

  // Verify neighbor lookup and expansion helpers
  const direct = getConnectedNodeIds('file:f1', graph.edges);
  assert.ok(direct.has('person:alice'));
  const expanded = expandSelectionIds(direct, graph.edges);
  assert.ok(expanded.has('file:f2'));

  // Verify all 5 layout modes produce finite 3D coordinates
  for (const mode of ['force', 'radial', 'hierarchical', 'cluster', 'free'] as const) {
    const g = buildKnowledgeGraph({ files, folders, intelligenceRecords: intel, layout: mode });
    for (const n of g.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z), `non-finite coords in ${mode}`);
    }
  }
});


