import { html, render, useState, useEffect, Icon, SECTIONS, ROLES, go, guard, when, day, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { tally, units, answered, isOpen, isDrill } from './score.js';
import { Exam, freshState } from './exam.js';
import { Review } from './review.js';
import { Teacher, RemoveAttempt, tabsFor, Menu } from './teacher.js';
import { Editor } from './editor.js';
import { Train } from './drill.js';

const route = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

function App() {
  const [r, setR] = useState(route), [me, setMe] = useState(undefined), [fail, setFail] = useState(null), [tab, setTab] = useState(null);
  const load = () => { setFail(null); db.me().then(setMe, setFail); };
  useEffect(() => { const f = () => { if (guard.leave?.()) return; setR(route()); scrollTo(0, 0); }; addEventListener('hashchange', f); load(); return () => removeEventListener('hashchange', f); }, []);
  if (fail) return html`<main class="gate"><div class="notice bad"><p>Não consegui falar com o servidor. Se o site ficou mais de uma semana parado, o projeto no Supabase pode estar pausado.</p><button class="btn" onClick=${load}>Tentar de novo</button></div></main>`;
  if (me === undefined) return null;
  if (!me) return r[0] === 'convite' ? html`<${Join} code=${r[1]} onIn=${() => { go('/'); load(); }} />` : html`<${Login} onIn=${load} />`;
  if (r[0] === 'prova' && me.role !== 'teacher') return html`<${Exam} id=${r[1]} key=${r[1]} />`;
  if (r[0] === 'treino') return html`<${Train} me=${me} modId=${r[1]} itemId=${r[2]} key="treino" />`;
  const out = async () => { await db.signOut(); go('/'); setMe(null); };
  const T = me.role !== 'student', tabs = tabsFor(me), here = { simulado: 'simulados', corrigir: 'correcoes', resultado: tab || 'provas' }[r[0]] || r[0];
  const cur = tabs[here] ? here : !r[0] ? Object.keys(tabs)[0] : null;
  return html`<header class="top"><a class="brand" href="#/"><${Mark} /><span>Mock Room</span></a>
    <nav class="nav" aria-label="Menu">${Object.entries(tabs).map(([k, [n]]) => html`<a href=${'#/' + k} aria-current=${k === cur ? 'page' : null}>${n}</a>`)}</nav>
    <div class="user"><${Menu} label="Conta" aria=${`Conta de ${me.name}`} icon="user" cls="avatar-ic avatar-btn" head=${me.name} items=${[{ label: 'Sair', onClick: out }]} /><span class="avatar-ic" aria-hidden="true"><${Icon} n="user" size=${16} /></span><span class="u-name">${me.name}</span><span class="sep" aria-hidden="true">•</span><button class="link" onClick=${out}>Sair</button></div></header>
    <main>${T && r[0] === 'corrigir' ? html`<${Review} id=${r[1]} teacher=${true} key=${r[1]} />` : T && r[0] === 'simulado' ? html`<${Editor} id=${r[1]} key="editor" />` 
      : r[0] === 'resultado' ? html`<${Review} id=${r[1]} onTab=${setTab} key=${r[1]} />` : html`<${Teacher} me=${me} Home=${Home} tab=${r[0]} sub=${r.slice(1)} key=${r[0]} />`}</main>`;
}
const Mark = () => html`<svg class="mark" width="22" height="21" viewBox="0 0 30 29" aria-hidden="true"><path d="M2.1 10.7V24.1M9.3 23.6V2.9L14.1 7.9M15.2 14.6L27.7 2.3V26.4H26.1L16.8 17.6" fill="none" stroke="var(--teal)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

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
    const [all, attempts, fbs] = await Promise.all([db.tests(), db.attempts(), db.feedbacks()]), tests = all.filter(t => !isDrill(t));
    const keys = Object.fromEntries(await Promise.all(tests.map(async t => [t.id, await db.keys(t.id)])));
    return { tests, attempts: attempts.filter(a => a.student_id === me.id), fbs, keys };
  }, []);
  const [err, setErr] = useState(''), start = async (t, sec) => { try { go('/prova/' + await db.start(t.id, sec.type, freshState())); } catch (e) { console.error(e); setErr('Não consegui abrir a seção. Confira a internet e tente de novo.'); } };
  const Bar = ({ v }) => html`<span class="bar" aria-hidden="true"><i style=${`width:${Math.round(Math.min(1, v) * 100)}%`}></i></span>`;
  return html`<div class="page-head"><div><h1>Meus simulados</h1><p class="sub">Acompanhe seu progresso nos simulados TOEFL<span class="hide-s"> do Mock Room</span></p></div></div>
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}<${Wait} s=${s}>${({ tests, attempts, fbs, keys }) => !tests.length ? html`<p class="empty">Nenhum simulado liberado ainda. Quando o professor liberar um, ele aparece aqui.</p>`
    : tests.map(t => {
      const rows = t.content.sections.map(sec => {
        const mine = attempts.filter(a => a.test_id === t.id && a.section === sec.type), open = mine.find(a => a.status === 'in_progress'), done = mine.find(a => a.status === 'submitted');
        const us = units(sec), fb = done && fbs.find(f => f.attempt_id === done.id && f.released), r = done && tally(sec, done.state.answers || {}, keys[t.id][sec.type] || {}, fb?.data);
        return { sec, open, done, us, fb, r, filled: open ? us.filter(u => answered(u, open.state.answers || {})).length : 0, auto: us.filter(u => !isOpen(u)).length };
      });
      const fin = rows.every(x => x.done && !x.open), started = rows.some(x => x.done || x.open);
      const prog = rows.reduce((n, x) => n + (x.open ? x.filled / (x.us.length || 1) : x.done ? 1 : 0), 0) / rows.length;
      const last = fin && rows.map(x => x.done.submitted_at).sort().pop();
      return html`<section class="test card"><header class="card-head"><h2>${t.title}</h2><div class="state">${started && !fin && html`<${Bar} v=${Math.max(prog, .04)} />`}<span class=${'st ' + (fin ? 'fin' : started ? 'on' : 'off')}>${fin ? html`Concluído • <span class="hide-s">Entregue em </span>${day(last)}` : started ? 'Em andamento' : 'Não iniciado'}</span></div></header>
        <div class="sections">${rows.map(({ sec, open, done, us, fb, r, filled, auto }) => {
          const mins = sec.modules.reduce((n, m) => n + m.minutes, 0);
          const pts = r ? (r.graded ? [r.right, r.graded, r.right / r.graded] : r.openAvg != null ? [r.openAvg.toFixed(1), 5, r.openAvg / 5] : null) : auto ? ['--', auto, 0] : null;
          const score = (done || open) && html`${done ? html`<a class="score result" href=${'#/resultado/' + done.id}>${pts && html`<span class="pts"><b>${pts[0]}</b> / ${pts[1]}</span>`}${open ? pts && html`<${Bar} v=${pts[2]} />` : html`<span class="see">Ver resultado</span>`}</a>`
            : pts && html`<div class="score"><span class="pts"><b>${pts[0]}</b> / ${pts[1]}</span><${Bar} v=${0} /></div>`}`;
          const line = html`<div class="grow"><h3>${SECTIONS[sec.type].name}</h3><p class="muted">${open ? `Em andamento • ${filled} de ${us.length} respondidas`
              : done ? `Entregue em ${when(done.submitted_at)}${fb ? ' • Corrigido pelo professor' : ''}` : `${sec.type === 'listening' ? '' : `${mins} min • `}${us.length} questões${sec.type === 'listening' ? ' • tempo por pergunta' : ''}`}</p>
              <p class="m-line">${open ? `${filled} / ${us.length} respondidas` : done ? html`${pts && `${pts[0]} / ${pts[1]} • `}<a href=${'#/resultado/' + done.id}>Ver resultado</a>` : 'Não iniciado'}</p></div>
            ${score}${open && html`<span class="m-bar"><${Bar} v=${filled / (us.length || 1)} /></span>`}
            ${open ? html`<button class="btn primary" onClick=${() => go('/prova/' + open.id)}>Continuar</button>` : html`<button class=${'btn' + (done ? '' : ' primary')} onClick=${() => start(t, sec)}>${done ? 'Refazer' : 'Começar'}</button>`}`;
          return html`<div class=${'sec ' + (open ? 'open' : done ? 'done' : '')}>${me.role === 'admin' && (open || done) ? html`<${RemoveAttempt} key=${(open || done).id} a=${open || done} label=${`${t.title}, ${SECTIONS[sec.type].name}`} onDone=${s.reload}>${line}<//>` : line}</div>`;
        })}</div></section>`;
    })}<//>`;
}

render(html`<${App} />`, document.getElementById('app'));
