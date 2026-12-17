-- Creates a workspace with its OWNER membership in one step. Returns null when the person already
-- owns five, or uses the shared demo account.
create function flowforge_private.create_workspace(p_user uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_slug text := trim(both '-' from left(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), 40));
  v_id   uuid;
begin
  -- Locks the person's row, so two quick clicks cannot slip past the limit together.
  perform 1 from flowforge.profiles where id = p_user for update;
  if not found
     or (select count(*) >= 5 or coalesce(bool_or(is_demo), false) from flowforge.workspaces where owner_id = p_user) then
    return null;
  end if;

  insert into flowforge.workspaces (name, slug, owner_id)
  values (p_name, coalesce(nullif(v_slug, ''), 'ruang') || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6), p_user)
  returning id into v_id;
  insert into flowforge.workspace_members (workspace_id, user_id, role) values (v_id, p_user, 'OWNER');
  return v_id;
end $$;

-- First sign-up: profile and default workspace are written in the same transaction as the auth user,
-- so a half-created account cannot exist.
create function flowforge_private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(new.email, '@', 1)), 60);
begin
  insert into flowforge.profiles (id, email, full_name) values (new.id, lower(new.email), v_name);
  -- The demo account joins the seeded workspace instead of getting its own.
  if coalesce(new.raw_app_meta_data ->> 'demo', '') <> 'true' then
    perform flowforge_private.create_workspace(new.id, 'Ruang ' || v_name);
  end if;
  return new;
end $$;

create trigger flowforge_user_created after insert on auth.users
  for each row execute function flowforge_private.handle_new_user();

-- Everyone who presses the demo button shares one account. Without this, any visitor
-- could change its password or email and lock the next visitor out.
create function flowforge_private.protect_demo_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(old.raw_app_meta_data ->> 'demo', '') = 'true' and (
       new.encrypted_password is distinct from old.encrypted_password
    or new.email              is distinct from old.email
    or coalesce(new.email_change, '') <> ''
    or coalesce(new.phone_change, '') <> '') then
    raise exception 'The demo account cannot be changed';
  end if;
  return new;
end $$;

create trigger flowforge_protect_demo_user before update on auth.users
  for each row execute function flowforge_private.protect_demo_user();

revoke execute on function flowforge_private.create_workspace(uuid, text), flowforge_private.handle_new_user(),
  flowforge_private.protect_demo_user() from public;
grant usage on schema flowforge_private to supabase_auth_admin;
grant execute on function flowforge_private.handle_new_user(), flowforge_private.protect_demo_user() to supabase_auth_admin;
grant execute on function flowforge_private.create_workspace(uuid, text) to flowforge_app;
