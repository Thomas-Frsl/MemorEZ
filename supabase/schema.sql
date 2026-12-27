-- MemorEZ 1.2 — Exécuter dans l'éditeur SQL du projet Supabase.
-- Chaque ligne est isolée par user_id et la fonction de synchronisation vérifie
-- les versions, les relations et les chevauchements horaires.
create table if not exists public.memorez_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity_type text not null check (entity_type in ('subject','category','tag','lesson','revision','task','preference')),
  entity_id uuid not null,
  payload jsonb not null default '{}'::jsonb,
  version bigint not null default 1 check (version > 0),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id,entity_type,entity_id)
);
create index if not exists memorez_records_scope_idx on public.memorez_records (user_id,entity_type,deleted);
alter table public.memorez_records enable row level security;
drop policy if exists memorez_read on public.memorez_records;
create policy memorez_read on public.memorez_records for select to authenticated using ((select auth.uid()) = user_id);
-- Les écritures ne sont autorisées qu'au travers de la RPC contrôlée.
revoke insert, update, delete on public.memorez_records from anon, authenticated;
grant select on public.memorez_records to authenticated;

create or replace function public.memorez_apply_change(
  p_type text,p_id uuid,p_payload jsonb,p_expected bigint,p_deleted boolean default false
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_old public.memorez_records%rowtype;
  v_version bigint;
  v_kind text;
  v_subject uuid;
  v_category uuid;
  v_lesson uuid;
  v_tag text;
  v_start integer;
  v_duration integer;
  v_day text;
  v_current jsonb;
begin
  if v_uid is null then raise exception 'Authentification requise' using errcode='28000'; end if;
  if p_type not in ('subject','category','tag','lesson','revision','task','preference') or p_id is null or p_payload is null or p_payload->>'id' is distinct from p_id::text then
    return jsonb_build_object('status','invalid_payload','message','Entité invalide');
  end if;
  if octet_length(p_payload::text)>65536 then return jsonb_build_object('status','invalid_payload','message','Entité trop volumineuse'); end if;
  -- Les modifications d'un compte sont sérialisées, y compris pour plusieurs appareils.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 1412));
  select * into v_old from public.memorez_records where user_id=v_uid and entity_type=p_type and entity_id=p_id for update;
  if found then
    if v_old.version <> p_expected then
      return jsonb_build_object('status','version_conflict','remote',jsonb_build_object('payload',v_old.payload,'version',v_old.version,'deleted',v_old.deleted,'updated_at',v_old.updated_at));
    end if;
    v_version:=v_old.version+1;
  else
    if p_expected<>0 then return jsonb_build_object('status','version_conflict','message','Entité distante absente'); end if;
    v_version:=1;
  end if;
  if not p_deleted then
    if p_type='lesson' then
      if (p_payload->>'subjectId') is null then return jsonb_build_object('status','invalid_payload','message','Matière manquante'); end if;
      if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='subject' and entity_id=(p_payload->>'subjectId')::uuid and not deleted) then
        return jsonb_build_object('status','missing_reference','message','Matière absente du compte');
      end if;
    elsif p_type='revision' then
      if (p_payload->>'lessonId') is null then return jsonb_build_object('status','invalid_payload','message','Leçon manquante'); end if;
      if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='lesson' and entity_id=(p_payload->>'lessonId')::uuid and not deleted) then
        return jsonb_build_object('status','missing_reference','message','Leçon absente du compte');
      end if;
    elsif p_type='task' then
      v_subject:=(p_payload->>'subjectId')::uuid;
      v_category:=(p_payload->>'categoryId')::uuid;
      if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='subject' and entity_id=v_subject and not deleted) then
        return jsonb_build_object('status','missing_reference','message','Matière absente du compte');
      end if;
      if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='category' and entity_id=v_category and not deleted) then
        return jsonb_build_object('status','missing_reference','message','Catégorie absente du compte');
      end if;
      if jsonb_typeof(p_payload->'tagIds') is distinct from 'array' then return jsonb_build_object('status','invalid_payload','message','Tags invalides'); end if;
      for v_tag in select jsonb_array_elements_text(p_payload->'tagIds') loop
        if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='tag' and entity_id=v_tag::uuid and not deleted) then
          return jsonb_build_object('status','missing_reference','message','Tag absent du compte');
        end if;
      end loop;
      v_day:=p_payload->>'day';
      v_start:=(p_payload->>'start')::integer;
      v_duration:=(p_payload->>'duration')::integer;
      if v_duration is null or v_duration<=0 or v_day is null or v_day !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        return jsonb_build_object('status','invalid_payload','message','Durée ou date invalide');
      end if;
      if v_start is not null then
        if v_start<420 or v_start+v_duration>1260 then return jsonb_build_object('status','invalid_payload','message','Hors limites du planning'); end if;
        if exists (
          select 1 from public.memorez_records r
          where r.user_id=v_uid and r.entity_type='task' and not r.deleted and r.entity_id<>p_id
          and r.payload->>'day'=v_day and r.payload->>'start' is not null
          and v_start < (r.payload->>'start')::integer+(r.payload->>'duration')::integer
          and (r.payload->>'start')::integer < v_start+v_duration
        ) then return jsonb_build_object('status','overlap','message','Créneau occupé sur un autre appareil'); end if;
      end if;
    end if;
  else
    if p_type='subject' and exists (
      select 1 from public.memorez_records r where r.user_id=v_uid and not r.deleted and
      ((r.entity_type in ('lesson','task')) and r.payload->>'subjectId'=p_id::text)
    ) then return jsonb_build_object('status','referenced','message','Matière encore utilisée'); end if;
    if p_type='category' and exists (
      select 1 from public.memorez_records r where r.user_id=v_uid and r.entity_type='task' and not r.deleted and r.payload->>'categoryId'=p_id::text
    ) then return jsonb_build_object('status','referenced','message','Catégorie encore utilisée'); end if;
    if p_type='lesson' and exists (
      select 1 from public.memorez_records r where r.user_id=v_uid and r.entity_type='revision' and not r.deleted and r.payload->>'lessonId'=p_id::text
    ) then return jsonb_build_object('status','referenced','message','Leçon avec révisions'); end if;
    if p_type='tag' and exists (
      select 1 from public.memorez_records r where r.user_id=v_uid and r.entity_type='task' and not r.deleted and r.payload->'tagIds' ? p_id::text
    ) then return jsonb_build_object('status','referenced','message','Tag encore associé à une tâche'); end if;
  end if;
  insert into public.memorez_records(user_id,entity_type,entity_id,payload,version,deleted,updated_at)
    values(v_uid,p_type,p_id,p_payload,v_version,p_deleted,now())
  on conflict(user_id,entity_type,entity_id) do update
    set payload=excluded.payload,version=excluded.version,deleted=excluded.deleted,updated_at=excluded.updated_at;
  return jsonb_build_object('status','ok','version',v_version);
exception
  when invalid_text_representation or numeric_value_out_of_range then
    return jsonb_build_object('status','invalid_payload','message','Identifiant ou nombre invalide');
end;
$$;
revoke all on function public.memorez_apply_change(text,uuid,jsonb,bigint,boolean) from public,anon;
grant execute on function public.memorez_apply_change(text,uuid,jsonb,bigint,boolean) to authenticated;

-- Fonction d'effacement volontaire et complet du compte, y compris auth.users.
create or replace function public.memorez_delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Authentification requise' using errcode='28000'; end if;
  delete from auth.users where id=v_uid;
end;
$$;
revoke all on function public.memorez_delete_my_account() from public,anon;
grant execute on function public.memorez_delete_my_account() to authenticated;

-- Écriture atomique d'un ensemble de tâches : échange/remplacement sans état
-- intermédiaire visible, avec validation des collisions sur l'état final.
create or replace function public.memorez_apply_task_batch(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_item jsonb;
  v_id uuid;
  v_payload jsonb;
  v_expected bigint;
  v_deleted boolean;
  v_old public.memorez_records%rowtype;
  v_version bigint;
  v_versions jsonb := '[]'::jsonb;
  v_status text := 'invalid_payload';
  v_message text := '';
  v_remote jsonb := null;
  v_tag text;
  v_duration integer;
  v_start integer;
begin
  if v_uid is null then raise exception 'Authentification requise' using errcode='28000'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes)>1000 then
    return jsonb_build_object('status','invalid_payload','message','Lot de tâches invalide');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text,1412));
  begin
    for v_item in select * from pg_catalog.jsonb_array_elements(p_changes) loop
      v_id := (v_item->>'id')::uuid;
      v_payload := v_item->'payload';
      v_expected := coalesce((v_item->>'expected')::bigint,0);
      v_deleted := coalesce((v_item->>'deleted')::boolean,false);
      if v_id is null or v_payload is null or v_payload->>'id' is distinct from v_id::text or octet_length(v_payload::text)>65536 then
        v_status:='invalid_payload';v_message:='Identifiant ou contenu invalide';raise exception 'batch_failure' using errcode='P0001';
      end if;
      select * into v_old from public.memorez_records where user_id=v_uid and entity_type='task' and entity_id=v_id for update;
      if found then
        if v_old.version <> v_expected then
          v_status:='version_conflict';v_message:=v_id::text;
          v_remote:=jsonb_build_object('entity_type','task','entity_id',v_id,'payload',v_old.payload,'version',v_old.version,'deleted',v_old.deleted,'updated_at',v_old.updated_at);
          raise exception 'batch_failure' using errcode='P0001';
        end if;
        v_version:=v_old.version+1;
      else
        if v_expected<>0 then
          v_status:='version_conflict';v_message:=v_id::text;v_remote:=null;
          raise exception 'batch_failure' using errcode='P0001';
        end if;
        v_version:=1;
      end if;
      if not v_deleted then
        if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='subject' and entity_id=(v_payload->>'subjectId')::uuid and not deleted) or
           not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='category' and entity_id=(v_payload->>'categoryId')::uuid and not deleted) then
          v_status:='missing_reference';v_message:=v_id::text;raise exception 'batch_failure' using errcode='P0001';
        end if;
        if jsonb_typeof(v_payload->'tagIds') is distinct from 'array' then
          v_status:='invalid_payload';v_message:='Tags invalides';raise exception 'batch_failure' using errcode='P0001';
        end if;
        for v_tag in select * from pg_catalog.jsonb_array_elements_text(v_payload->'tagIds') loop
          if not exists (select 1 from public.memorez_records where user_id=v_uid and entity_type='tag' and entity_id=v_tag::uuid and not deleted) then
            v_status:='missing_reference';v_message:='Tag absent';raise exception 'batch_failure' using errcode='P0001';
          end if;
        end loop;
        v_start:=(v_payload->>'start')::integer;
        v_duration:=(v_payload->>'duration')::integer;
        if (v_payload->>'day') is null or (v_payload->>'day') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or
           v_duration is null or v_duration<=0 or (v_start is not null and (v_start<420 or v_start+v_duration>1260)) then
          v_status:='invalid_payload';v_message:='Date ou horaire invalide';raise exception 'batch_failure' using errcode='P0001';
        end if;
      end if;
      insert into public.memorez_records(user_id,entity_type,entity_id,payload,version,deleted,updated_at)
        values (v_uid,'task',v_id,v_payload,v_version,v_deleted,now())
      on conflict(user_id,entity_type,entity_id) do update
        set payload=excluded.payload,version=excluded.version,deleted=excluded.deleted,updated_at=excluded.updated_at;
      v_versions := v_versions || jsonb_build_array(jsonb_build_object('id',v_id,'version',v_version));
    end loop;
    if exists (
      select 1 from public.memorez_records a join public.memorez_records b
      on a.user_id=b.user_id and a.entity_type='task' and b.entity_type='task'
      and a.entity_id < b.entity_id and not b.deleted and a.payload->>'day'=b.payload->>'day'
      and a.payload->>'start' is not null and b.payload->>'start' is not null
      and (a.payload->>'start')::integer < (b.payload->>'start')::integer+(b.payload->>'duration')::integer
      and (b.payload->>'start')::integer < (a.payload->>'start')::integer+(a.payload->>'duration')::integer
      where a.user_id=v_uid and not a.deleted
    ) then
      v_status:='overlap';v_message:='Le planning contient des chevauchements';raise exception 'batch_failure' using errcode='P0001';
    end if;
  exception when sqlstate 'P0001' then
    return jsonb_build_object('status',v_status,'message',v_message,'remote',v_remote);
  end;
  return jsonb_build_object('status','ok','versions',v_versions);
exception when invalid_text_representation or numeric_value_out_of_range then
  return jsonb_build_object('status','invalid_payload','message','Identifiant ou nombre invalide');
end;
$$;
revoke all on function public.memorez_apply_task_batch(jsonb) from public,anon;
grant execute on function public.memorez_apply_task_batch(jsonb) to authenticated;
