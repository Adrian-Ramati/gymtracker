-- 2026-12-29 · Catálogo de ejercicios: solo tú puedes añadir o editar, y no admite < ni >.
-- Antes cualquiera podía escribir en él, incluso sin cuenta (políticas «Allow insert/update exercises»).
-- Supabase → SQL Editor: pega todo, cambia PEGA_AQUI_TU_UID y Run. Sin el UID da error y no cambia nada.
-- Se puede repetir. Efecto: en modo local (sin iniciar sesión) ya no se guardan cambios en el catálogo.
do $$
declare
  yo uuid := 'PEGA_AQUI_TU_UID';   -- Authentication → Users → tu usuario → UID
  p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='exercises' loop
    execute format('drop policy %I on public.exercises', p.policyname);
  end loop;
  alter table public.exercises enable row level security;
  create policy leer_todos on public.exercises for select using (true);
  execute format('create policy solo_yo_inserta on public.exercises for insert to authenticated with check ((select auth.uid()) = %L::uuid)', yo);
  execute format('create policy solo_yo_edita on public.exercises for update to authenticated using ((select auth.uid()) = %L::uuid) with check ((select auth.uid()) = %L::uuid)', yo, yo);
  revoke insert, update, delete, truncate on public.exercises from anon;
  revoke delete, truncate on public.exercises from authenticated;
  alter table public.exercises drop constraint if exists exercises_sin_html;
  alter table public.exercises add constraint exercises_sin_html
    check (concat_ws(' ', name, muscle, equipment, reps) !~ '[<>]');
end $$;
