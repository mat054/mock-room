-- E-mail para o professor quando alguém entrega todas as seções de um simulado. Exercícios não avisam.
-- Rode depois do email.sql, com o email.gs atualizado já implantado. Pode rodar de novo sem problema.
-- Antes de rodar, troque COLE_O_NOME pelo nome de quem recebe, igual ao da aba Pessoas.
create table if not exists private.email_watchers (person uuid primary key references public.profiles on delete cascade);
alter table private.email_watchers enable row level security;

create or replace function private.email_on_finish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c private.email_config; t public.tests; mine int; w record;
begin
  select * into t from public.tests where id = new.test_id;
  if t.content ->> 'kind' = 'exercise' then return null; end if;
  -- Avisa só na entrega que completa o conjunto: nenhuma outra seção pode ter menos entregas do que esta.
  -- Quem refaz uma seção só não gera aviso; quem refaz o simulado inteiro gera outro.
  select count(*) into mine from public.attempts
   where test_id = new.test_id and student_id = new.student_id and section = new.section and status = 'submitted';
  if exists (select 1 from jsonb_array_elements(t.content -> 'sections') s
              where (select count(*) from public.attempts a where a.test_id = new.test_id and a.student_id = new.student_id
                        and a.section = s ->> 'type' and a.status = 'submitted') < mine) then return null; end if;
  select * into c from private.email_config;
  if c.url is null then return null; end if;
  for w in select u.email, p.name from private.email_watchers e join public.profiles p on p.id = e.person join auth.users u on u.id = e.person
            where e.person <> new.student_id loop
    perform net.http_post(url := c.url, timeout_milliseconds := 30000, body := jsonb_build_object(
      'secret', c.secret, 'kind', 'finished', 'to', w.email, 'name', w.name, 'test', t.title,
      'student', (select name from public.profiles where id = new.student_id)));
  end loop;
  return null;
exception when others then
  raise warning 'email não enviado: %', sqlerrm; -- a prova é entregue mesmo se o aviso falhar
  return null;
end $$;

drop trigger if exists email_on_finish on public.attempts;
create trigger email_on_finish after update on public.attempts for each row
  when (new.status = 'submitted' and old.status <> 'submitted') execute function private.email_on_finish();

insert into private.email_watchers (person) select id from public.profiles where name = 'COLE_O_NOME' on conflict do nothing;
-- Confira: deve aparecer só quem vai receber os avisos.
select p.name as "Quem recebe o aviso" from private.email_watchers e join public.profiles p on p.id = e.person;
