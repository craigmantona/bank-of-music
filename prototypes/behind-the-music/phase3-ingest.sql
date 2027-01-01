-- ISOLATED REHEARSAL ONLY. Never apply to hosted production. No migration.
-- Ingestor can insert review drafts only while metadata gate is hidden; no update/publish.
create role bom_metadata_ingestor nologin;
grant select on public.bom_metadata_gate to bom_metadata_ingestor;
create policy metadata_ingest_hidden_read on public.bom_metadata_gate for select to bom_metadata_ingestor using (singleton);
grant insert on public.bom_metadata_drafts to bom_metadata_ingestor;
grant select(kind,entity_key) on public.bom_metadata_drafts to bom_metadata_ingestor;
create policy metadata_ingest_keys on public.bom_metadata_drafts for select to bom_metadata_ingestor using (true);
create policy metadata_ingest_insert on public.bom_metadata_drafts for insert to bom_metadata_ingestor
 with check (revision=1 and jsonb_array_length(sources)>0 and exists(select 1 from public.bom_metadata_gate where singleton and mode='hidden') and pg_database_size(current_database())<300000000);
