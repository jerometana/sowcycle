# Farm isolation test

Checks that one signed-in farm, or a signed-out caller, cannot change another farm's rows.

```sh
node supabase/tests/rls/run.mjs
```

It needs Docker and Node 18 or later. It starts a throwaway Supabase Postgres 15 and two PostgREST
containers, loads `supabase/migrations`, and removes the containers when it ends. It never connects to
a hosted project. It is not part of `npm test` because it needs Docker.

The run has two phases: every migration except the policy fix, then with the fix. Each attempt runs
as SQL and through the REST and GraphQL APIs, with and without `pg-safeupdate`. It fails if any
attempt changes the other farm's rows after the fix, if no attempt does so before the fix, or if an
app write path or `record_breeding` / `record_farrow` stops working.

Set `PGRST_IMAGE` or `PG_IMAGE` to test other versions.
