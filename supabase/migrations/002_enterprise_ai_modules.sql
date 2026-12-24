-- ============================================================================
-- CLOUDVAULT SM — Enterprise AI Cloud Intelligence Modules (Additive Migration)
-- Preserves all tables from 001_cloudvault_schema_and_rls.sql.
-- Run inside Supabase SQL Editor after migration 001.
-- ============================================================================

-- 1. AI File Intelligence
create table if not exists public.file_intelligence (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade unique,
  document_type text not null default 'Document',
  summary text not null default '',
  key_points text[] default '{}',
  topics text[] default '{}',
  tags text[] default '{}',
  people text[] default '{}',
  organizations text[] default '{}',
  dates text[] default '{}',
  amounts text[] default '{}',
  locations text[] default '{}',
  language text default 'English',
  reading_time_minutes integer not null default 1,
  suggested_folder text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. AI Security Scanner & Alerts
create table if not exists public.security_scans (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  filename text not null,
  checksum_sha256 text not null,
  status text not null check (status in ('safe', 'suspicious', 'high_risk', 'scan_failed', 'quarantined')),
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  engine_summary text not null default '',
  external_engine_used boolean not null default false,
  findings jsonb not null default '[]'::jsonb,
  urls_found text[] default '{}',
  pii_types text[] default '{}',
  is_quarantined boolean not null default false,
  release_note text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.security_alerts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid references public.files(id) on delete set null,
  filename text not null,
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  title text not null,
  detail text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. Smart Knowledge Graph Entities & Relationships
create table if not exists public.knowledge_entities (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  entity_type text not null check (entity_type in ('person', 'organization', 'topic', 'location', 'project')),
  label text not null,
  created_at timestamptz not null default now(),
  unique (owner_id, entity_type, label)
);

create table if not exists public.knowledge_relationships (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid not null references public.files(id) on delete cascade,
  entity_id uuid not null references public.knowledge_entities(id) on delete cascade,
  relation_type text not null default 'mentions',
  created_at timestamptz not null default now()
);

-- 4. Cross-File Document Comparisons
create table if not exists public.document_comparisons (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null check (mode in ('qa', 'compare', 'summary', 'conflicts', 'shared', 'missing', 'research')),
  prompt text not null,
  file_ids uuid[] default '{}',
  answer text not null,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 5. OCR Jobs & Results
create table if not exists public.ocr_results (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  file_id uuid references public.files(id) on delete set null,
  filename text not null,
  language text default 'Auto-detected',
  confidence text not null check (confidence in ('high', 'medium', 'low')),
  extracted_text text not null default '',
  tables_markdown text default '',
  summary text default '',
  status text not null check (status in ('completed', 'failed')),
  error_message text default '',
  created_at timestamptz not null default now()
);

-- 6. Digital Recovery Vault Backups
create table if not exists public.backup_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  source_file_id uuid,
  filename text not null,
  mime_type text not null,
  storage_path text not null,
  size_bytes bigint not null,
  checksum_sha256 text not null,
  is_encrypted boolean not null default false,
  retention_days integer not null default 90,
  status text not null check (status in ('verified', 'pending', 'warning', 'restored')),
  label text default '',
  created_at timestamptz not null default now()
);

-- 7. Workflow Automation Rules & Executions
create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  description text default '',
  trigger text not null check (trigger in ('on_upload', 'on_pdf_upload', 'on_image_upload', 'manual')),
  actions text[] not null default '{}',
  target_folder_id uuid references public.folders(id) on delete set null,
  enabled boolean not null default true,
  run_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.automation_executions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  rule_id uuid references public.automation_rules(id) on delete set null,
  rule_name text not null,
  file_id uuid references public.files(id) on delete set null,
  filename text not null,
  status text not null check (status in ('completed', 'partial', 'failed')),
  steps_log jsonb not null default '[]'::jsonb,
  error_message text default '',
  created_at timestamptz not null default now()
);

-- Optional one-time share fields on existing file_shares table
alter table public.file_shares
  add column if not exists is_one_time boolean not null default false,
  add column if not exists max_views integer not null default 0,
  add column if not exists view_count integer not null default 0;

-- Enable Row Level Security on every new table
alter table public.file_intelligence enable row level security;
alter table public.security_scans enable row level security;
alter table public.security_alerts enable row level security;
alter table public.knowledge_entities enable row level security;
alter table public.knowledge_relationships enable row level security;
alter table public.document_comparisons enable row level security;
alter table public.ocr_results enable row level security;
alter table public.backup_records enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_executions enable row level security;

create policy "intel_owner_all" on public.file_intelligence for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "scans_owner_all" on public.security_scans for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "alerts_owner_all" on public.security_alerts for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "kg_entities_owner_all" on public.knowledge_entities for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "kg_rels_owner_all" on public.knowledge_relationships for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "comparisons_owner_all" on public.document_comparisons for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "ocr_owner_all" on public.ocr_results for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "backups_owner_all" on public.backup_records for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "auto_rules_owner_all" on public.automation_rules for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "auto_execs_owner_all" on public.automation_executions for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
