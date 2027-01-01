-- DESIGN ONLY: not a Supabase migration; never run on production before approval.
-- Two separate tables protect editorial publication from background refreshes.
-- Future admin endpoint must independently validate server-side BOM admin role,
-- target identity, source license and optimistic revision, then audit publish.
create schema if not exists bom_metadata;
revoke all on schema bom_metadata from public, anon, authenticated;
grant usage on schema bom_metadata to service_role;
create table bom_metadata.enrichment_drafts (
  kind text not null check (kind in ('artist','album','song')),
  entity_key text not null check (length(entity_key) between 1 and 160),
  provider_mbid uuid,
  status text not null check (status in ('queued','retry','review','rejected')),
  facts jsonb not null default '[]' check(jsonb_typeof(facts)='array' and octet_length(facts::text)<=4096),
  description text not null default '' check(octet_length(description)<=2400),
  sources jsonb not null default '[]' check(jsonb_typeof(sources)='array' and octet_length(sources::text)<=4096),
  attempts integer not null default 0 check(attempts>=0),
  next_attempt_at timestamptz,
  updated_at timestamptz not null default now(),
  revision bigint not null default 1,
  primary key(kind,entity_key)
);
create index enrichment_queue on bom_metadata.enrichment_drafts(next_attempt_at) where status in ('queued','retry');
create table bom_metadata.published (
  kind text not null check (kind in ('artist','album','song')),
  entity_key text not null,
  revision bigint not null,
  description text not null check(octet_length(description)<=2400),
  facts jsonb not null check(jsonb_typeof(facts)='array' and octet_length(facts::text)<=4096),
  sources jsonb not null check(jsonb_typeof(sources)='array' and octet_length(sources::text)<=4096),
  published_at timestamptz not null default now(),
  primary key(kind,entity_key)
);
alter table bom_metadata.enrichment_drafts enable row level security;
alter table bom_metadata.published enable row level security;
revoke all on all tables in schema bom_metadata from public, anon, authenticated;
grant select,insert,update on bom_metadata.enrichment_drafts to service_role;
grant select,insert,update on bom_metadata.published to service_role;
-- No client grants. Future bounded read endpoint returns published rows only.
-- Before production: add immutable admin audit, distinct worker/publisher privilege boundaries,
-- typed catalogue target validation and storage guard in transaction. Test RLS and role matrix.
