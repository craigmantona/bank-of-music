-- ISOLATED TEST PROPOSAL ONLY. Not a migration. No existing BOM tables are changed.
create table public.bom_metadata_gate (
  singleton boolean primary key default true check(singleton),
  mode text not null default 'hidden' check(mode in ('hidden','admin_preview','live'))
);
insert into public.bom_metadata_gate values(true,'hidden');
create table public.bom_metadata_drafts (
  kind text not null check(kind in ('artist','album','song')),
  entity_key text not null check((kind='artist' and entity_key ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') or (kind in ('album','song') and entity_key ~ '^[1-9][0-9]{0,15}$')),
  revision integer not null default 1 check(revision>0),
  description text not null default '' check(octet_length(description)<=2400),
  facts jsonb not null default '[]' check(jsonb_typeof(facts)='array' and octet_length(facts::text)<=4096),
  sources jsonb not null default '[]' check(jsonb_typeof(sources)='array' and octet_length(sources::text)<=4096),
  updated_at timestamptz not null default now(),
  primary key(kind,entity_key)
);
create table public.bom_metadata_published (
  kind text not null, entity_key text not null, revision integer not null,
  description text not null check(octet_length(description)<=2400),
  facts jsonb not null check(jsonb_typeof(facts)='array' and octet_length(facts::text)<=4096),
  sources jsonb not null check(jsonb_typeof(sources)='array' and jsonb_array_length(sources)>0 and octet_length(sources::text)<=4096),
  primary key(kind,entity_key),
  foreign key(kind,entity_key) references public.bom_metadata_drafts(kind,entity_key)
);
create table public.bom_metadata_audit (
 kind text not null,entity_key text not null,revision integer not null,editor uuid not null,
 edited_at timestamptz not null default now(),previous_description text not null,new_description text not null,
 primary key(kind,entity_key,revision)
);
alter table public.bom_metadata_gate enable row level security;
alter table public.bom_metadata_drafts enable row level security;
alter table public.bom_metadata_published enable row level security;
alter table public.bom_metadata_audit enable row level security;
revoke all on public.bom_metadata_gate,public.bom_metadata_drafts,public.bom_metadata_published,public.bom_metadata_audit from public,anon,authenticated,service_role;
grant select on public.bom_metadata_gate,public.bom_metadata_published to service_role;
grant select,update on public.bom_metadata_drafts to service_role;
grant insert on public.bom_metadata_audit to service_role;
-- Atomic optimistic edit + audit. Cannot insert targets, edit attribution, or publish.
create function public.bom_metadata_save_draft(p_kind text,p_key text,p_revision integer,p_description text,p_editor uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare old_text text; new_rev integer;
begin
 if not exists(select 1 from public.bom_metadata_gate where singleton and mode in ('admin_preview','live')) then return null; end if;
 if not exists(select 1 from public.profiles where id=p_editor and is_admin=true) then return null; end if;
 if p_description is null or octet_length(p_description)>2400 or length(trim(p_description))=0 then return null; end if;
 if pg_database_size(current_database())>=300000000 then return null; end if;
 select description into old_text from public.bom_metadata_drafts where kind=p_kind and entity_key=p_key and revision=p_revision and jsonb_array_length(sources)>0 for update;
 if not found then return null; end if;
 update public.bom_metadata_drafts set description=p_description, revision=revision+1, updated_at=now()
  where kind=p_kind and entity_key=p_key and revision=p_revision returning revision into new_rev;
 insert into public.bom_metadata_audit(kind,entity_key,revision,editor,previous_description,new_description) values(p_kind,p_key,new_rev,p_editor,old_text,p_description);
 return new_rev;
end $$;
revoke all on function public.bom_metadata_save_draft(text,text,integer,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bom_metadata_save_draft(text,text,integer,text,uuid) to service_role;
