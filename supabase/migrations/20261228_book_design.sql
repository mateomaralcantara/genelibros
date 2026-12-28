-- Portada y maquetación de cada libro. Se puede ejecutar varias veces.
create table if not exists public.project_design (
  project_id uuid primary key references public.projects(id) on delete cascade,
  -- Imagen JPEG como data URL. Aparte de projects para no cargarla en la lista de libros.
  cover text check (cover is null or (cover like 'data:image/jpeg;base64,%' and octet_length(cover) <= 4000000)),
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object' and octet_length(layout::text) <= 4000),
  updated_at timestamptz not null default now()
);

alter table public.project_design enable row level security;
drop policy if exists project_design_owner on public.project_design;
create policy project_design_owner on public.project_design for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));

revoke all on public.project_design from anon;
grant select, insert, update, delete on public.project_design to authenticated;
grant all on public.project_design to service_role;
