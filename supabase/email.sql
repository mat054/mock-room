-- E-mail para o aluno quando a correção é liberada. Rode depois do setup.sql, com o email.gs já implantado.
-- Antes de rodar, troque os dois valores COLE_... no fim. Não publique o arquivo preenchido.
create extension if not exists pg_net with schema extensions;

-- Esquema fora da API: o site não lê nem altera nada daqui.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.email_config (id boolean primary key default true check (id), url text not null, secret text not null);
-- Uma linha por correção avisada: esconder e liberar de novo não repete o e-mail.
create table if not exists private.emails_sent (attempt_id uuid primary key references public.attempts on delete cascade, sent_at timestamptz not null default now());
-- Sem nenhuma política: só o próprio banco acessa.
alter table private.email_config enable row level security;
alter table private.emails_sent enable row level security;

create or replace function private.email_on_release() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c private.email_config; m record;
begin
  if not new.released or (tg_op = 'UPDATE' and old.released) then return null; end if;
  select * into c from private.email_config;
  if c.url is null then return null; end if;
  insert into private.emails_sent (attempt_id) values (new.attempt_id) on conflict do nothing;
  if not found then return null; end if;
  select u.email, p.name, t.title, a.section into m
    from public.attempts a join public.tests t on t.id = a.test_id join public.profiles p on p.id = a.student_id join auth.users u on u.id = a.student_id
   where a.id = new.attempt_id;
  perform net.http_post(url := c.url, timeout_milliseconds := 30000, body := jsonb_build_object(
    'secret', c.secret, 'to', m.email, 'name', m.name, 'test', m.title, 'section', m.section, 'attempt', new.attempt_id));
  return null;
exception when others then
  raise warning 'email não enviado: %', sqlerrm; -- a correção é liberada mesmo se o aviso falhar
  return null;
end $$;

-- As correções que já estavam liberadas antes não geram e-mail.
insert into private.emails_sent (attempt_id) select attempt_id from public.feedback where released on conflict do nothing;
drop trigger if exists email_on_release on public.feedback;
create trigger email_on_release after insert or update on public.feedback for each row execute function private.email_on_release();

insert into private.email_config (url, secret) values ('COLE_A_URL_DO_SCRIPT', 'COLE_O_SEGREDO')
on conflict (id) do update set url = excluded.url, secret = excluded.secret;
