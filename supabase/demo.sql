-- Creates the shared demo account and its workspace. Run once, after the migrations.
--   psql "$ADMIN_DATABASE_URL" -v demo_password_hash="'<bcrypt hash of DEMO_PASSWORD>'" -f supabase/demo.sql
-- The app fills the workspace with workflows, secrets and runs the first time someone opens the demo.
with new_user as (
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                          created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', 'demo@flowforge.ai',
          :demo_password_hash, now(), '{"provider":"email","providers":["email"],"demo":true}', '{"full_name":"Tamu Demo"}', now(), now(), '', '', '', '')
  returning id, email
)
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true), 'email', now(), now(), now() from new_user;

with workspace as (
  insert into flowforge.workspaces (name, slug, owner_id, is_demo)
  select 'Nusantara Tech Ops', 'nusantara-tech-ops', id, true from flowforge.profiles where email = 'demo@flowforge.ai'
  returning id, owner_id
)
insert into flowforge.workspace_members (workspace_id, user_id, role) select id, owner_id, 'OWNER' from workspace;
