-- Enable pgvector extension
create extension if not exists vector;

-- Organizations (one per signup)
create table organizations (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  created_at timestamptz not null default now()
);

-- Projects (one per org for MVP)
create table projects (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  name          text not null,
  embed_key     text unique not null,
  widget_config jsonb not null default '{"greeting": "Hi! How can I help?", "position": "bottom-right", "title": "Support"}',
  created_at    timestamptz not null default now()
);

create unique index idx_projects_embed_key on projects(embed_key);

-- Uploaded docs
create table documents (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references projects(id) on delete cascade,
  name          text not null,
  type          text not null check (type in ('pdf', 'url')),
  source_url    text,
  storage_path  text,
  status        text not null default 'pending' check (status in ('pending', 'processing', 'ready', 'failed')),
  error_message text,
  chunk_count   int,
  created_at    timestamptz not null default now()
);

-- Chunked + embedded doc content
create table document_chunks (
  id          uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  project_id  uuid not null references projects(id) on delete cascade,
  content     text not null,
  embedding   vector(1536) not null,
  chunk_index int not null,
  created_at  timestamptz not null default now()
);

-- IVFFlat index for fast vector search scoped by project
create index idx_document_chunks_embedding on document_chunks
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- Conversations (anonymous, per widget session)
create table conversations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references projects(id) on delete cascade,
  session_id  text not null,
  page_url    text,
  resolved    boolean,
  created_at  timestamptz not null default now()
);

create index idx_conversations_project_date on conversations(project_id, created_at desc);

-- Individual messages
create table messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null,
  screenshot_url  text,
  point_data      jsonb,
  created_at      timestamptz not null default now()
);
