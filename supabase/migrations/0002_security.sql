-- Access model
--   flowforge_app     the server's login role. Used for webhooks, the execution engine and sign-up.
--   flowforge_member  no login. The server switches to it (SET LOCAL ROLE) for every query made on
--                     behalf of a signed-in user, so row-level security decides what that user sees.
--   anon, authenticated  Supabase's browser roles. They get no access at all: a leaked browser key
--                     cannot read a single row through the Data API.

do $$ begin
  if not exists (select from pg_roles where rolname = 'flowforge_member') then
    create role flowforge_member nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'flowforge_app') then
    create role flowforge_app login noinherit;
  end if;
end $$;
grant flowforge_member to flowforge_app;

revoke all on schema flowforge, flowforge_private from public;
grant usage on schema flowforge, flowforge_private to flowforge_app, flowforge_member;

-- The signed-in user, set by the server for the current transaction only.
create function flowforge_private.uid() returns uuid language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- SECURITY DEFINER so a policy on workspace_members can ask about membership
-- without triggering itself recursively.
create function flowforge_private.is_member(p_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from flowforge.workspace_members
    where workspace_id = p_workspace and user_id = flowforge_private.uid()
  )
$$;

create function flowforge_private.is_owner(p_workspace uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from flowforge.workspace_members
    where workspace_id = p_workspace and user_id = flowforge_private.uid() and role = 'OWNER'
  )
$$;

alter table flowforge.profiles            enable row level security;
alter table flowforge.workspaces          enable row level security;
alter table flowforge.workspace_members   enable row level security;
alter table flowforge.secrets             enable row level security;
alter table flowforge.workflows           enable row level security;
alter table flowforge.execution_runs      enable row level security;
alter table flowforge.execution_steps     enable row level security;
alter table flowforge_private.rate_limits enable row level security;

-- Signed-in users ------------------------------------------------------------
grant select on flowforge.profiles, flowforge.workspaces, flowforge.workspace_members, flowforge.workflows,
  flowforge.execution_runs, flowforge.execution_steps to flowforge_member;
grant update (full_name) on flowforge.profiles to flowforge_member;
grant update (name) on flowforge.workspaces to flowforge_member;
-- No SELECT on encrypted_value: a page can list secret names but never load the ciphertext.
grant select (id, workspace_id, key_name, created_at, updated_at) on flowforge.secrets to flowforge_member;
grant insert, update (encrypted_value), delete on flowforge.secrets to flowforge_member;
-- The server alone changes webhook_token and qstash_schedule_id.
grant insert, update (name, description, definition, cron_expression, is_active), delete on flowforge.workflows to flowforge_member;

create policy own_read on flowforge.profiles for select to flowforge_member
  using (id = (select flowforge_private.uid()));
create policy own_update on flowforge.profiles for update to flowforge_member
  using (id = (select flowforge_private.uid())) with check (id = (select flowforge_private.uid()));

create policy member_read on flowforge.workspaces for select to flowforge_member
  using (flowforge_private.is_member(id));
create policy owner_rename on flowforge.workspaces for update to flowforge_member
  using (not is_demo and flowforge_private.is_owner(id)) with check (not is_demo and flowforge_private.is_owner(id));

create policy member_read on flowforge.workspace_members for select to flowforge_member
  using (flowforge_private.is_member(workspace_id));

create policy member_read on flowforge.secrets for select to flowforge_member
  using (flowforge_private.is_member(workspace_id));
create policy owner_add on flowforge.secrets for insert to flowforge_member
  with check (flowforge_private.is_owner(workspace_id));
create policy owner_replace on flowforge.secrets for update to flowforge_member
  using (flowforge_private.is_owner(workspace_id)) with check (flowforge_private.is_owner(workspace_id));
create policy owner_delete on flowforge.secrets for delete to flowforge_member
  using (flowforge_private.is_owner(workspace_id));

create policy member_all on flowforge.workflows for all to flowforge_member
  using (flowforge_private.is_member(workspace_id)) with check (flowforge_private.is_member(workspace_id));

-- History is read-only for people. Only the engine writes runs and steps.
create policy member_read on flowforge.execution_runs for select to flowforge_member
  using (flowforge_private.is_member(workspace_id));
create policy member_read on flowforge.execution_steps for select to flowforge_member
  using (flowforge_private.is_member(workspace_id));

-- The server -----------------------------------------------------------------
grant select, insert, update, delete on all tables in schema flowforge to flowforge_app;
create policy server_all on flowforge.profiles          for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.workspaces        for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.workspace_members for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.secrets           for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.workflows         for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.execution_runs    for all to flowforge_app using (true) with check (true);
create policy server_all on flowforge.execution_steps   for all to flowforge_app using (true) with check (true);

revoke execute on all functions in schema flowforge_private from public;
grant execute on function flowforge_private.uid(), flowforge_private.is_member(uuid), flowforge_private.is_owner(uuid)
  to flowforge_app, flowforge_member;
grant execute on function flowforge_private.hit_rate_limit(text, integer, integer) to flowforge_app;
grant select, delete on flowforge_private.rate_limits to flowforge_app;
create policy server_all on flowforge_private.rate_limits for all to flowforge_app using (true) with check (true);
