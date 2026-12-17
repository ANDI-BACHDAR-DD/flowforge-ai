-- The history page lists the runs of a whole workspace, newest first, one page at a time.
create index execution_runs_workspace on flowforge.execution_runs (workspace_id, created_at desc, id desc);
