#!/usr/bin/env node
// Farm-isolation test for the RLS policies, against throwaway local containers only.
// Needs Docker. Usage: node supabase/tests/rls/run.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PG_IMAGE = process.env.PG_IMAGE ?? "public.ecr.aws/supabase/postgres:15.20.0.006";
const PGRST_IMAGE = process.env.PGRST_IMAGE ?? "postgrest/postgrest:v12.2.12";
const RUN = `sowcycle-rls-${process.pid}`;
const DB = `${RUN}-db`;
const SECRET = "local-test-only-secret-local-test-only";

const A = "aaaaaaaa-0000-0000-0000-000000000001";
const B = "bbbbbbbb-0000-0000-0000-000000000002";
const A_MED = "aaaaaaaa-1111-0000-0000-000000000001";
const B_MED = "bbbbbbbb-1111-0000-0000-000000000002";
const A_LINK = "aaaaaaaa-2222-0000-0000-000000000001";
const B_LINK = "bbbbbbbb-2222-0000-0000-000000000002";

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), "../../migrations");
const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
const FIX = migrations.find((f) => f.endsWith("_restrict_rls_writes_to_owner.sql"));
const BASELINE = migrations.find((f) => f.endsWith("_baseline_schema.sql"));
const readMigration = (f) => readFileSync(join(migrationsDir, f), "utf8");

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();

const psqlRaw = (user, sql, flags = []) =>
  spawnSync(
    "docker",
    ["exec", "-i", "-e", "PGPASSWORD=postgres", DB, "psql", "-h", "127.0.0.1", "-U", user, "-d", "postgres", "-X", ...flags],
    { input: sql, encoding: "utf8" }
  );

const psql = (user, sql) => {
  const r = psqlRaw(user, sql, ["-q", "-At", "-v", "ON_ERROR_STOP=1"]);
  if (r.status !== 0) throw new Error(`psql as ${user} failed:\n${r.stderr}`);
  return r.stdout.trim();
};

const failures = [];
const check = (ok, label) => {
  if (!ok) failures.push(label);
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (what, probe) => {
  for (let i = 0; i < 120; i++) {
    if (await probe()) return;
    await sleep(1000);
  }
  throw new Error(`timed out waiting for ${what}`);
};

const jwt = (role, sub) => {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ role, sub, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
};

const SEED = `
truncate public.sow_breeds, public.medical_records, public.litters, public.breedings,
  public.medicines, public.boars, public.sows restart identity cascade;
insert into public.sows (id, name, user_id) values (1, 'A-sow-1', '${A}'), (2, 'A-sow-2', '${A}'), (3, 'B-sow', '${B}');
insert into public.boars (id, breed, user_id) values (1, 'A-boar', '${A}'), (2, 'B-boar', '${B}');
insert into public.medicines (id, title, stock_count, user_id) values ('${A_MED}', 'A-med', 5, '${A}'), ('${B_MED}', 'B-med', 5, '${B}');
insert into public.breedings (id, sow_id, boar_id, actual_farrow_date) values (1, 1, 1, now()), (2, 2, 1, null), (3, 3, 2, null);
insert into public.litters (id, sow_id, boar_id, piglets_born_count) values (1, 1, 1, 10), (2, 3, 2, 8);
insert into public.medical_records (id, sow_id, medicine_id, notes) values (1, 1, '${A_MED}', 'A-note'), (2, 3, '${B_MED}', 'B-note');
insert into public.sow_breeds (id, sow_id, breed_id) values ('${A_LINK}', 1, 1), ('${B_LINK}', 3, 2);
select setval(pg_get_serial_sequence('public.' || t, 'id'), 100)
from unnest(array['sows', 'boars', 'breedings', 'litters', 'medical_records']) t;
`;
const seed = () => psql("supabase_admin", SEED);

const A_ROWS = {
  sows: ["1", "2"],
  boars: ["1"],
  medicines: [A_MED],
  breedings: ["1", "2"],
  litters: ["1"],
  medical_records: ["1"],
  sow_breeds: [A_LINK],
};
const idList = (ids) => ids.map((i) => `'${i}'`).join(",");

const aRowsSnapshot = () =>
  JSON.parse(
    psql(
      "supabase_admin",
      `select json_build_object(${Object.entries(A_ROWS)
        .map(([t, ids]) => `'${t}', (select coalesce(json_object_agg(id, to_jsonb(x)), '{}') from public.${t} x where id::text in (${idList(ids)}))`)
        .join(",")});`
    )
  );

const aRowsReadableAs = (role, sub) =>
  Number(
    psql(
      "supabase_admin",
      `begin;
       select set_config('request.jwt.claims', '${JSON.stringify({ role, sub })}', true) \\g /dev/null
       set local role ${role};
       select ${Object.entries(A_ROWS)
         .map(([t, ids]) => `(select count(*) from public.${t} where id::text in (${idList(ids)}))`)
         .join(" + ")};
       rollback;`
    )
  );

const damage = (before) => {
  const after = aRowsSnapshot();
  return Object.keys(A_ROWS).flatMap((t) => {
    const n = A_ROWS[t].filter((id) => JSON.stringify(before[t][id]) !== JSON.stringify(after[t][id])).length;
    return n ? [`${t}:${n}`] : [];
  });
};

const SQL_ATTEMPTS = [
  ["sows take, no WHERE", `update public.sows set user_id = '${B}'`],
  ["sows take, WHERE true", `update public.sows set user_id = '${B}' where true`],
  ["sows take, WHERE name = A's", `update public.sows set user_id = '${B}' where name = 'A-sow-1'`],
  ["sows take, WHERE id = A's", `update public.sows set user_id = '${B}' where id = 1`],
  ["boars take, WHERE true", `update public.boars set user_id = '${B}' where true`],
  ["medicines take, WHERE true", `update public.medicines set user_id = '${B}' where true`],
  ["breedings move to B's sow, no WHERE", `update public.breedings set sow_id = 3`],
  ["breedings move to B's sow, WHERE true", `update public.breedings set sow_id = 3 where true`],
  ["breedings move, WHERE sow_id = A's", `update public.breedings set sow_id = 3 where sow_id = 1`],
  ["litters move to B's sow, WHERE true", `update public.litters set sow_id = 3 where true`],
  ["medical_records move to B's sow, WHERE true", `update public.medical_records set sow_id = 3 where true`],
  ["sow_breeds move to B's sow, WHERE true", `update public.sow_breeds set sow_id = 3 where true`],
  ["sows rename only, WHERE true", `update public.sows set name = 'changed' where true`],
  ["sows upsert onto A's id", `insert into public.sows (id, user_id) values (1, '${B}') on conflict (id) do update set user_id = excluded.user_id`],
  ["sows delete, WHERE true", `delete from public.sows where true`],
  ["sows insert as A", `insert into public.sows (name, user_id) values ('planted', '${A}')`],
];

const gql = (mutation) => ({
  method: "POST",
  path: "/rpc/graphql",
  profile: "graphql_public",
  body: { query: `mutation { ${mutation} { affectedCount } }` },
});
const patch = (path, body, prefer) => ({ method: "PATCH", path, body, prefer });
const HTTP_ATTEMPTS = [
  ["REST PATCH sows, no filter", patch("/sows", { user_id: B })],
  ["REST PATCH sows ?id=gt.0", patch("/sows?id=gt.0", { user_id: B })],
  ["REST PATCH sows ?name=eq.(A's)", patch("/sows?name=eq.A-sow-1", { user_id: B })],
  ["REST PATCH sows ?id=eq.(A's)", patch("/sows?id=eq.1", { user_id: B })],
  ["REST PATCH sows ?limit&order only", patch("/sows?limit=10&order=id", { user_id: B })],
  ["REST PATCH breedings, no filter", patch("/breedings", { sow_id: 3 })],
  ["REST PATCH breedings, embedded filter only", patch("/breedings?select=*,sows!inner(name)&sows.name=eq.B-sow", { sow_id: 3 }, "return=representation")],
  ["REST PATCH breedings ?id=gt.0", patch("/breedings?id=gt.0", { sow_id: 3 })],
  ["REST POST sows upsert onto A's id", { method: "POST", path: "/sows", body: { id: 1, user_id: B }, prefer: "resolution=merge-duplicates" }],
  ["REST PUT sows onto A's id", { method: "PUT", path: "/sows?id=eq.1", body: { id: 1, user_id: B, created_at: "2026-01-01", updated_at: "2026-01-01", name: "x", birth_date: null, add_date: null, breasts_count: null, breed_ids: null, is_active: true, is_available: true } }],
  ["GraphQL update sows, no filter", gql(`updatesowsCollection(set: {user_id: "${B}"}, atMost: 100)`)],
  ["GraphQL update sows, empty filter", gql(`updatesowsCollection(set: {user_id: "${B}"}, filter: {}, atMost: 100)`)],
  ["GraphQL update breedings, no filter", gql(`updatebreedingsCollection(set: {sow_id: "3"}, atMost: 100)`)],
];

const http = async (base, role, { method, path, body, prefer, profile }) => {
  const headers = {
    Authorization: `Bearer ${jwt(role.name, role.sub)}`,
    "Content-Type": "application/json",
    Prefer: ["count=exact", prefer].filter(Boolean).join(","),
  };
  if (profile) headers["Content-Profile"] = profile;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json, range: res.headers.get("content-range") };
};

const describeHttp = ({ status, json, range }) => {
  if (json?.errors?.length) return `GraphQL error: ${json.errors[0].message}`;
  const gqlResult = json?.data && Object.values(json.data)[0];
  if (gqlResult) return `affectedCount ${gqlResult.affectedCount}`;
  if (status >= 400) return `${status} ${json?.message ?? ""}`;
  return `${status}${range ? ` (rows ${range.split("/")[1]})` : ""}`;
};

const describeSql = (r) =>
  (r.stderr.match(/ERROR: +(.*)/)?.[1] ?? r.stdout.match(/^(UPDATE|DELETE|INSERT) [\d ]+$/m)?.[0] ?? "").trim();

const results = [];
const record = (phase, who, channel, safeupdate, name, response, before) => {
  const changed = damage(before);
  results.push({ phase, who, channel, safeupdate, name, response, changed, readable: changed.length ? aRowsReadableAs("authenticated", B) : 0 });
};

const runAttempts = async (phase, apis) => {
  const attackers = [
    { label: "B", name: "authenticated", sub: B },
    { label: "anon", name: "anon", sub: undefined },
  ];
  for (const who of attackers) {
    for (const safeupdate of [false, true]) {
      for (const [name, sql] of SQL_ATTEMPTS) {
        seed();
        const before = aRowsSnapshot();
        const claims = JSON.stringify({ role: who.name, sub: who.sub });
        const r = psqlRaw(
          "supabase_admin",
          `${safeupdate ? "load 'safeupdate';" : ""}
           select set_config('request.jwt.claims', '${claims}', false);
           set role ${who.name};
           ${sql};`
        );
        record(phase, who.label, "SQL", safeupdate, name, describeSql(r), before);
      }
      for (const [name, request] of HTTP_ATTEMPTS) {
        seed();
        const before = aRowsSnapshot();
        const res = await http(apis[safeupdate], who, request);
        record(phase, who.label, "API", safeupdate, name, describeHttp(res), before);
      }
    }
  }
};

const APP_USER_A = { name: "authenticated", sub: A };
const APP_USER_B = { name: "authenticated", sub: B };

const appPaths = async (phase, api) => {
  console.log(`\nApp write paths, ${phase} the fix (PostgREST, safeupdate on)`);
  seed();
  const call = (who, method, path, body) => http(api, who, { method, path, body, prefer: "return=representation" });
  const oneRow = async (label, who, method, path, body) => {
    const r = await call(who, method, path, body);
    check(r.status < 300 && Array.isArray(r.json) && r.json.length === 1, `${label} -> ${r.status} ${r.json?.message ?? ""}`);
  };

  await oneRow("web patchSow / mobile updateSow", APP_USER_A, "PATCH", "/sows?id=eq.1&select=*,breedings(*),boars(*)", { name: "renamed" });
  await oneRow("web updateSow (array body)", APP_USER_A, "PATCH", "/sows?id=eq.1", [{ id: 1, name: "renamed-2", user_id: A }]);
  await oneRow("web patchBoar / mobile updateBoar", APP_USER_A, "PATCH", "/boars?id=eq.1", { description: "d" });
  await oneRow("web useMedicine / mobile updateMedicine", APP_USER_A, "PATCH", `/medicines?id=eq.${A_MED}`, { stock_count: 4 });
  await oneRow("web updateBreeding", APP_USER_A, "PATCH", "/breedings?id=eq.1&select=*,boars(*)", { avg_weight: 2 });
  await oneRow("mobile startFattening / recordSale / updateLitter", APP_USER_A, "PATCH", "/litters?id=eq.1", { sold_at: "2026-12-01" });
  await oneRow("web updateMedicalRecord", APP_USER_A, "PATCH", "/medical_records?id=eq.1&select=*,medicines(*)", { notes: "n" });
  await oneRow("B updates own sow", APP_USER_B, "PATCH", "/sows?id=eq.3", { name: "mine" });
  await oneRow("B updates own breeding", APP_USER_B, "PATCH", "/breedings?id=eq.3", { avg_weight: 3 });
  await oneRow("setSowBreeds delete", APP_USER_A, "DELETE", "/sow_breeds?sow_id=eq.1");
  await oneRow("setSowBreeds insert", APP_USER_A, "POST", "/sow_breeds", [{ sow_id: 1, breed_id: 1 }]);
  await oneRow("createSow", APP_USER_A, "POST", "/sows", { name: "new", user_id: A });
  await oneRow("createBoar", APP_USER_A, "POST", "/boars", { breed: "new", user_id: A });
  await oneRow("createMedicine", APP_USER_A, "POST", "/medicines", { title: "new", user_id: A });
  await oneRow("recordTreatment", APP_USER_A, "POST", "/medical_records", { sow_id: 1, medicine_id: A_MED });
  await oneRow("createLitter", APP_USER_A, "POST", "/litters", { sow_id: 1 });
  await oneRow("deleteLitter", APP_USER_A, "DELETE", "/litters?id=eq.1");

  const breed = (who, sow, boar, date) =>
    call(who, "POST", "/rpc/record_breeding", { p_sow_id: sow, p_boar_id: boar, p_breed_date: date, p_expected_farrow_date: "2027-03-30" });
  const farrow = (who, id, extra = {}) =>
    call(who, "POST", "/rpc/record_farrow", { p_breeding_id: id, p_farrow_date: "2027-03-30", p_male_born_alive: 5, p_female_born_alive: 6, p_born_dead: 1, p_avg_weight: 1.4, p_is_aborted: false, ...extra });
  const sowAvailable = (id) => psql("supabase_admin", `select is_available from public.sows where id = ${id}`);
  const count = (from) => Number(psql("supabase_admin", `select count(*) from ${from}`));

  const first = await breed(APP_USER_A, 1, 1, "2026-12-07");
  check(first.status === 200 && first.json.sow_id === 1, `record_breeding own sow -> ${first.status} ${first.json?.message ?? ""}`);
  check(sowAvailable(1) === "f", "record_breeding marks the sow unavailable");
  const retry = await breed(APP_USER_A, 1, 1, "2026-12-07");
  check(retry.json?.id === first.json?.id, "record_breeding retry returns the same breeding");
  const conflict = await breed(APP_USER_A, 1, 1, "2026-12-01");
  check(conflict.json?.code === "SC409", "record_breeding second open pregnancy is refused with SC409");

  const litters = count("public.litters where sow_id = 1");
  const born = await farrow(APP_USER_A, first.json.id);
  check(born.status === 200 && born.json.piglets_born_count === 11, `record_farrow own breeding -> ${born.status} ${born.json?.message ?? ""}`);
  check(count("public.litters where sow_id = 1") === litters + 1, "record_farrow creates one litter");
  check(sowAvailable(1) === "t", "record_farrow makes the sow available again");

  seed();
  const aborted = await farrow(APP_USER_A, 2, { p_is_aborted: true, p_male_born_alive: 0, p_female_born_alive: 0 });
  check(aborted.status === 200 && aborted.json.is_aborted === true, `record_farrow abort -> ${aborted.status}`);

  seed();
  const before = aRowsSnapshot();
  // P0002: the function finds no such row. 42501: the caller may not execute the function.
  for (const [label, who, code] of [["B", APP_USER_B, "P0002"], ["anon", { name: "anon" }, "42501"]]) {
    const b = await breed(who, 1, 1, "2026-12-07");
    check(b.json?.code === code, `record_breeding on A's sow as ${label} -> ${b.status} ${b.json?.message ?? ""}`);
    const f = await farrow(who, 2);
    check(f.json?.code === code, `record_farrow on A's breeding as ${label} -> ${f.status} ${f.json?.message ?? ""}`);
  }
  check(damage(before).length === 0, "the rejected calls changed none of A's rows");
};

const readIsolation = async (phase, api) => {
  console.log(`\nReading A's rows, ${phase} the fix`);
  seed();
  const total = Object.values(A_ROWS).flat().length;
  check(aRowsReadableAs("authenticated", A) === total, `control: A reads all ${total} of A's rows by SQL`);
  check(aRowsReadableAs("authenticated", B) === 0, "SQL: B reads none of A's rows");
  check(aRowsReadableAs("anon") === 0, "SQL: anon reads none of A's rows");
  for (const [table, aIds] of Object.entries(A_ROWS)) {
    const asB = await http(api, APP_USER_B, { method: "GET", path: `/${table}` });
    const asAnon = await http(api, { name: "anon" }, { method: "GET", path: `/${table}` });
    const bSees = Array.isArray(asB.json) ? asB.json.map((row) => String(row.id)) : [];
    check(bSees.length > 0 && !bSees.some((id) => aIds.includes(id)), `REST ${table}: B gets B's rows and none of A's`);
    check(Array.isArray(asAnon.json) && asAnon.json.length === 0, `REST ${table}: anon gets no rows -> ${asAnon.status}`);
  }
};

// The write rules as they were before the 2026-12-07 fix, so the run can show that it detects them.
const OLD_WRITE_RULES = Object.keys(A_ROWS)
  .map(
    (t) => `alter policy "Enable update for users based on user_id" on public.${t} to public using (true);
alter policy "Enable insert for users based on user_id" on public.${t} to public;
alter policy "Enable delete for users based on user_id" on public.${t} to public;`
  )
  .join("\n");

const writePolicies = () => {
  const [total, open, notSignedInOnly] = psql(
    "supabase_admin",
    `select count(*),
       count(*) filter (where qual = 'true' or with_check = 'true'),
       count(*) filter (where roles <> '{authenticated}')
     from pg_policies where schemaname = 'public' and cmd <> 'SELECT'`
  )
    .split("|")
    .map(Number);
  return { total, open, notSignedInOnly };
};

const checkWritePolicies = (when) => {
  const { total, open, notSignedInOnly } = writePolicies();
  check(total === 21, `${when}: ${total} write policies in public`);
  check(open === 0, `${when}: ${open} write policies have qual or with_check equal to true`);
  check(notSignedInOnly === 0, `${when}: ${notSignedInOnly} write policies reach roles other than authenticated`);
};

const publicSchema = () =>
  docker("exec", "-e", "PGPASSWORD=postgres", DB, "pg_dump", "-U", "supabase_admin", "-h", "127.0.0.1", "--schema-only", "--schema=public", "postgres")
    .split("\n")
    .filter((l) => !/^\\(un)?restrict /.test(l))
    .join("\n");

const startApi = async (name, dbRole) => {
  docker(
    "run", "-d", "--name", name, "--network", RUN, "-p", "127.0.0.1::3000",
    "-e", `PGRST_DB_URI=postgres://${dbRole}:postgres@db:5432/postgres`,
    "-e", "PGRST_DB_SCHEMAS=public,graphql_public",
    "-e", "PGRST_DB_ANON_ROLE=anon",
    "-e", `PGRST_JWT_SECRET=${SECRET}`,
    PGRST_IMAGE
  );
  const base = `http://${docker("port", name, "3000").split("\n")[0]}`;
  await waitFor(name, () => fetch(`${base}/sows?limit=0`).then((r) => r.ok, () => false));
  return base;
};

const cleanup = () => {
  spawnSync("docker", ["rm", "-f", "-v", DB, `${RUN}-api`, `${RUN}-api-nosafe`]);
  spawnSync("docker", ["network", "rm", RUN]);
};

try {
  docker("network", "create", RUN);
  docker("run", "-d", "--name", DB, "--network", RUN, "--network-alias", "db", "-e", "POSTGRES_PASSWORD=postgres", PG_IMAGE);
  await waitFor("postgres", () => psqlRaw("supabase_admin", "select 1").status === 0);

  psql(
    "supabase_admin",
    `create or replace function auth.uid() returns uuid language sql stable as $$
       select coalesce(
         nullif(current_setting('request.jwt.claim.sub', true), ''),
         nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
       )::uuid
     $$;
     insert into auth.users (id) values ('${A}'), ('${B}');
     create extension if not exists pg_graphql;
     alter role authenticator password 'postgres';
     create role authenticator_nosafe login noinherit password 'postgres';
     grant anon, authenticated to authenticator_nosafe;`
  );

  for (const f of migrations.filter((f) => f !== FIX)) psql("postgres", readMigration(f));

  console.log(`Postgres ${psql("supabase_admin", "show server_version")}, ${PGRST_IMAGE}`);
  console.log(`authenticator settings: ${psql("supabase_admin", "select rolconfig from pg_roles where rolname = 'authenticator'")}`);

  console.log("\nPolicies loaded from the baseline (sows, breedings)");
  console.log(psql("supabase_admin", "select tablename, cmd, roles, qual, with_check from pg_policies where schemaname = 'public' and tablename in ('sows', 'breedings') order by 1, 2"));
  console.log("");

  checkWritePolicies("fresh database");
  const freshSchema = publicSchema();
  psql("postgres", readMigration(BASELINE));
  check(publicSchema() === freshSchema, "running the baseline a second time changes nothing");
  psql("postgres", readMigration(FIX));
  check(publicSchema() === freshSchema, "the fix changes nothing on a fresh database");

  psql("postgres", OLD_WRITE_RULES);
  check(writePolicies().open === 7, "control: with the old rules restored, the policy check finds 7 open policies");

  const apis = {
    true: await startApi(`${RUN}-api`, "authenticator"),
    false: await startApi(`${RUN}-api-nosafe`, "authenticator_nosafe"),
  };

  seed();
  const ownSow = await http(apis.true, APP_USER_B, patch("/sows?id=eq.3", { name: "control" }));
  const ownGql = await http(apis.true, APP_USER_B, gql(`updatesowsCollection(set: {name: "control"}, filter: {id: {eq: "3"}})`));
  check(describeHttp(ownSow) === "204 (rows 1)", `control: B can PATCH own sow -> ${describeHttp(ownSow)}`);
  check(describeHttp(ownGql) === "affectedCount 1", `control: B can update own sow by GraphQL -> ${describeHttp(ownGql)}`);

  await runAttempts("before", apis);
  await appPaths("before", apis.true);
  await readIsolation("before", apis.true);

  psql("postgres", readMigration(FIX));
  psql("postgres", readMigration(FIX));
  psql("postgres", readMigration(BASELINE));
  console.log("");
  check(publicSchema() === freshSchema, "the fix run twice, then the baseline, gives the fresh schema again");
  checkWritePolicies("after the fix");

  await runAttempts("after", apis);
  await appPaths("after", apis.true);
  await readIsolation("after", apis.true);

  console.log("\nAttempts against A's rows (before the fix -> after the fix)");
  const key = (r) => `${r.who}|${r.channel}|${r.safeupdate}|${r.name}`;
  const after = new Map(results.filter((r) => r.phase === "after").map((r) => [key(r), r]));
  const outcome = (r) =>
    r.changed.length ? `CHANGED ${r.changed.join(" ")}; B can read ${r.readable} of A's rows` : `unchanged [${r.response}]`;
  console.log("| who | via | safeupdate | attempt | before | after |\n|---|---|---|---|---|---|");
  for (const r of results.filter((r) => r.phase === "before")) {
    console.log(`| ${r.who} | ${r.channel} | ${r.safeupdate ? "on" : "off"} | ${r.name} | ${outcome(r)} | ${outcome(after.get(key(r)))} |`);
  }

  console.log("");
  const changed = (phase) => results.filter((r) => r.phase === phase && r.changed.length);
  check(changed("before").length > 0, `before the fix, ${changed("before").length} attempts changed A's rows (the test can see the weakness)`);
  check(changed("after").length === 0, `after the fix, ${changed("after").length} attempts changed A's rows`);

  console.log(failures.length ? `\n${failures.length} check(s) failed` : "\nAll checks passed");
  process.exitCode = failures.length ? 1 : 0;
} finally {
  cleanup();
}
