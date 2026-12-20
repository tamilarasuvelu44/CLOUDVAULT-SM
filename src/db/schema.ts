import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. User profiles & preferences (synced atomically with Firebase Auth UID)
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  photoUrl: text('photo_url').notNull().default(''),
  role: text('role').notNull().default('member'),
  storageQuotaBytes: bigint('storage_quota_bytes', { mode: 'number' })
    .notNull()
    .default(524288000), // 500 MB default quota per account
  theme: text('theme').notNull().default('system'), // 'light' | 'dark' | 'system'
  notificationsEnabled: boolean('notifications_enabled').notNull().default(true),
  emailAlertsEnabled: boolean('email_alerts_enabled').notNull().default(true),
  aiConsentGranted: boolean('ai_consent_granted').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. Hierarchical folders
export const folders = pgTable(
  'folders',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    parentId: integer('parent_id'),
    name: text('name').notNull(),
    color: text('color').notNull().default('#2B50EC'),
    isTrashed: boolean('is_trashed').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('folders_owner_idx').on(table.ownerId),
    index('folders_parent_idx').on(table.parentId),
  ],
);

// 3. Persistent encrypted/integrity-verified binary blob store in PostgreSQL
export const fileBlobs = pgTable('file_blobs', {
  storageKey: text('storage_key').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  dataBase64: text('data_base64').notNull(),
  byteLength: integer('byte_length').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Primary file metadata & AI intelligence records
export const files = pgTable(
  'files',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    folderId: integer('folder_id').references(() => folders.id, {
      onDelete: 'set null',
    }),
    originalName: text('original_name').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    extension: text('extension').notNull().default(''),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    category: text('category').notNull().default('Document'),
    sha256Checksum: text('sha256_checksum').notNull(),
    // Encryption metadata: 'none' | 'server-aes-256-gcm' | 'client-aes-256-gcm'
    encryptionMode: text('encryption_mode').notNull().default('none'),
    encryptionIv: text('encryption_iv'),
    encryptionAuthTag: text('encryption_auth_tag'),
    encryptionSalt: text('encryption_salt'),
    encryptionKeyWrap: text('encryption_key_wrap'),
    isStarred: boolean('is_starred').notNull().default(false),
    isTrashed: boolean('is_trashed').notNull().default(false),
    trashedAt: timestamp('trashed_at'),
    currentVersion: integer('current_version').notNull().default(1),
    extractedText: text('extracted_text'),
    aiSummary: text('ai_summary'),
    aiCategory: text('ai_category'),
    aiKeywords: text('ai_keywords'), // JSON array string
    aiKeyFacts: text('ai_key_facts'), // JSON array string
    aiProcessedAt: timestamp('ai_processed_at'),
    downloadCount: integer('download_count').notNull().default(0),
    lastAccessedAt: timestamp('last_accessed_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('files_owner_idx').on(table.ownerId),
    index('files_folder_idx').on(table.folderId),
    index('files_owner_trashed_idx').on(table.ownerId, table.isTrashed),
    index('files_category_idx').on(table.ownerId, table.category),
  ],
);

// 5. File version control history
export const fileVersions = pgTable(
  'file_versions',
  {
    id: serial('id').primaryKey(),
    fileId: integer('file_id')
      .references(() => files.id, { onDelete: 'cascade' })
      .notNull(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    versionNumber: integer('version_number').notNull(),
    storageKey: text('storage_key').notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    sha256Checksum: text('sha256_checksum').notNull(),
    encryptionMode: text('encryption_mode').notNull().default('none'),
    encryptionIv: text('encryption_iv'),
    encryptionAuthTag: text('encryption_auth_tag'),
    encryptionSalt: text('encryption_salt'),
    encryptionKeyWrap: text('encryption_key_wrap'),
    note: text('note').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('file_versions_file_idx').on(table.fileId),
    uniqueIndex('file_versions_file_num_idx').on(table.fileId, table.versionNumber),
  ],
);

// 6. Secure file sharing (token stored ONLY as SHA-256 hash)
export const fileShares = pgTable(
  'file_shares',
  {
    id: serial('id').primaryKey(),
    fileId: integer('file_id')
      .references(() => files.id, { onDelete: 'cascade' })
      .notNull(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    sharedWithUserId: integer('shared_with_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sharedWithEmail: text('shared_with_email'),
    shareLabel: text('share_label').notNull().default(''),
    tokenHash: text('token_hash').notNull().unique(),
    permission: text('permission').notNull().default('view'), // 'view' | 'download'
    passwordHash: text('password_hash'),
    passwordSalt: text('password_salt'),
    expiresAt: timestamp('expires_at'),
    isRevoked: boolean('is_revoked').notNull().default(false),
    accessCount: integer('access_count').notNull().default(0),
    lastAccessedAt: timestamp('last_accessed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('file_shares_file_idx').on(table.fileId),
    index('file_shares_owner_idx').on(table.ownerId),
    index('file_shares_recipient_email_idx').on(table.sharedWithEmail),
  ],
);

// 7. Share access audit logs
export const shareAccessLogs = pgTable(
  'share_access_logs',
  {
    id: serial('id').primaryKey(),
    shareId: integer('share_id')
      .references(() => fileShares.id, { onDelete: 'cascade' })
      .notNull(),
    fileId: integer('file_id')
      .references(() => files.id, { onDelete: 'cascade' })
      .notNull(),
    viewerEmail: text('viewer_email').notNull().default('Link recipient'),
    action: text('action').notNull(), // 'view' | 'download' | 'denied_password'
    accessedAt: timestamp('accessed_at').defaultNow().notNull(),
  },
  (table) => [index('share_access_logs_share_idx').on(table.shareId)],
);

// 8. In-app notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'upload' | 'share' | 'security' | 'storage' | 'delete' | 'ai' | 'version'
    title: text('title').notNull(),
    message: text('message').notNull(),
    relatedFileId: integer('related_file_id').references(() => files.id, {
      onDelete: 'set null',
    }),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.isRead)],
);

// 9. User activity timeline
export const userActivity = pgTable(
  'user_activity',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(), // 'file' | 'folder' | 'share' | 'account' | 'ai'
    targetId: integer('target_id'),
    targetName: text('target_name').notNull(),
    details: text('details').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('user_activity_user_idx').on(table.userId, table.createdAt)],
);

// 10. AI Assistant conversation history (isolated per user)
export const aiMessages = pgTable(
  'ai_messages',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'user' | 'assistant'
    content: text('content').notNull(),
    referencedFileIds: text('referenced_file_ids').notNull().default('[]'), // JSON number[]
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('ai_messages_user_idx').on(table.userId, table.createdAt)],
);

// 11. Search history for AI & global search
export const searchHistory = pgTable(
  'search_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    query: text('query').notNull(),
    mode: text('mode').notNull().default('smart'), // 'smart' | 'keyword'
    resultCount: integer('result_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('search_history_user_idx').on(table.userId, table.createdAt)],
);

export const usersRelations = relations(users, ({ many }) => ({
  folders: many(folders),
  files: many(files),
  notifications: many(notifications),
  activities: many(userActivity),
  aiMessages: many(aiMessages),
}));

export const filesRelations = relations(files, ({ one, many }) => ({
  owner: one(users, { fields: [files.ownerId], references: [users.id] }),
  folder: one(folders, { fields: [files.folderId], references: [folders.id] }),
  versions: many(fileVersions),
  shares: many(fileShares),
}));

export const fileVersionsRelations = relations(fileVersions, ({ one }) => ({
  file: one(files, { fields: [fileVersions.fileId], references: [files.id] }),
}));

export const fileSharesRelations = relations(fileShares, ({ one, many }) => ({
  file: one(files, { fields: [fileShares.fileId], references: [files.id] }),
  owner: one(users, { fields: [fileShares.ownerId], references: [users.id] }),
  logs: many(shareAccessLogs),
}));
