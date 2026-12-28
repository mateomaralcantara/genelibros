-- Imágenes interiores de cada libro. Se puede ejecutar varias veces.
create table if not exists public.project_images (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  -- Dónde va: al empezar la introducción o un capítulo.
  section text not null check (section ~ '^(intro|chap-[0-9]{1,3})$'),
  caption text not null default '' check (char_length(caption) <= 300),
  image text not null check (image like 'data:image/jpeg;base64,%' and octet_length(image) <= 2000000),
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists project_images_project_idx on public.project_images(project_id, position);

alter table public.project_images enable row level security;
drop policy if exists project_images_owner on public.project_images;
create policy project_images_owner on public.project_images for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));

revoke all on public.project_images from anon;
grant select, insert, update, delete on public.project_images to authenticated;
grant all on public.project_images to service_role;
