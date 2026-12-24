-- ============================================================================
-- CLOUDVAULT SM — Supabase PostgreSQL Schema, RLS Policies & Private Storage
-- Run this migration inside Supabase SQL Editor (or via Supabase CLI).
-- Default storage quota per account: 5 GB (5368709120 bytes).
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "vector"; -- pgvector for optional AI embeddings

-- ----------------------------------------------------------------------------
-- 1. Profiles & Preferences
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null default 'Vault Member',
  avatar_url text default '',
  theme text not null default 'dark' check (theme in ('light', 'dark')),
  storage_quota_bytes bigint not null default 5368709120 check (storage_quota_bytes > 0),
  used_storage_bytes bigint not null default 0 check (used_storage_bytes >= 0),
  ai_consent boolean not null default false,
  notifications_enabled boolean not null default true,
  share_alerts_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Folders
-- ----------------------------------------------------------------------------
create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.folders(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  color text not null default '#2563EB',
  is_trashed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_folders_owner on public.folders(owner_id, parent_id);

-- ----------------------------------------------------------------------------
-- 3. Files Metadata (object bytes stored in private Supabase Storage or R2)
-- ----------------------------------------------------------------------------
create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  folder_id uuid references public.folders(id) on delete set null,
  original_name text not null check (char_length(original_name) between 1 and 240),
  display_name text not null check (char_length(display_name) between 1 and 240),
  storage_provider text not null default 'supabase' check (storage_provider in ('supabase', 'r2')),
  storage_path text not null,
  mime_type text not null,
  category text not null default 'other',
  size_bytes bigint not null check (size_bytes >= 0),
  checksum_sha256 text not null check (char_length(checksum_sha256) = 64),
  is_encrypted boolean not null default false,
  encryption_meta jsonb,
  is_starred boolean not null default false,
  is_trashed boolean not null default false,
  version_number integer not null default 1 check (version_number >= 1),
  ai_summary text default '',
  ai_category text default '',
  ai_keywords text[] default '{}',
  extracted_text_preview text default '',
  last_accessed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_files_owner_folder on public.files(owner_id, folder_id);
create index if not exists idx_files_owner_updated on public.files(owner_id, updated_at desc);

-- ----------------------------------------------------------------------------
-- 4. File Version History
-- ----------------------------------------------------------------------------
create table if not exists public.file_versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  version_number integer not null,
  storage_path text not null,
  size_bytes bigint not null,
  checksum_sha256 text not null,
  is_encrypted boolean not null default false,
  encryption_meta jsonb,
  note text default '',
  created_at timestamptz not null default now(),
  unique (file_id, version_number)
);

-- ----------------------------------------------------------------------------
-- 5. AI Embeddings (pgvector semantic search)
-- ----------------------------------------------------------------------------
create table if not exists public.ai_embeddings (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.files(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  content_chunk text not null,
  embedding vector(768),
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_embeddings_owner on public.ai_embeddings(owner_id);

-- ----------------------------------------------------------------------------
-- 6. Secure File Shares (SHA-256 token hash + optional salted password hash)
-- ----------------------------------------------------------------------------
create table if not exists public.file_shares (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (char_length(token_hash) = 64),
  file_id uuid not null references public.files(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  shared_with_email text default '',
  allow_download boolean not null default true,
  is_password_protected boolean not null default false,
  password_hash text default '',
  password_salt text default '',
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shares_owner on public.file_shares(owner_id);
create index if not exists idx_shares_recipient on public.file_shares(shared_with_email);

create table if not exists public.share_access_logs (
  id uuid primary key default gen_random_uuid(),
  share_id uuid not null references public.file_shares(id) on delete cascade,
  action text not null check (action in ('view', 'download')),
  viewer_label text not null default 'Link Recipient',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 7. Notifications, Activity, Search History & AI Chat
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  type text not null,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  file_id uuid references public.files(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.user_activity (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  action text not null,
  target_name text not null,
  size_bytes bigint not null default 0,
  category text not null default 'other',
  created_at timestamptz not null default now()
);

create table if not exists public.search_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  query text not null,
  mode text not null check (mode in ('semantic', 'keyword')),
  result_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  matched_file_ids uuid[] default '{}',
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS)
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.folders enable row level security;
alter table public.files enable row level security;
alter table public.file_versions enable row level security;
alter table public.ai_embeddings enable row level security;
alter table public.file_shares enable row level security;
alter table public.share_access_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.user_activity enable row level security;
alter table public.search_history enable row level security;
alter table public.chat_messages enable row level security;

-- Owner-only policies
create policy "profiles_owner_all" on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

create policy "folders_owner_all" on public.folders
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "files_owner_all" on public.files
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "versions_owner_all" on public.file_versions
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "embeddings_owner_all" on public.ai_embeddings
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "shares_owner_all" on public.file_shares
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "shares_recipient_select" on public.file_shares
  for select using (
    revoked = false
    and lower(shared_with_email) = lower(auth.jwt() ->> 'email')
  );

create policy "share_logs_owner_select" on public.share_access_logs
  for select using (
    exists (
      select 1 from public.file_shares s
      where s.id = share_id and s.owner_id = auth.uid()
    )
  );

create policy "notifications_owner_all" on public.notifications
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "activity_owner_all" on public.user_activity
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "search_history_owner_all" on public.search_history
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create policy "chat_messages_owner_all" on public.chat_messages
  for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

-- ----------------------------------------------------------------------------
-- 9. Private Supabase Storage Bucket (owner-scoped paths: <uid>/<file_id>)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('cloudvault-files', 'cloudvault-files', false)
on conflict (id) do nothing;

create policy "vault_objects_owner_select" on storage.objects
  for select using (
    bucket_id = 'cloudvault-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "vault_objects_owner_insert" on storage.objects
  for insert with check (
    bucket_id = 'cloudvault-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "vault_objects_owner_delete" on storage.objects
  for delete using (
    bucket_id = 'cloudvault-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
