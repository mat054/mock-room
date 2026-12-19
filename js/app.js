import { html, render, useState, useEffect, Icon, SECTIONS, ROLES, go, guard, when, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { tally, units, answered } from './score.js';
import { Exam, freshState } from './exam.js';
import { Review } from './review.js';
import { Teacher, RemoveAttempt } from './teacher.js';
import { Editor } from './editor.js';

const route = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

function App() {
  const [r, setR] = useState(route), [me, setMe] = useState(undefined), [fail, setFail] = useState(null);
  const load = () => { setFail(null); db.me().then(setMe, setFail); };
  useEffect(() => { const f = () => { if (guard.leave?.()) return; setR(route()); scrollTo(0, 0); }; addEventListener('hashchange', f); load(); return () => removeEventListener('hashchange', f); }, []);
  if (fail) return html`<main class="gate"><div class="notice bad"><p>Não consegui falar com o servidor. Se o site ficou mais de uma semana parado, o projeto no Supabase pode estar pausado.</p><button class="btn" onClick=${load}>Tentar de novo</button></div></main>`;
  if (me === undefined) return null;
  if (!me) return r[0] === 'convite' ? html`<${Join} code=${r[1]} onIn=${() => { go('/'); load(); }} />` : html`<${Login} onIn=${load} />`;
  if (r[0] === 'prova' && me.role !== 'teacher') return html`<${Exam} id=${r[1]} key=${r[1]} />`;
  const out = async () => { await db.signOut(); go('/'); setMe(null); };
  const T = me.role !== 'student';
  return html`<header class="top"><a class="brand" href="#/"><${Mark} /> Mock Room</a><div class="row"><span class="muted">${me.name}</span><button class="link" onClick=${out}>Sair</button></div></header>
    <main>${T && r[0] === 'corrigir' ? html`<${Review} id=${r[1]} teacher=${true} key=${r[1]} />` : T && r[0] === 'simulado' ? html`<${Editor} id=${r[1]} key="editor" />` 
      : r[0] === 'resultado' ? html`<${Review} id=${r[1]} key=${r[1]} />` : T ? html`<${Teacher} me=${me} Home=${Home} tab=${r[0]} key=${r[0]} />` : html`<div class="page"><${Home} me=${me} /></div>`}</main>`;
}
const Mark = () => html`<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="var(--teal)" /><path d="M9 13v6M14 9v14M19 12v8M24 14v4" stroke="#fff" stroke-width="2.6" stroke-linecap="round" /></svg>`;

function Login({ onIn }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  if (db.mode === 'local') return html`<main class="gate"><${Mark} /><h1>Mock Room</h1><p class="lead">Simulados do TOEFL com áudio, gravação e cronômetro.</p>
    <div class="gate-row"><button class="btn primary big" onClick=${() => db.signAs('student').then(onIn)}>Entrar como aluno</button><button class="btn big" onClick=${() => db.signAs('teacher').then(onIn)}>Entrar como professor</button></div>
    <p class="muted">Modo local: tudo fica salvo só neste navegador.</p></main>`;
  const send = async e => {
    e.preventDefault(); const f = new FormData(e.target); setBusy(true); setErr('');
    try { await db.signIn(f.get('email').trim(), f.get('password')); onIn(); }
    catch (x) { console.error(x); setErr(x.code === 'invalid_credentials' ? 'E-mail ou senha não conferem.' : 'Não consegui entrar. Tente de novo em instantes.'); setBusy(false); }
  };
  return html`<main class="gate"><${Mark} /><h1>Mock Room</h1><form onSubmit=${send}>
    <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" required /></label><label class="field"><span>Senha</span><input name="password" type="password" autocomplete="current-password" required /></label>
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}<button class="btn primary big" disabled=${busy}>Entrar</button></form>
    <p class="muted">Primeira vez? Abra o link de convite que você recebeu.</p></main>`;
}

function Join({ code, onIn }) {
  const s = useAsync(() => db.checkInvite(code), [code]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const send = async e => {
    e.preventDefault(); const f = new FormData(e.target); setBusy(true); setErr('');
    try { await db.signUp(f.get('email').trim(), f.get('password'), code); onIn(); }
    catch (x) {
      console.error(x); setBusy(false);
      setErr(x.message === 'confirm-email' ? 'Conta criada, mas o Supabase está pedindo confirmação por e-mail. Desligue "Confirm email" nas configurações de login.'
        : x.code === 'user_already_exists' ? 'Esse e-mail já tem conta. Entre pela página inicial.' : x.code === 'weak_password' ? 'Use uma senha com pelo menos 8 caracteres.' : 'Não consegui criar a conta. Confira se o convite ainda vale.');
    }
  };
  return html`<main class="gate"><${Mark} /><${Wait} s=${s}>${inv => !inv ? html`<h1>Este convite não vale mais</h1><p>Ele já foi usado ou foi cancelado. Se você já criou a conta, entre com seu e-mail.</p><a class="btn primary" href="#/">Ir para a entrada</a>`
    : html`<h1>Olá, ${inv.name}</h1><p class="lead">Crie seu acesso de ${ROLES[inv.role].toLowerCase()}.</p><form onSubmit=${send}>
      <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" required /></label><label class="field"><span>Crie uma senha (8 caracteres ou mais)</span><input name="password" type="password" autocomplete="new-password" minlength="8" required /></label>
      ${err && html`<p class="notice bad" role="alert">${err}</p>`}<button class="btn primary big" disabled=${busy}>Criar acesso</button></form>`}<//></main>`;
}

function Home({ me }) {
  const s = useAsync(async () => {
    const [tests, attempts, fbs] = await Promise.all([db.tests(), db.attempts(), db.feedbacks()]);
    const keys = Object.fromEntries(await Promise.all(tests.map(async t => [t.id, await db.keys(t.id)])));
    return { tests, attempts: attempts.filter(a => a.student_id === me.id), fbs, keys };
  }, []);
  const [err, setErr] = useState(''), start = async (t, sec) => { try { go('/prova/' + await db.start(t.id, sec.type, freshState())); } catch (e) { console.error(e); setErr('Não consegui abrir a seção. Confira a internet e tente de novo.'); } };
  return html`<h1>Meus simulados</h1>${err && html`<p class="notice bad" role="alert">${err}</p>`}<${Wait} s=${s}>${({ tests, attempts, fbs, keys }) => !tests.length ? html`<p class="empty">Nenhum simulado liberado ainda. Quando o professor liberar um, ele aparece aqui.</p>`
    : tests.map(t => html`<section class="test"><h2>${t.title}</h2><div class="sections">${t.content.sections.map(sec => {
      const mine = attempts.filter(a => a.test_id === t.id && a.section === sec.type), open = mine.find(a => a.status === 'in_progress'), done = mine.find(a => a.status === 'submitted');
      const mins = sec.modules.reduce((n, m) => n + m.minutes, 0), us = units(sec), fb = done && fbs.find(f => f.attempt_id === done.id && f.released), r = done && tally(sec, done.state.answers || {}, keys[t.id][sec.type] || {}, fb?.data);
      const line = html`<div class="grow"><h3>${SECTIONS[sec.type].name}</h3><p class="muted">${open ? `Em andamento · ${us.filter(u => answered(u, open.state.answers || {})).length} de ${us.length} respondidas`
          : done ? `Entregue em ${when(done.submitted_at)}${fb ? ' · corrigida pelo professor' : ''}` : `${sec.type === 'listening' ? '' : `${mins} min · `}${us.length} questões${sec.type === 'listening' ? ' · tempo por pergunta' : ''}`}</p></div>
        ${done && html`<a class="result" href=${'#/resultado/' + done.id}>${r.graded ? html`<b>${r.right}/${r.graded}</b>` : r.openAvg != null ? html`<b>${r.openAvg.toFixed(1)}/5</b>` : ''}<span>Ver resultado</span></a>`}
        ${open ? html`<button class="btn primary" onClick=${() => go('/prova/' + open.id)}>Continuar</button>` : html`<button class=${'btn' + (done ? '' : ' primary')} onClick=${() => start(t, sec)}>${done ? 'Refazer' : 'Começar'}</button>`}`;
      return html`<div class=${'sec ' + (open ? 'open' : done ? 'done' : '')}>${me.role === 'admin' && (open || done) ? html`<${RemoveAttempt} key=${(open || done).id} a=${open || done} label=${`${t.title}, ${SECTIONS[sec.type].name}`} onDone=${s.reload}>${line}<//>` : line}</div>`;
    })}</div></section>`)}<//>`;
}

render(html`<${App} />`, document.getElementById('app'));
