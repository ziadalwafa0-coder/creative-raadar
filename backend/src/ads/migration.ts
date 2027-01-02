const owned='foreign key(project_id, user_id) references projects(id, user_id) on delete cascade';
/** Migration 5. The same owner keys as the other tables, and everything here goes when its project goes. */
export const adTables=[
`create table ad_sets(
  id uuid primary key, user_id text not null, project_id uuid not null, job_id uuid not null, generation int not null,
  name text not null, facts jsonb not null default '[]', image_id uuid, scripts jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(id, project_id, user_id), ${owned},
  foreign key(job_id, project_id, user_id) references jobs(id, project_id, user_id) on delete cascade)`,
`create index ad_sets_project on ad_sets(project_id, created_at desc)`,
`create index ad_sets_job on ad_sets(job_id)`,
// Who agreed and what shows it. A video without a live row here is never opened for an ad.
`create table clip_permissions(
  id uuid primary key, user_id text not null, project_id uuid not null, media_key text not null, source_url text not null,
  given_by text not null check(length(trim(given_by))>0), proof text not null check(length(trim(proof))>0), recorded_by text not null,
  created_at timestamptz not null default now(), revoked_at timestamptz, ${owned})`,
`create unique index clip_permissions_live on clip_permissions(project_id, media_key) where revoked_at is null`,
`create table ad_renders(
  id uuid primary key, user_id text not null, project_id uuid not null, set_id uuid not null, script_id text not null,
  status text not null default 'queued' check(status in ('queued','rendering','done','failed','cancelled')),
  input jsonb not null, media_keys jsonb not null, extra jsonb not null default '[]',
  attempts int not null default 0, lease_token uuid, lease_expires_at timestamptz, step text not null default '', error text,
  file_key text, quality jsonb, created_at timestamptz not null default now(), finished_at timestamptz, ${owned},
  foreign key(set_id, project_id, user_id) references ad_sets(id, project_id, user_id) on delete cascade)`,
`create index ad_renders_queue on ad_renders(created_at) where status in ('queued','rendering')`,
`create index ad_renders_set on ad_renders(set_id, created_at desc)`,
`create index ad_renders_project on ad_renders(project_id)`,
...['ad_sets','clip_permissions','ad_renders'].map(table=>`alter table ${table} enable row level security`),
];
