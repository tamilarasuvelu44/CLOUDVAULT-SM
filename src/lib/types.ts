import type { Timestamp } from 'firebase/firestore';

export type FileCategory =
  | 'document'
  | 'image'
  | 'spreadsheet'
  | 'presentation'
  | 'audio'
  | 'video'
  | 'archive'
  | 'code'
  | 'other';

export interface EncryptionMeta {
  algorithm: string;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  theme: 'light' | 'dark';
  storageQuotaBytes: number;
  usedStorageBytes: number;
  aiConsent: boolean;
  notificationsEnabled: boolean;
  shareAlertsEnabled: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface FolderRecord {
  id: string;
  ownerId: string;
  name: string;
  parentId: string;
  color: string;
  isTrashed: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface VaultFileRecord {
  id: string;
  ownerId: string;
  name: string;
  originalName: string;
  folderId: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
  chunkCount: number;
  checksumSha256: string;
  isEncrypted: boolean;
  encryptionMeta?: EncryptionMeta | null;
  isStarred: boolean;
  isTrashed: boolean;
  versionNumber: number;
  aiSummary: string;
  aiKeywords: string[];
  aiCategory: string;
  extractedTextPreview: string;
  lastAccessedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface FileVersionRecord {
  id: string;
  ownerId: string;
  fileId: string;
  versionNumber: number;
  name: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  checksumSha256: string;
  isEncrypted: boolean;
  encryptionMeta?: EncryptionMeta | null;
  uploadedByEmail: string;
  note: string;
  createdAt?: Timestamp | null;
}

export type NotificationType =
  | 'upload'
  | 'share'
  | 'access'
  | 'delete'
  | 'storage'
  | 'security'
  | 'ai';

export interface NotificationRecord {
  id: string;
  ownerId: string;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  fileId: string;
  createdAt?: Timestamp | null;
}

export type ActivityAction =
  | 'upload'
  | 'download'
  | 'share'
  | 'revoke'
  | 'delete'
  | 'restore'
  | 'rename'
  | 'move'
  | 'version'
  | 'ai_search'
  | 'ai_summary';

export interface ActivityRecord {
  id: string;
  ownerId: string;
  action: ActivityAction;
  targetName: string;
  sizeBytes: number;
  category: string;
  createdAt?: Timestamp | null;
}

export interface SearchHistoryRecord {
  id: string;
  ownerId: string;
  query: string;
  mode: 'semantic' | 'keyword';
  resultCount: number;
  createdAt?: Timestamp | null;
}

export interface ChatMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  matchedFileIds: string[];
  createdAt?: Timestamp | null;
}

export interface FileShareRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  fileId: string;
  filename: string;
  mimeType: string;
  category: FileCategory;
  sizeBytes: number;
  chunkCount: number;
  checksumSha256: string;
  isEncrypted: boolean;
  encryptionMeta?: EncryptionMeta | null;
  allowDownload: boolean;
  isPasswordProtected: boolean;
  passwordHash: string;
  passwordSalt: string;
  sharedWithEmail: string;
  isOneTime?: boolean;
  maxViews?: number;
  viewCount?: number;
  expiresAt?: Timestamp | null;
  revoked: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ShareAccessLogRecord {
  id: string;
  action: 'view' | 'download';
  viewerLabel: string;
  createdAt?: Timestamp | null;
}

// ==================================================================
// Enterprise AI Cloud Intelligence Module Types
// ==================================================================

// Module 01: AI File Intelligence
export interface FileIntelligenceRecord {
  id: string;
  ownerId: string;
  fileId: string;
  filename: string;
  documentType: string;
  summary: string;
  keyPoints: string[];
  topics: string[];
  tags: string[];
  people: string[];
  organizations: string[];
  dates: string[];
  amounts: string[];
  locations: string[];
  language: string;
  readingTimeMinutes: number;
  suggestedFolder: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

// Module 02: AI Security Scanner
export type SecurityScanStatus = 'safe' | 'suspicious' | 'high_risk' | 'scan_failed' | 'quarantined';

export interface SecurityFinding {
  code: string;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  title: string;
  detail: string;
}

export interface SecurityScanRecord {
  id: string;
  ownerId: string;
  fileId: string;
  filename: string;
  checksumSha256: string;
  status: SecurityScanStatus;
  riskScore: number;
  engineSummary: string;
  externalEngineUsed: boolean;
  findings: SecurityFinding[];
  urlsFound: string[];
  piiTypes: string[];
  isQuarantined: boolean;
  releaseNote: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SecurityAlertRecord {
  id: string;
  ownerId: string;
  fileId: string;
  filename: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  detail: string;
  resolved: boolean;
  createdAt?: Timestamp | null;
}

// Module 04: Cross-File Intelligence
export type CrossFileMode =
  | 'qa'
  | 'compare'
  | 'summary'
  | 'conflicts'
  | 'shared'
  | 'missing'
  | 'research';

export interface CrossFileCitation {
  fileId: string;
  filename: string;
  excerpt: string;
}

export interface DocumentComparisonRecord {
  id: string;
  ownerId: string;
  mode: CrossFileMode;
  prompt: string;
  fileIds: string[];
  fileNames: string[];
  answer: string;
  highlights: string[];
  citations: CrossFileCitation[];
  createdAt?: Timestamp | null;
}

// Module 07: OCR Studio
export interface OcrResultRecord {
  id: string;
  ownerId: string;
  fileId: string;
  filename: string;
  language: string;
  confidence: 'high' | 'medium' | 'low';
  extractedText: string;
  tablesMarkdown: string;
  summary: string;
  status: 'completed' | 'failed';
  errorMessage: string;
  createdAt?: Timestamp | null;
}

// Module 09: Digital Recovery Vault
export interface BackupRecord {
  id: string;
  ownerId: string;
  sourceFileId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  checksumSha256: string;
  isEncrypted: boolean;
  encryptionMeta?: EncryptionMeta | null;
  retentionDays: number;
  status: 'verified' | 'pending' | 'warning' | 'restored';
  label: string;
  createdAt?: Timestamp | null;
}

// Module 10: AI Workflow Automation
export type AutomationTrigger = 'on_upload' | 'on_pdf_upload' | 'on_image_upload' | 'manual';

export type AutomationActionType =
  | 'security_scan'
  | 'extract_ocr'
  | 'ai_summarize'
  | 'auto_tag'
  | 'auto_organize_folder'
  | 'create_backup'
  | 'notify';

export interface AutomationRuleRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  trigger: AutomationTrigger;
  actions: AutomationActionType[];
  targetFolderId: string;
  enabled: boolean;
  runCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AutomationExecutionRecord {
  id: string;
  ownerId: string;
  ruleId: string;
  ruleName: string;
  fileId: string;
  filename: string;
  status: 'completed' | 'partial' | 'failed';
  stepsLog: string[];
  errorMessage: string;
  createdAt?: Timestamp | null;
}

// Page 09: AI Memory
export interface AiMemoryRecord {
  id: string;
  ownerId: string;
  fact: string;
  topic: string;
  sourceFileId: string;
  sourceFilename: string;
  status: 'active' | 'outdated';
  confidence: 'high' | 'medium' | 'low';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

// Page 10: AI Agent
export interface AgentTaskStep {
  label: string;
  actionType: 'discover' | 'summarize' | 'scan' | 'backup' | 'star' | 'trash' | 'move' | 'report';
  targetFileId: string;
  targetFilename: string;
  targetFolderName: string;
  sensitive: boolean;
  status: 'pending' | 'approved' | 'completed' | 'skipped' | 'failed';
  output: string;
}

export interface AgentTaskRecord {
  id: string;
  ownerId: string;
  goal: string;
  planSummary: string;
  status: 'awaiting_approval' | 'running' | 'completed' | 'cancelled' | 'failed';
  steps: AgentTaskStep[];
  resultReport: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

// Page 26: Collaboration Workspace
export interface WorkspaceRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  memberEmails: string[];
  fileIds: string[];
  roleLabel: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DocCommentRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  fileId: string;
  filename: string;
  authorEmail: string;
  content: string;
  createdAt?: Timestamp | null;
}

export type WorkspaceSection =
  | 'overview'
  | 'my-files'
  | 'recent'
  | 'starred'
  | 'shared-with-me'
  | 'shared-by-me'
  | 'trash'
  | 'ai-search'
  | 'ai-assistant'
  | 'file-intelligence'
  | 'cross-file'
  | 'ai-memory'
  | 'ai-agent'
  | 'universal-search'
  | 'knowledge-graph'
  | 'digital-twin'
  | 'version-intelligence'
  | 'ocr-studio'
  | 'security-center'
  | 'security-scanner'
  | 'privacy-vault'
  | 'compliance-center'
  | 'storage-optimizer'
  | 'recovery-vault'
  | 'predictive-intelligence'
  | 'automations'
  | 'integrations'
  | 'collaboration'
  | 'analytics'
  | 'settings';
