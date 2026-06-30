create extension if not exists "pgcrypto";

create table if not exists public.tester_feedback (
  id uuid primary key default gen_random_uuid(),
  tester_name text not null,
  call_id text,
  raw_feedback text not null,
  summary text not null,
  source text not null default 'vapi',
  capture_mode text not null default 'voice-feedback',
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists tester_feedback_tester_name_idx
  on public.tester_feedback (tester_name);

create index if not exists tester_feedback_created_at_idx
  on public.tester_feedback (created_at desc);

alter table public.tester_feedback enable row level security;

revoke all on public.tester_feedback from anon, authenticated;

create table if not exists public.knowledge_entries (
  id text primary key,
  title text not null,
  content text not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists knowledge_entries_created_at_idx
  on public.knowledge_entries (created_at desc);

alter table public.knowledge_entries enable row level security;

revoke all on public.knowledge_entries from anon, authenticated;
