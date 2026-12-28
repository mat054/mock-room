-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run".
-- Pode rodar de novo sem perder dados. No fim ele mostra os convites de administrador e professor ainda não usados.

-- ───────────── Tabelas ─────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.invites (
  code text primary key,
  name text not null,
  role text not null default 'student',
  used_by uuid,
  created_at timestamptz not null default now()
);
create table if not exists public.tests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- O gabarito fica separado para o aluno só conseguir ler depois de entregar a seção.
create table if not exists public.answer_keys (
  test_id uuid not null references public.tests on delete cascade,
  section text not null,
  key jsonb not null default '{}',
  primary key (test_id, section)
);
create table if not exists public.assignments (
  test_id uuid not null references public.tests on delete cascade,
  student_id uuid not null references public.profiles on delete cascade,
  primary key (test_id, student_id)
);
create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests on delete cascade,
  student_id uuid not null references public.profiles on delete cascade,
  section text not null,
  state jsonb not null default '{}',
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists attempts_student on public.attempts (student_id, test_id);
create table if not exists public.feedback (
  attempt_id uuid primary key references public.attempts on delete cascade,
  data jsonb not null default '{}',
  released boolean not null default false,
  updated_at timestamptz not null default now()
);

-- admin: tudo, inclusive gerenciar pessoas. teacher: simulados, correções e convites de aluno. student: faz as provas.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'teacher', 'student'));
alter table public.invites drop constraint if exists invites_role_check;
alter table public.invites add constraint invites_role_check check (role in ('admin', 'teacher', 'student'));

-- ───────────── Funções usadas nas regras ─────────────
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') $$;

-- Professor ou administrador.
create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role in ('teacher', 'admin')) $$;

create or replace function public.is_assigned(t text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.assignments where test_id::text = t and student_id = auth.uid())
       or exists (select 1 from public.tests where id::text = t and content ->> 'kind' = 'exercise') $$;  -- exercícios são abertos a todos

create or replace function public.has_submitted(t uuid, s text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.attempts where test_id = t and section = s and student_id = auth.uid() and status = 'submitted') $$;

create or replace function public.owns_open_attempt(a text) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.attempts where id::text = a and student_id = auth.uid() and status = 'in_progress') $$;

-- Mostra de quem é o convite, antes do cadastro.
create or replace function public.check_invite(invite text) returns table (name text, role text)
language sql stable security definer set search_path = '' as
$$ select i.name, i.role from public.invites i where i.code = invite and i.used_by is null $$;

-- Só entra quem tem convite. Sem convite válido o cadastro é recusado.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv public.invites;
begin
  update public.invites set used_by = new.id
   where code = new.raw_user_meta_data ->> 'invite' and used_by is null
  returning * into inv;
  if inv.code is null then raise exception 'invalid invite'; end if;
  insert into public.profiles (id, name, role) values (new.id, inv.name, inv.role);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Só o administrador muda papéis e remove contas. Nunca a própria, para sempre sobrar um administrador.
create or replace function public.set_role(person uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or person = auth.uid() then raise exception 'not allowed'; end if;
  update public.profiles set role = new_role where id = person;
end $$;
create or replace function public.remove_person(person uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() or person = auth.uid() then raise exception 'not allowed'; end if;
  delete from auth.users where id = person;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_admin(), public.set_role(uuid, text), public.remove_person(uuid), public.is_teacher(), public.is_assigned(text), public.has_submitted(uuid, text), public.owns_open_attempt(text) from public, anon;
grant execute on function public.is_admin(), public.set_role(uuid, text), public.remove_person(uuid), public.is_teacher(), public.is_assigned(text), public.has_submitted(uuid, text), public.owns_open_attempt(text) to authenticated;
grant execute on function public.check_invite(text) to anon, authenticated;

-- ───────────── Permissões ─────────────
revoke all on public.profiles, public.invites, public.tests, public.answer_keys, public.assignments, public.attempts, public.feedback from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.invites, public.tests, public.answer_keys, public.assignments, public.attempts, public.feedback to authenticated;

alter table public.profiles    enable row level security;
alter table public.invites     enable row level security;
alter table public.tests       enable row level security;
alter table public.answer_keys enable row level security;
alter table public.assignments enable row level security;
alter table public.attempts    enable row level security;
alter table public.feedback    enable row level security;

do $$ declare p record; begin
  for p in select policyname, schemaname, tablename from pg_policies
    where schemaname = 'public' and tablename in ('profiles','invites','tests','answer_keys','assignments','attempts','feedback')
       or (schemaname = 'storage' and policyname like 'mock:%')
  loop execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename); end loop;
end $$;

-- Administrador convida qualquer um; professor convida só alunos.
create policy "admin" on public.invites for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "professor" on public.invites for all to authenticated
  using (role = 'student' and public.is_teacher()) with check (role = 'student' and public.is_teacher());
-- Professor e administrador: acesso total a simulados e correções.
create policy "professor" on public.tests       for all to authenticated using (public.is_teacher()) with check (public.is_teacher());
create policy "professor" on public.answer_keys for all to authenticated using (public.is_teacher()) with check (public.is_teacher());
create policy "professor" on public.assignments for all to authenticated using (public.is_teacher()) with check (public.is_teacher());
create policy "professor" on public.attempts    for all to authenticated using (public.is_teacher()) with check (public.is_teacher());
create policy "professor" on public.feedback    for all to authenticated using (public.is_teacher()) with check (public.is_teacher());
-- Remover uma tentativa: só o administrador (apagar o simulado inteiro continua valendo para o professor).
create policy "só admin remove" on public.attempts as restrictive for delete to authenticated using (public.is_admin());

-- Aluno: só o que é dele.
create policy "perfil" on public.profiles for select to authenticated using (id = auth.uid() or public.is_teacher());
create policy "aluno vê" on public.tests for select to authenticated using (public.is_assigned(id::text));
create policy "aluno vê" on public.assignments for select to authenticated using (student_id = auth.uid());
create policy "aluno vê após entregar" on public.answer_keys for select to authenticated using (public.has_submitted(test_id, section));
create policy "aluno vê" on public.attempts for select to authenticated using (student_id = auth.uid());
create policy "aluno começa" on public.attempts for insert to authenticated
  with check (student_id = auth.uid() and status = 'in_progress' and public.is_assigned(test_id::text));
create policy "aluno responde" on public.attempts for update to authenticated
  using (student_id = auth.uid() and status = 'in_progress') with check (student_id = auth.uid() and public.is_assigned(test_id::text));
create policy "aluno vê liberada" on public.feedback for select to authenticated
  using (released and exists (select 1 from public.attempts a where a.id = attempt_id and a.student_id = auth.uid()));

-- ───────────── Áudios (buckets privados) ─────────────
insert into storage.buckets (id, name, public) values ('media', 'media', false), ('recordings', 'recordings', false)
on conflict (id) do update set public = false;

-- media/<id do simulado>/arquivo.mp3
create policy "mock: professor media" on storage.objects for all to authenticated
  using (bucket_id in ('media', 'recordings') and public.is_teacher()) with check (bucket_id = 'media' and public.is_teacher());
create policy "mock: só admin apaga gravação" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'recordings' or public.is_admin());
create policy "mock: aluno ouve" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_assigned((storage.foldername(name))[1]));
-- recordings/<id do aluno>/<id da tentativa>/arquivo
create policy "mock: aluno grava" on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings' and (storage.foldername(name))[1] = auth.uid()::text and public.owns_open_attempt((storage.foldername(name))[2]));
create policy "mock: aluno ouve gravação" on storage.objects for select to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = auth.uid()::text);

-- ───────────── Convite do primeiro administrador ─────────────
insert into public.invites (code, name, role)
select replace(gen_random_uuid()::text, '-', ''), 'Administrador', 'admin'
where not exists (select 1 from public.invites where role = 'admin');

select role as "papel", code as "código de convite" from public.invites where role <> 'student' and used_by is null order by role;
