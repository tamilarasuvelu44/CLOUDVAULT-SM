export type NavSection =
  | 'overview'
  | 'files'
  | 'recent'
  | 'starred'
  | 'shared-with-me'
  | 'shared-by-me'
  | 'trash'
  | 'ai-search'
  | 'ai-assistant'
  | 'analytics'
  | 'settings';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  role: string;
  storageQuotaBytes: number;
  theme: ThemeMode;
  notificationsEnabled: boolean;
  emailAlertsEnabled: boolean;
  aiConsentGranted: boolean;
  createdAt: string;
  updatedAt: string;
  serverEncryptionEnabled: boolean;
}

export interface FolderItem {
  id: number;
  ownerId: number;
  parentId: number | null;
  name: string;
  color: string;
  isTrashed: boolean;
  fileCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileItem {
  id: number;
  ownerId: number;
  folderId: number | null;
  folderName?: string | null;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  category: string;
  sha256Checksum: string;
  encryptionMode: 'none' | 'server-aes-256-gcm' | 'client-aes-256-gcm' | string;
  encryptionIv: string | null;
  encryptionSalt: string | null;
  isStarred: boolean;
  isTrashed: boolean;
  trashedAt: string | null;
  currentVersion: number;
  aiSummary: string | null;
  aiCategory: string | null;
  aiKeywords: string[];
  aiKeyFacts: string[];
  aiProcessedAt: string | null;
  hasExtractedText?: boolean;
  downloadCount: number;
  lastAccessedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileVersionItem {
  id: number;
  fileId: number;
  versionNumber: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256Checksum: string;
  encryptionMode: string;
  note: string;
  createdAt: string;
}

export interface ShareItem {
  id: number;
  fileId: number;
  fileName: string;
  fileMimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  fileCategory: string;
  ownerEmail?: string;
  ownerName?: string;
  sharedWithEmail: string | null;
  shareLabel: string;
  permission: 'view' | 'download' | string;
  hasPassword: boolean;
  expiresAt: string | null;
  isRevoked: boolean;
  accessCount: number;
  lastAccessedAt: string | null;
  createdAt: string;
}

export interface ShareAccessLogItem {
  id: number;
  shareId: number;
  fileId: number;
  viewerEmail: string;
  action: string;
  accessedAt: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  relatedFileId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface ActivityItem {
  id: number;
  action: string;
  targetType: string;
  targetId: number | null;
  targetName: string;
  details: string;
  createdAt: string;
}

export interface DashboardData {
  storage: {
    usedBytes: number;
    quotaBytes: number;
    freeBytes: number;
    percentUsed: number;
  };
  counts: {
    totalFiles: number;
    totalFolders: number;
    starredFiles: number;
    trashedFiles: number;
    sharedByMe: number;
    sharedWithMe: number;
    aiIndexedFiles: number;
    encryptedFiles: number;
  };
  categories: Array<{
    category: string;
    count: number;
    bytes: number;
  }>;
  monthlyActivity: Array<{
    month: string;
    uploads: number;
    bytes: number;
  }>;
  recentFiles: FileItem[];
  recentActivity: ActivityItem[];
  unreadNotifications: number;
  serverEncryptionEnabled: boolean;
}

export interface AnalyticsData {
  storage: DashboardData['storage'];
  counts: DashboardData['counts'];
  totalDownloads: number;
  categories: DashboardData['categories'];
  monthlyActivity: DashboardData['monthlyActivity'];
  largestFiles: FileItem[];
  encryptionBreakdown: Array<{ mode: string; label: string; count: number; bytes: number }>;
  recentActivity: ActivityItem[];
}

export interface SmartSearchResultItem {
  file: FileItem;
  score: number;
  relevance: 'High' | 'Medium' | 'Low';
  reason: string;
}

export interface SearchHistoryItem {
  id: number;
  query: string;
  mode: string;
  resultCount: number;
  createdAt: string;
}

export interface AiChatMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  referencedFiles: Array<{
    id: number;
    originalName: string;
    category: string;
    extension: string;
    sizeBytes: number;
  }>;
  createdAt: string;
}

export interface PublicShareInfo {
  fileName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  category: string;
  permission: 'view' | 'download';
  requiresPassword: boolean;
  expiresAt: string | null;
  encryptionMode: string;
  encryptionIv: string | null;
  encryptionSalt: string | null;
  sha256Checksum: string;
  ownerName: string;
  shareLabel: string;
  createdAt: string;
}
