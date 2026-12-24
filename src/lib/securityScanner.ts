import type { SecurityFinding, SecurityScanStatus } from './types';

export interface LocalInspectionResult {
  status: SecurityScanStatus;
  riskScore: number;
  findings: SecurityFinding[];
  urlsFound: string[];
  piiTypes: string[];
  engineSummary: string;
}

const EXECUTABLE_EXTENSIONS = new Set([
  'exe', 'dll', 'bat', 'cmd', 'msi', 'vbs', 'vbe', 'js', 'jse', 'ps1', 'scr', 'pif', 'com', 'jar', 'hta', 'sh',
]);

const SUSPICIOUS_URL_TLDS = /\.(zip|mov|tk|ml|ga|cf|gq|top|click|xyz|ru|su)\b/i;

function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function sniffMagicBytes(headerBytes: number[]): string {
  if (headerBytes.length < 4) return 'unknown';
  const hex = headerBytes.slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('25504446')) return 'pdf'; // %PDF
  if (hex.startsWith('89504e47')) return 'png';
  if (hex.startsWith('ffd8ff')) return 'jpeg';
  if (hex.startsWith('47494638')) return 'gif';
  if (hex.startsWith('504b0304')) return 'zip_office'; // ZIP / DOCX / XLSX / PPTX
  if (hex.startsWith('4d5a')) return 'pe_executable'; // Windows MZ/EXE/DLL
  if (hex.startsWith('7f454c46')) return 'elf_executable'; // Linux ELF
  if (hex.startsWith('cafebabe')) return 'macho_or_class';
  if (hex.startsWith('52617221')) return 'rar';
  return 'other';
}

function getExt(filename: string): string {
  const parts = filename.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function hasDoubleDangerousExtension(filename: string): boolean {
  const parts = filename.toLowerCase().split('.');
  if (parts.length < 3) return false;
  const last = parts[parts.length - 1];
  const prev = parts[parts.length - 2];
  return EXECUTABLE_EXTENSIONS.has(last) && ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'png', 'txt'].includes(prev);
}

/**
 * Inspects file metadata, magic bytes, and extracted text for real security indicators.
 * Honest disclosure: basic static/structural inspection is NOT a full antivirus sandbox.
 */
export function inspectFileSecurity(params: {
  filename: string;
  mimeType: string;
  headerBytes?: number[];
  textContent?: string;
}): LocalInspectionResult {
  const findings: SecurityFinding[] = [];
  const piiTypes = new Set<string>();
  const urlsFound = new Set<string>();
  let riskScore = 0;

  const ext = getExt(params.filename);
  const magic = params.headerBytes && params.headerBytes.length > 0
    ? sniffMagicBytes(params.headerBytes)
    : 'unknown';
  const text = (params.textContent || '').slice(0, 60000);

  // 0. Standard EICAR antivirus test signature
  if (text.includes('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')) {
    riskScore += 90;
    findings.push({
      code: 'EICAR_TEST_SIGNATURE',
      severity: 'critical',
      title: 'EICAR antivirus test signature detected',
      detail: 'File matches the industry-standard EICAR malware test signature. Quarantine or remove if unintentional.',
    });
  }

  // 1. Double-extension spoofing (e.g., invoice.pdf.exe)
  if (hasDoubleDangerousExtension(params.filename)) {
    riskScore += 60;
    findings.push({
      code: 'DOUBLE_EXT',
      severity: 'critical',
      title: 'Double-extension executable detected',
      detail: `"${params.filename}" disguises an executable extension behind a document or image extension.`,
    });
  } else if (EXECUTABLE_EXTENSIONS.has(ext) && ext !== 'js' && ext !== 'sh') {
    riskScore += 45;
    findings.push({
      code: 'EXEC_EXT',
      severity: 'high',
      title: 'Executable file format',
      detail: `Extension ".${ext}" can execute code on local devices and should be reviewed carefully.`,
    });
  }

  // 2. Magic byte signature mismatch
  if (magic === 'pe_executable' && ext !== 'exe' && ext !== 'dll') {
    riskScore += 75;
    findings.push({
      code: 'MAGIC_SPOOF_PE',
      severity: 'critical',
      title: 'Windows executable disguised as another format',
      detail: `Binary header starts with MZ (PE executable) despite ".${ext || 'unknown'}" extension.`,
    });
  } else if (magic === 'elf_executable' && ext !== 'elf') {
    riskScore += 70;
    findings.push({
      code: 'MAGIC_SPOOF_ELF',
      severity: 'critical',
      title: 'Linux executable disguised as another format',
      detail: `Binary header starts with ELF signature despite ".${ext || 'unknown'}" extension.`,
    });
  } else if (ext === 'pdf' && magic !== 'unknown' && magic !== 'pdf') {
    riskScore += 30;
    findings.push({
      code: 'MIME_MISMATCH_PDF',
      severity: 'medium',
      title: 'PDF signature mismatch',
      detail: 'File has a .pdf extension but does not begin with a valid %PDF header.',
    });
  } else if (['png', 'jpg', 'jpeg', 'gif'].includes(ext) && magic !== 'unknown' && !['png', 'jpeg', 'gif'].includes(magic)) {
    riskScore += 25;
    findings.push({
      code: 'MIME_MISMATCH_IMG',
      severity: 'medium',
      title: 'Image signature mismatch',
      detail: `File claims to be ".${ext}" but its binary header does not match standard image formats.`,
    });
  }

  // 3. Scriptable / active browser content (XSS risk)
  if (['svg', 'html', 'htm', 'xhtml'].includes(ext) || ['image/svg+xml', 'text/html'].includes(params.mimeType)) {
    if (/<script\b|on(?:load|error|click)\s*=|javascript:/i.test(text)) {
      riskScore += 50;
      findings.push({
        code: 'ACTIVE_SCRIPT_CONTENT',
        severity: 'high',
        title: 'Embedded script or event handler detected',
        detail: 'Contains inline JavaScript or event handlers. Previewed safely as plain text in CLOUDVAULT SM.',
      });
    } else {
      riskScore += 10;
      findings.push({
        code: 'SCRIPTABLE_FORMAT',
        severity: 'low',
        title: 'Script-capable document format',
        detail: `Format ".${ext}" is automatically sandboxed during preview and download.`,
      });
    }
  }

  // 4. PDF active actions
  if ((ext === 'pdf' || params.mimeType === 'application/pdf') && /\/(JavaScript|JS|Launch|OpenAction|EmbeddedFile)\b/.test(text)) {
    riskScore += 35;
    findings.push({
      code: 'PDF_ACTIVE_ACTION',
      severity: 'high',
      title: 'Active PDF scripting or launch action detected',
      detail: 'PDF structure references JavaScript, OpenAction, Launch, or embedded files.',
    });
  }

  // 5. Embedded URL inspection
  const urlMatches = text.match(/https?:\/\/[^\s"'<>()[\]]{4,200}/gi) || [];
  let suspiciousUrlCount = 0;
  for (const rawUrl of urlMatches.slice(0, 30)) {
    const cleaned = rawUrl.replace(/[.,;]+$/, '');
    urlsFound.add(cleaned);
    const isIpHost = /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}/i.test(cleaned);
    const isPunycode = /xn--/i.test(cleaned);
    const hasPhishWord = /(login|verify|account|update|password|signin|wallet|secure)-?(confirm|reset|auth)/i.test(cleaned);
    if (isIpHost || isPunycode || SUSPICIOUS_URL_TLDS.test(cleaned) || hasPhishWord) {
      suspiciousUrlCount++;
    }
  }
  if (suspiciousUrlCount > 0) {
    riskScore += Math.min(35, suspiciousUrlCount * 15);
    findings.push({
      code: 'SUSPICIOUS_URLS',
      severity: suspiciousUrlCount >= 2 ? 'high' : 'medium',
      title: `${suspiciousUrlCount} suspicious embedded URL(s) flagged`,
      detail: 'One or more links use raw IP addresses, punycode, phishing patterns, or high-risk TLDs.',
    });
  }

  // 6. Sensitive Data / Secrets / PII detection
  if (/AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[0-9A-Za-z]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text)) {
    piiTypes.add('API Key / Private Key');
    riskScore += 35;
    findings.push({
      code: 'EXPOSED_SECRET',
      severity: 'high',
      title: 'Possible secret key or private key inside file',
      detail: 'Detected patterns matching API keys, cloud access keys, or private cryptographic keys. Consider encrypting this file.',
    });
  }
  if (/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/.test(text)) {
    piiTypes.add('JWT Token');
    riskScore += 15;
  }
  const emailHits = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
  if (emailHits && emailHits.length > 0) {
    piiTypes.add('Email Address');
  }
  const cardCandidates = text.match(/\b(?:\d[ -]*?){13,16}\b/g) || [];
  if (cardCandidates.some((c) => {
    const digits = c.replace(/\D/g, '');
    return digits.length >= 13 && digits.length <= 16 && luhnValid(digits);
  })) {
    piiTypes.add('Payment Card Number');
    riskScore += 20;
    findings.push({
      code: 'PII_CARD',
      severity: 'medium',
      title: 'Possible payment card number detected',
      detail: 'A Luhn-valid card number pattern appears in the file text. Enable AES-256-GCM encryption before sharing.',
    });
  }
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) {
    piiTypes.add('SSN-like Identifier');
    riskScore += 15;
  }
  if (piiTypes.size > 0 && !findings.some((f) => f.code === 'EXPOSED_SECRET' || f.code === 'PII_CARD')) {
    findings.push({
      code: 'PII_DETECTED',
      severity: 'low',
      title: 'Sensitive personal information indicators found',
      detail: `Detected potential ${Array.from(piiTypes).join(', ')}. Avoid public sharing without encryption.`,
    });
  }

  // Clamp risk score 0–100
  const finalScore = Math.max(0, Math.min(100, riskScore));
  const status: SecurityScanStatus =
    finalScore >= 60 ? 'high_risk' : finalScore >= 20 ? 'suspicious' : 'safe';

  if (findings.length === 0) {
    findings.push({
      code: 'BASELINE_PASS',
      severity: 'info',
      title: 'No static risk indicators detected',
      detail: 'File passed magic-byte, extension, URL, script, and secret/PII structural checks.',
    });
  }

  const engineSummary =
    'CLOUDVAULT Static Inspection (magic bytes, extensions, active scripts, URLs, secrets/PII, EICAR signature).';

  return {
    status,
    riskScore: finalScore,
    findings,
    urlsFound: Array.from(urlsFound).slice(0, 30),
    piiTypes: Array.from(piiTypes).slice(0, 20),
    engineSummary,
  };
}
