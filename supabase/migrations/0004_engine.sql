-- What the execution engine needs to survive crashes and double deliveries.

-- While a worker holds the lease, no other worker touches the run. If the worker dies, the lease runs out
-- and the next delivery carries on from the last finished step.
alter table flowforge.execution_runs add column lease_until timestamptz;

-- "Wait for a test event" in the editor: until this moment the webhook also answers for an inactive workflow.
alter table flowforge.workflows add column listening_until timestamptz;
grant update (listening_until) on flowforge.workflows to flowforge_member;

-- updated_at is the version the editor compares, so only changes to the workflow itself may move it.
drop trigger touch on flowforge.workflows;
create trigger touch before update of name, description, definition, cron_expression, is_active on flowforge.workflows
  for each row execute function flowforge_private.touch();
