# Farm isolation test

Checks that one signed-in farm, or a signed-out caller, cannot read or change another farm's rows.

```sh
node supabase/tests/rls/run.mjs
```

It needs Docker and Node 18 or later. It starts a throwaway Supabase Postgres 15 and two PostgREST
containers, loads `supabase/migrations`, and removes the containers when it ends. It never connects to
a hosted project. It is not part of `npm test` because it needs Docker.

The run has two phases. The first restores the write rules as they were before the fix, from SQL kept
in the test. The second applies the fix migration. Each attempt runs as SQL and through the REST and
GraphQL APIs, with and without `pg-safeupdate`.

It fails if any attempt changes the other farm's rows after the fix, if no attempt does so before the
fix, if a write policy accepts every row, if another farm's rows can be read, or if an app write path
or `record_breeding` / `record_farrow` stops working.

It also checks references. A row may point at a boar or medicine only of the same farm or at none,
and a signed-out caller may not execute the two functions. A row that already points at another
farm's record can still be deleted, or updated by replacing that reference, but no other edit saves.

It also checks the web push tables. A signed-in user reads, adds and deletes only their own rows in
`push_subscriptions`, no client role can read or write `reminder_deliveries`, and the service role can
do what the daily reminder job needs.

Run the migrations in order. Running `restrict_rls_writes_to_owner` again on its own removes the
reference checks from the `UPDATE` policies.

Set `PGRST_IMAGE` or `PG_IMAGE` to test other versions.

The test replays the app's write requests as fixed copies. A change to how `src/services`,
`packages/core` or `apps/mobile/src/db` write data needs a matching change in `run.mjs`. If a merge
queue is enabled later, `.github/workflows/ci.yml` needs a `merge_group` trigger.
