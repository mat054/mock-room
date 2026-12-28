import { html, useState, useEffect, useRef, useMemo, Icon, go, day, when, useAsync, Wait, Player } from './ui.js';
import { db } from './db.js';
import { isDrill } from './score.js';
import { Speak, MicCheck } from './exam.js';
import { wake, rest, makeShelf } from './audio.js';

// Exercícios: perguntas de entrevista por tema, abertas a todos. Cada resposta gravada é uma tentativa própria.
// Em andamento = salva só para quem gravou. Entregue = enviada para correção.
const themesOf = tests => tests.filter(isDrill).flatMap(test => test.content.sections.flatMap(s => s.modules.map(mod => ({ test, mod, items: mod.blocks.flatMap(block => block.items.map(item => ({ block, item }))) }))));
const load = me => async () => {
  const [tests, attempts, fbs] = await Promise.all([db.tests(), db.attempts(), db.feedbacks()]), themes = themesOf(tests), by = {};
  for (const a of attempts) if (a.student_id === me.id && a.state.item && a.state.answers?.[a.state.item]?.path) (by[a.state.item] ||= []).push({ ...a, fb: fbs.find(f => f.attempt_id === a.id && f.released) });
  return { themes, by };
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const SELF = { good: 'Foi boa', improve: 'Preciso melhorar' };

export function Drills({ me, sub: [modId, itemId] }) {
  const s = useAsync(load(me), []);
  return html`<${Wait} s=${s}>${({ themes, by }) => {
    const t = themes.find(x => x.mod.id === modId), n = t ? t.items.findIndex(x => x.item.id === itemId) : -1;
    return n >= 0 ? html`<${Question} t=${t} n=${n} answers=${by[itemId] || []} me=${me} reload=${s.reload} />` : t ? html`<${Theme} t=${t} by=${by} />` : html`<${Themes} themes=${themes} by=${by} />`;
  }}<//>`;
}

function Themes({ themes, by }) {
  return html`<div class="page-head"><div><h1>Exercícios</h1><p class="sub">Perguntas de entrevista do Speaking<span class="hide-s">, como na prova</span>: ouça e responda em 45 segundos</p></div></div>
    ${!themes.length ? html`<p class="empty">Nenhum exercício ainda.</p>` : html`<div class="themes">${themes.map(({ mod, items }) => {
      const done = items.filter(x => by[x.item.id]).length;
      return html`<a class="card theme" href=${'#/exercicios/' + mod.id}><h2>${mod.title}</h2><p class="muted">${done ? `${done} de ${items.length} respondidas` : plural(items.length, 'pergunta', 'perguntas')}</p>
        <span class="bar" aria-hidden="true"><i style=${`width:${done / items.length * 100}%`}></i></span></a>`; })}</div>`}`;
}

const Status = ({ a }) => html`<span class=${'tag ' + (a.fb ? 'ok' : a.status === 'submitted' ? 'todo' : 'off')}>${a.fb ? 'Corrigida' : a.status === 'submitted' ? 'Enviada' : 'Salva'}</span>`;
const Back = ({ to, children }) => html`<button class="link" onClick=${() => go(to)}><${Icon} n="back" size=${18} /> ${children}</button>`;

function Theme({ t: { mod, items }, by }) {
  const left = items.find(x => !by[x.item.id]) || items[0], done = items.filter(x => by[x.item.id]).length;
  return html`<${Back} to="/exercicios">Exercícios<//>
    <div class="page-head"><div><h1>${mod.title}</h1><p class="sub">${done} de ${items.length} respondidas</p></div><div class="row"><button class="btn primary" onClick=${() => go(`/treino/${mod.id}/${left.item.id}`)}><${Icon} n="mic" size=${18} /> ${done && done < items.length ? 'Continuar treino' : 'Treinar'}</button></div></div>
    <ul class="list card drill-list">${items.map(({ item }, i) => { const mine = by[item.id], last = mine?.[0];
      return html`<li key=${item.id}><a class="row-link" href=${`#/${last ? 'exercicios' : 'treino'}/${mod.id}/${item.id}`}><span class="grow"><b>Pergunta ${i + 1}</b>
          <span class="muted">${last ? `${plural(mine.length, 'resposta', 'respostas')} • ${day(last.started_at)}` : 'Ainda não respondida'}</span></span>
        ${last?.state.self && html`<span class=${'self ' + last.state.self}>${last.state.self === 'good' && html`<${Icon} n="check" size=${15} />`} ${SELF[last.state.self]}</span>`}
        ${last ? html`<${Status} a=${mine.find(a => a.fb) || mine.find(a => a.status === 'submitted') || last} />` : html`<span class="go-on">Responder</span>`}</a></li>`; })}</ul>`;
}

function Question({ t: { test, mod, items }, n, answers, reload }) {
  const { item } = items[n], next = items[n + 1];
  return html`<${Back} to=${'/exercicios/' + mod.id}>${mod.title}<//>
    <div class="page-head"><div><h1>Pergunta ${n + 1}</h1></div><div class="row"><button class="btn" onClick=${() => go(`/treino/${mod.id}/${item.id}`)}><${Icon} n="mic" size=${18} /> ${answers.length ? 'Responder de novo' : 'Responder'}</button>
      ${next && html`<button class="btn primary" onClick=${() => go(`/treino/${mod.id}/${next.item.id}`)}>Próxima pergunta</button>`}</div></div>
    ${answers.length ? html`<div class="card asked"><p>${item.q}</p><${Player} load=${() => db.mediaUrl(test.id, item.audio)} label="Ouvir a pergunta" /></div>
      <h2>Minhas respostas</h2>${answers.map(a => html`<${Answer} key=${a.id} a=${a} onChange=${reload} />`)}` : html`<p class="empty">Você ainda não respondeu. O texto da pergunta aparece aqui depois da primeira resposta, como na prova.</p>`}`;
}

// Uma resposta gravada: ouvir, se avaliar e, se quiser, enviar para o professor.
function Answer({ a, onChange }) {
  const [st, setSt] = useState(a.state), [sent, setSent] = useState(a.status === 'submitted'), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false), [err, setErr] = useState('');
  const act = async (f, then) => { setBusy(true); setErr(''); try { await f(); then(); onChange?.(); } catch (e) { console.error(e); setErr('Não salvou. Confira a internet e tente de novo.'); } setBusy(false); };
  const rate = v => { const x = { ...st, self: st.self === v ? null : v }; act(() => db.saveState(a.id, x), () => setSt(x)); };
  return html`<section class="card answer"><header><span class="muted">${when(a.started_at)}</span><${Status} a=${{ ...a, status: sent ? 'submitted' : a.status }} /></header>
    <${Player} load=${() => db.recordingUrl(st.answers[st.item].path)} label="Ouvir minha resposta" />
    ${sent ? st.self && html`<p class="muted">Sua avaliação: <b>${SELF[st.self]}</b></p>` : html`<div class="rate" role="group" aria-label="Sua avaliação"><span>O que você achou da sua resposta?</span>${Object.entries(SELF).map(([k, n]) => html`<button class=${st.self === k ? 'on ' + k : ''} aria-pressed=${st.self === k} disabled=${busy} onClick=${() => rate(k)}>${k === 'good' && html`<${Icon} n="check" size=${16} />`} ${n}</button>`)}</div>`}
    ${a.fb ? html`<a class="btn small" href=${'#/resultado/' + a.id}>Ver correção</a>` : sent ? html`<p class="muted">Enviada. A nota e os comentários aparecem aqui quando o professor liberar.</p>`
      : ask ? html`<div class="row"><span class="muted">Depois de enviar, sua avaliação não muda mais.</span><button class="btn small" disabled=${busy} onClick=${() => setAsk(false)}>Cancelar</button><button class="btn small primary" disabled=${busy} onClick=${() => act(() => db.submit(a.id, st), () => setSent(true))}>Enviar agora</button></div>`
      : html`<button class="btn small" disabled=${busy} onClick=${() => setAsk(true)}>Enviar para correção</button>`}
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}</section>`;
}

// ───────── Treino em tela cheia, igual à prova ─────────
export function Train({ me, modId, itemId }) {
  const s = useAsync(async () => themesOf(await db.tests()).find(x => x.mod.id === modId), [modId]);
  return html`<${Wait} s=${s}>${t => t?.items.some(x => x.item.id === itemId) ? html`<${Session} key=${modId} me=${me} t=${t} itemId=${itemId} />` : html`<main class="gate"><p>Esta pergunta não existe mais.</p><a class="btn" href="#/exercicios">Exercícios</a></main>`}<//>`;
}

function Session({ me, t: { test, mod, items }, itemId }) {
  const n = items.findIndex(x => x.item.id === itemId), page = items[n], { item } = page, next = items[n + 1];
  const [on, setOn] = useState(false), [take, setTake] = useState(0), [got, setGot] = useState(null), [ready, setReady] = useState(null), [err, setErr] = useState(false);
  const mic = useRef(null), rec = useRef(null), alive = useRef(true), unsaved = useRef(false);
  const shelf = useMemo(() => makeShelf(name => db.mediaUrl(test.id, name)), []);
  const fetchSound = async () => { setReady(null); const failed = await shelf.fill([item.audio]); setReady(!failed); if (!failed) shelf.fill(items.slice(n + 1).map(x => x.item.audio)); };   // esta pergunta primeiro, depois as próximas
  useEffect(() => {
    fetchSound(); const warn = e => { if (unsaved.current) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => { alive.current = false; removeEventListener('beforeunload', warn); shelf.close(); rest(); mic.current?.getTracks().forEach(x => x.stop()); };
  }, []);
  useEffect(() => { setGot(null); setErr(false); }, [itemId]);

  // Cada passo que deu certo fica guardado em r: tentar de novo continua de onde parou, sem duplicar.
  const save = async r => {
    setErr(false); unsaved.current = true;
    try {
      r.id ||= await db.start(test.id, 'speaking', { item: r.item, answers: {} });
      r.path ||= await db.putRecording({ id: r.id, student_id: me.id }, r.item, r.blob);
      const state = { item: r.item, self: null, answers: { [r.item]: { path: r.path } } };
      await db.saveState(r.id, state); unsaved.current = false;
      if (alive.current) setGot({ ...r, a: { id: r.id, state, status: 'in_progress', started_at: new Date().toISOString() } });
    } catch (e) { console.error(e); if (alive.current) setErr(true); }
  };
  const onBlob = blob => { if (!alive.current) return; const r = { item: item.id, blob }; setGot(r); save(r); };
  const again = () => { setGot(null); setTake(take + 1); };
  const mine = got?.item === item.id ? got : null;

  const body = !on ? html`<div class="center-card"><p class="kicker">${mod.title} · ${n + 1} / ${items.length}</p><h1>Take an Interview</h1><p class="lead">${item.seconds} seconds to answer</p>
      <ul class="rules"><li>You will hear the question only once. Recording starts as soon as it ends.</li><li>No time for preparation will be provided.</li></ul>
      ${ready == null ? html`<p role="status">Loading the recording…</p>` : !ready && html`<p class="notice bad" role="alert">The recording did not load. Check your connection and try again.</p><button class="btn" onClick=${fetchSound}>Try again</button>`}
      <${MicCheck} mic=${mic} off=${!ready} label="Start" onReady=${() => { wake(); setOn(true); }} /></div>`
    : !mine ? html`<${Speak} key=${item.id + take} page=${page} pages=${items} shelf=${shelf} stream=${mic.current} rec=${rec} onPlay=${() => {}} onBlob=${onBlob} onNext=${() => {}} />`
    : html`<div class="solo drill-done"><h1>Pergunta ${n + 1}</h1><div class="card asked"><p>${item.q}</p><${Player} load=${() => shelf.get(item.audio)} label="Ouvir a pergunta" /></div>
        ${mine.a ? html`<${Answer} key=${mine.a.id} a=${mine.a} />` : err ? html`<div class="notice bad" role="alert"><p>Sua resposta ainda não foi salva. Confira a internet e deixe esta aba aberta.</p><button class="btn" onClick=${() => save(mine)}>Tentar de novo</button></div>` : html`<p role="status" class="muted">Salvando sua resposta…</p>`}</div>`;
  const stuck = mine && !mine.a;
  return html`<div class="exam speaking"><header class="exam-bar"><div class="exam-id"><strong>Speaking</strong><span>${mod.title}</span></div><span class="clock idle">${n + 1} / ${items.length}</span>
      <div class="exam-end"><button class="link light" disabled=${stuck && !err} onClick=${() => go('/exercicios/' + mod.id)}>${mine ? 'Sair' : 'Exit'}</button></div></header>
    <main class="exam-main">${body}</main>
    ${mine && html`<footer class="exam-foot"><div class="foot-nav"><button class="btn" disabled=${stuck} onClick=${again}>Responder de novo</button>
      ${next ? html`<button class="btn primary" disabled=${stuck} onClick=${() => go(`/treino/${mod.id}/${next.item.id}`)}>Próxima pergunta</button>` : html`<button class="btn primary" disabled=${stuck} onClick=${() => go('/exercicios/' + mod.id)}>Terminar</button>`}</div></footer>`}</div>`;
}
