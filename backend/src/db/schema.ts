import {adTables} from '../ads/migration.ts';
const baseline=[
`create table if not exists users(id text primary key, created_at timestamptz not null default now())`,
`create table if not exists revoked_sessions(token_hash text primary key, expires_at timestamptz not null)`,
`create table if not exists projects(
  id uuid primary key, user_id text not null references users(id), name text not null,
  generation int not null default 0, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), archived_at timestamptz)`,
`create index if not exists projects_user on projects(user_id, updated_at desc)`,
`create table if not exists product_images(
  id uuid primary key, user_id text not null references users(id), project_id uuid not null references projects(id),
  mime text not null, bytes bytea not null, signature jsonb not null, created_at timestamptz not null default now())`,
`create table if not exists product_profiles(
  id uuid primary key, user_id text not null references users(id), project_id uuid not null references projects(id),
  generation int not null, fingerprint text not null, input jsonb not null, profile jsonb not null,
  image_id uuid references product_images(id), created_at timestamptz not null default now(), unique(project_id, generation))`,
`create table if not exists jobs(
  id uuid primary key, user_id text not null references users(id), project_id uuid not null references projects(id),
  profile_id uuid not null references product_profiles(id), generation int not null, fingerprint text not null,
  marketplace text not null, mode text not null, asin text, source text not null,
  want_videos int not null, want_images int not null, input jsonb not null default '{}',
  status text not null default 'queued', reason_code text, reason text,
  checkpoint jsonb not null default '{}', progress jsonb not null default '{}',
  attempts int not null default 0, crashes int not null default 0, source_requests int not null default 0, active_ms int not null default 0,
  cancel_requested text, run_after timestamptz not null default now(),
  lease_token uuid, lease_owner text, lease_expires_at timestamptz,
  created_at timestamptz not null default now(), started_at timestamptz, finished_at timestamptz, updated_at timestamptz not null default now())`,
`create index if not exists jobs_claim on jobs(run_after) where status in ('queued','searching','matching','collecting','validating','analyzing')`,
`create index if not exists jobs_project on jobs(project_id, created_at desc)`,
`create index if not exists jobs_user on jobs(user_id, created_at desc)`,
`create table if not exists job_events(
  id bigserial primary key, job_id uuid not null references jobs(id), at timestamptz not null default now(),
  level text not null, code text not null, message text not null)`,
`create index if not exists job_events_job on job_events(job_id, id)`,
`create table if not exists discovered_products(
  id uuid primary key, job_id uuid not null references jobs(id), user_id text not null, project_id uuid not null,
  marketplace text not null, asin text not null, title text not null, url text not null, image_url text,
  rating real, ratings_count int not null default 0, position int not null default 0,
  match_class text not null, match_score int not null, match_reasons jsonb not null, user_confirmed boolean not null default false,
  inspect_status text not null default 'pending', inspect_note text, cursor text, pages int not null default 0,
  inspected_at timestamptz, unique(job_id, marketplace, asin))`,
`create table if not exists media_references(
  id uuid primary key, job_id uuid not null references jobs(id), user_id text not null, project_id uuid not null,
  marketplace text not null, asin text not null, review_id text, kind text not null, url text not null, media_key text not null,
  format text not null, poster text, source_url text not null, title text, rating real, review_date text,
  match_class text not null, match_score int not null, playback_status text not null default 'unchecked', playback_note text,
  rights text not null default 'reference_only', rights_note text, selected boolean not null default false,
  tags jsonb not null default '{}', created_at timestamptz not null default now(), unique(job_id, media_key))`,
`create index if not exists media_project on media_references(project_id, created_at)`,
`create table if not exists reviews(
  id uuid primary key, job_id uuid not null references jobs(id), user_id text not null, project_id uuid not null,
  marketplace text not null, asin text not null, review_id text not null, rating real, title text, body text, review_date text,
  source_url text not null, unique(job_id, asin, review_id))`,
`create table if not exists review_insights(
  id uuid primary key, job_id uuid not null references jobs(id), user_id text not null, project_id uuid not null,
  kind text not null, theme text not null, label text not null, basis text not null, mentions int not null,
  evidence jsonb not null, unique(job_id, kind, theme))`,
`create table if not exists angles(
  id uuid primary key, job_id uuid not null references jobs(id), user_id text not null, project_id uuid not null,
  key text not null, payload jsonb not null, position int not null, created_at timestamptz not null default now(), unique(job_id, key))`,
`create table if not exists creative_briefs(
  id uuid primary key, batch_id uuid not null, user_id text not null, project_id uuid not null references projects(id), job_id uuid not null references jobs(id),
  kind text not null, position int not null, payload jsonb not null, created_at timestamptz not null default now())`,
`create index if not exists briefs_project on creative_briefs(project_id, created_at desc)`,
`create table if not exists experiments(
  id uuid primary key, user_id text not null, project_id uuid not null references projects(id), angle_id uuid,
  name text not null, hypothesis text not null, variable text not null default '', status text not null default 'planned',
  metrics jsonb not null default '{}', learning text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
`create table if not exists source_state(source text not null, marketplace text not null, blocked_until timestamptz not null, code text not null, reason text not null, primary key(source, marketplace))`,
`create table if not exists source_attempts(
  id bigserial primary key, job_id uuid not null references jobs(id), at timestamptz not null default now(),
  marketplace text not null, operation text not null, target text not null, outcome text not null, items int not null default 0, ms int not null default 0)`,
`create index if not exists source_attempts_job on source_attempts(job_id, id)`,
`alter table media_references add column if not exists http_status int`,
`alter table media_references add column if not exists content_type text`,
// Supabase exposes the public schema through its REST API; without policies, RLS closes these tables to everyone but the backend.
...['users','revoked_sessions','projects','product_images','product_profiles','jobs','job_events','discovered_products','media_references','reviews','review_insights','angles','creative_briefs','experiments','source_state','source_attempts'].map(table=>`alter table ${table} enable row level security`),
];

const jobRows=['discovered_products','media_references','reviews','review_insights','angles','creative_briefs'];
const accounts=[
`alter table users add column if not exists name text not null default ''`,
`alter table users add column if not exists role text not null default 'member' check(role in ('member','admin'))`,
`alter table users add column if not exists status text not null default 'active' check(status in ('active','disabled'))`,
`alter table users add column if not exists limits jsonb not null default '{}'`,
`alter table users add column if not exists legacy_code boolean not null default true`,
`alter table users add column if not exists sessions_after timestamptz`,
`create table access_codes(code_hash text primary key, user_id text not null references users(id), created_at timestamptz not null default now(), last_used_at timestamptz, revoked_at timestamptz)`,
`create index access_codes_user on access_codes(user_id)`,
`create table usage_daily(user_id text not null references users(id), day date not null, searches int not null default 0, source_requests int not null default 0, primary key(user_id, day))`,
`create table workers(id text primary key, started_at timestamptz not null default now(), seen_at timestamptz not null default now(), running int not null default 0, capacity int not null)`,
`create table audit_log(id bigserial primary key, at timestamptz not null default now(), actor text not null, action text not null, target text not null, details jsonb not null default '{}')`,
...['access_codes','usage_daily','workers','audit_log'].map(table=>`alter table ${table} enable row level security`),
];
/** The database itself refuses a row whose owner differs from the owner of its project or job, whatever the code above it does. */
const ownership=[
`alter table projects add constraint projects_owner unique(id, user_id)`,
`alter table jobs add constraint jobs_owner unique(id, project_id, user_id)`,
...['product_images','product_profiles','jobs','experiments'].map(t=>`alter table ${t} add constraint ${t}_owner_fk foreign key(project_id, user_id) references projects(id, user_id)`),
...jobRows.map(t=>`alter table ${t} add constraint ${t}_owner_fk foreign key(job_id, project_id, user_id) references jobs(id, project_id, user_id)`),
`create index product_images_project on product_images(project_id)`,
`create index product_images_user on product_images(user_id)`,
`create index creative_briefs_job on creative_briefs(job_id)`,
`create index experiments_project on experiments(project_id)`,
`create index revoked_sessions_expiry on revoked_sessions(expires_at)`,
];
/** Each entry runs once per database, in order, and is recorded in schema_migrations. Never edit a released entry: add a new one. */
export const migrations:{id:number;name:string;statements:string[]}[]=[
 {id:1,name:'baseline',statements:baseline},{id:2,name:'accounts',statements:accounts},{id:3,name:'ownership',statements:ownership},
 {id:4,name:'settings',statements:[`create table settings(key text primary key, value jsonb not null, updated_at timestamptz not null default now())`,`alter table settings enable row level security`]},
 {id:5,name:'ads',statements:adTables},
];
