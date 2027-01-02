-- Espacio privado para las animaciones (GIF y miniaturas). Solo tu usuario puede leer y escribir en él.
-- Supabase → SQL Editor → pegar entero → Run. Se puede ejecutar más de una vez.
do $$
declare
  yo uuid;
  cuentas int;
begin
  select count(*) into cuentas from auth.users;
  if cuentas <> 1 then
    raise exception 'Hay % cuentas en Authentication: sustituye «select id into yo from auth.users» por yo := ''TU_UID'' y borra este aviso', cuentas;
  end if;
  select id into yo from auth.users;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('animaciones', 'animaciones', false, 1048576, array['image/gif', 'image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  drop policy if exists animaciones_leer on storage.objects;
  drop policy if exists animaciones_subir on storage.objects;
  drop policy if exists animaciones_cambiar on storage.objects;
  execute format('create policy animaciones_leer on storage.objects for select to authenticated using (bucket_id = ''animaciones'' and (select auth.uid()) = %L::uuid)', yo);
  execute format('create policy animaciones_subir on storage.objects for insert to authenticated with check (bucket_id = ''animaciones'' and (select auth.uid()) = %L::uuid)', yo);
  execute format('create policy animaciones_cambiar on storage.objects for update to authenticated using (bucket_id = ''animaciones'' and (select auth.uid()) = %L::uuid) with check (bucket_id = ''animaciones'' and (select auth.uid()) = %L::uuid)', yo, yo);
end $$;
