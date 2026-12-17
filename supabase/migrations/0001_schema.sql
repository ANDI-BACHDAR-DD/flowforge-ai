-- FlowForge AI: tables, constraints and indexes.
-- Everything lives in its own schema, so the app can share a Supabase project with other apps.
-- Every tenant-owned row carries workspace_id, and composite foreign keys make it impossible
-- to attach a run to a workflow, or a step to a run, from another workspace.

create schema if not exists flowforge;
create schema if not exists flowforge_private;

create type flowforge.member_role    as enum ('OWNER', 'MEMBER');
create type flowforge.run_trigger    as enum ('WEBHOOK', 'CRON', 'REPLAY', 'MANUAL_TEST');
create type flowforge.run_status     as enum ('PENDING', 'RUNNING', 'SUCCESS', 'FAILED');
create type flowforge.step_status    as enum ('SUCCESS', 'FAILED', 'SKIPPED');

create table flowforge.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text not null default '',
  created_at timestamptz not null default now()
);

create table flowforge.workspaces (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 80),
  slug          text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  owner_id      uuid not null references flowforge.profiles (id) on delete cascade,
  is_demo       boolean not null default false,
  demo_reset_at timestamptz,
  created_at    timestamptz not null default now()
);
create index workspaces_owner on flowforge.workspaces (owner_id);

create table flowforge.workspace_members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references flowforge.workspaces (id) on delete cascade,
  user_id      uuid not null references flowforge.profiles (id) on delete cascade,
  role         flowforge.member_role not null default 'MEMBER',
  created_at   timestamptz not null default now(),
  unique (workspace_id, user_id)
);
create index workspace_members_user on flowforge.workspace_members (user_id);

create table flowforge.secrets (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references flowforge.workspaces (id) on delete cascade,
  key_name        text not null check (key_name ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  -- AES-256-GCM as iv:authTag:ciphertext, each part base64. The check catches a plain value written by mistake.
  encrypted_value text not null check (encrypted_value ~ '^[A-Za-z0-9+/]{16}:[A-Za-z0-9+/]{22}==:[A-Za-z0-9+/]+={0,2}$'),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (workspace_id, key_name)
);

create table flowforge.workflows (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references flowforge.workspaces (id) on delete cascade,
  name               text not null check (char_length(name) between 2 and 120),
  description        text not null default '' check (char_length(description) <= 500),
  webhook_token      text not null unique check (webhook_token ~ '^wh_[A-Za-z0-9_-]{32}$'),
  cron_expression    text,
  qstash_schedule_id text,
  is_active          boolean not null default false,
  definition         jsonb not null default '{"nodes": [], "edges": []}'::jsonb
                     check (jsonb_typeof(definition -> 'nodes') = 'array' and jsonb_typeof(definition -> 'edges') = 'array'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, workspace_id)
);
create index workflows_newest on flowforge.workflows (workspace_id, created_at desc);

create table flowforge.execution_runs (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null,
  workflow_id     uuid not null,
  trigger_type    flowforge.run_trigger not null,
  trigger_payload jsonb not null default '{}'::jsonb,
  -- The graph as it was when the run started. Editing a workflow later must not change its history.
  definition      jsonb not null,
  status          flowforge.run_status not null default 'PENDING',
  replay_of       uuid references flowforge.execution_runs (id) on delete set null,
  error_summary   text,
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  completed_at    timestamptz,
  foreign key (workflow_id, workspace_id) references flowforge.workflows (id, workspace_id) on delete cascade,
  unique (id, workspace_id),
  check (completed_at is null or started_at is not null)
);
create index execution_runs_history on flowforge.execution_runs (workflow_id, created_at desc);
create index execution_runs_replay_of on flowforge.execution_runs (replay_of) where replay_of is not null;
create index execution_runs_unfinished on flowforge.execution_runs (created_at) where status in ('PENDING', 'RUNNING');

create table flowforge.execution_steps (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null,
  run_id        uuid not null,
  node_id       text not null,
  node_type     text not null,
  node_label    text not null,
  status        flowforge.step_status not null,
  input_data    jsonb,
  output_data   jsonb,
  error_message text,
  duration_ms   integer not null default 0 check (duration_ms >= 0),
  executed_at   timestamptz not null default now(),
  foreign key (run_id, workspace_id) references flowforge.execution_runs (id, workspace_id) on delete cascade,
  -- A message delivered twice by the queue can never log the same node twice.
  unique (run_id, node_id)
);

create function flowforge_private.touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger touch before update on flowforge.secrets   for each row execute function flowforge_private.touch();
create trigger touch before update on flowforge.workflows for each row execute function flowforge_private.touch();

create table flowforge_private.rate_limits (
  key          text not null,
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (key, window_start)
);

-- Counts one hit and says whether the caller is still within the limit.
create function flowforge_private.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language sql security definer set search_path = '' as $$
  insert into flowforge_private.rate_limits as r (key, window_start)
  values (p_key, to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds))
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits <= p_limit;
$$;
