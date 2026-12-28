import { html, useState, useEffect, useRef, useMemo, Icon, Rich, SECTIONS, go, guard, mmss, words, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { units, answered, askSeconds } from './score.js';
import { beep, openMic, record, meter, wake, rest, play, makeShelf } from './audio.js';

// ───────── Páginas de um módulo ─────────
function pagesOf(mod) {
  return mod.blocks.flatMap(block => {
    const ask = block.items?.length ? block.items.map(item => ({ block, item })) : [{ block }];
    return block.audio ? [{ block, listen: true }, ...ask] : ask;   // o áudio do bloco toca antes das perguntas
  });
}
const audiosOf = mod => [...new Set(mod.blocks.flatMap(b => [b.audio, ...(b.items || []).map(i => i.audio)]).filter(Boolean))];
const isInterview = b => /interview/i.test(b.title);      // na entrevista a gravação começa sem bipe
const DIRECTIONS = {
  reading: ['You can use Next and Back to move between questions within this module.', 'You will not be able to return to this module once you leave it.'],
  listening: ['Each recording starts by itself. The answer choices appear when it ends.', 'The clock shows how much time you have for each question. When it runs out, the test moves on.', 'You will not be able to return to previous questions.'],
  writing: ['The clock shows how much time you have to complete this task.', 'Your text is saved as you type.'],
  speaking: ['You will hear each sentence only once. Repeat it after the beep.', 'No time for preparation will be provided.'],
  interview: ['You will hear each question only once. Recording starts as soon as it ends.', 'No time for preparation will be provided.'],
};

// Salva em fila, sempre a versão mais nova, com cópia local caso a internet caia.
function makeSaver(id, onStatus) {
  const ls = 'attempt-' + id; let latest = null, running = null, timer;
  const loop = async () => {
    while (latest) {
      const s = latest; latest = null;
      try { await db.saveState(id, s); onStatus('saved'); }
      catch (e) { console.error(e); latest ||= s; onStatus('offline'); await new Promise(r => setTimeout(r, 4000)); }
    }
    running = null;
  };
  return {
    save(state) {
      latest = structuredClone({ ...state, at: Date.now() });
      try { localStorage.setItem(ls, JSON.stringify(latest)); } catch { }
      clearTimeout(timer); timer = setTimeout(() => { running ||= loop(); }, 500);
    },
    flush() { clearTimeout(timer); if (latest) running ||= loop(); return running; },
    async end(state) { clearTimeout(timer); latest = null; await running; await db.submit(id, { ...structuredClone(state), at: Date.now() }); localStorage.removeItem(ls); },
  };
}
export const freshState = () => ({ m: 0, p: 0, phase: 'intro', endsAt: null, answers: {}, plays: {} });

export function Exam({ id }) {
  const s = useAsync(async () => {
    const attempt = await db.attempt(id), test = await db.test(attempt.test_id);
    return { attempt, test };
  }, [id]);
  useEffect(() => { if (s.data?.attempt.status === 'submitted') go('/resultado/' + id); }, [s.data]);
  return html`<${Wait} s=${s}>${({ attempt, test }) => attempt.status === 'submitted' ? null : html`<${Runner} attempt=${attempt} test=${test} />`}<//>`;
}

function Runner({ attempt, test }) {
  const section = test.content.sections.find(x => x.type === attempt.section);
  const S = useRef(null), [, bump] = useState(0), [net, setNet] = useState('saved'), [err, setErr] = useState(null);
  const saver = useMemo(() => makeSaver(attempt.id, setNet), []);
  const mic = useRef(null), rec = useRef(null), uploads = useRef(new Map()), ending = useRef(false), gone = useRef(false), [asking, setAsking] = useState(false);
  const [touched, setTouched] = useState(false);          // o navegador só toca som depois de um clique

  if (!S.current) {
    let st = attempt.state;
    try { const l = JSON.parse(localStorage.getItem('attempt-' + attempt.id)); if (l?.at > (st.at || 0)) st = l; } catch { }
    S.current = { ...freshState(), ...structuredClone(st) };
    if (S.current.phase === 'sending') S.current.phase = 'run';
  }
  const st = S.current;
  const set = fn => { fn(st); saver.save(st); bump(n => n + 1); };
  const answer = (key, v) => set(s => { s.answers[key] = v; });

  const mod = section.modules[st.m], pages = useMemo(() => pagesOf(mod), [mod]), page = pages[Math.min(st.p, pages.length - 1)];
  const listening = section.type === 'listening', speaking = section.type === 'speaking';
  const needsTap = !touched && st.phase === 'run' && (speaking || listening);
  const last = st.p >= pages.length - 1, isLastModule = st.m >= section.modules.length - 1;

  // As gravações do módulo são baixadas inteiras antes de liberar o Start; as dos próximos módulos vêm em seguida.
  const shelf = useMemo(() => makeShelf(name => db.mediaUrl(test.id, name)), []);
  const sounds = useMemo(() => listening || speaking ? audiosOf(mod) : [], [mod]);
  const [load, setLoad] = useState({}), loading = load.mod !== mod ? { n: 0 } : load, loaded = !sounds.length || !!loading.end;
  const fetchSounds = async () => {
    setLoad({ mod, n: 0 });
    const failed = await shelf.fill(sounds, n => setLoad(l => l.mod === mod ? { ...l, n } : l));
    setLoad(l => l.mod === mod ? { ...l, end: true, failed } : l);
    if (!failed) shelf.fill(section.modules.slice(st.m + 1).flatMap(audiosOf));
  };
  useEffect(() => { if (sounds.length) fetchSounds(); }, [mod]);
  useEffect(() => () => { shelf.close(); rest(); }, []);
  const touch = () => { if (listening || speaking) wake(); setTouched(true); };

  const start = () => { touch(); set(s => { s.phase = 'run'; s.p = 0; s.endsAt = listening ? null : Date.now() + mod.minutes * 60000; }); scrollTo(0, 0); };
  const move = d => { if (!gone.current) set(s => { s.p = Math.max(0, Math.min(pages.length - 1, s.p + d)); if (listening) s.endsAt = null; }); scrollTo(0, 0); };
  const next = () => last ? finish() : move(1);

  // Listening: o relógio é de cada pergunta e só começa quando o áudio termina. As alternativas também esperam o áudio.
  const own = listening && (page.listen ? page.block.audio : page.item?.audio), at = st.m + '.' + st.p;
  const [heard, setHeard] = useState({}), now = heard.at === at ? heard : {}, open = !own || !!now.done;
  const arm = () => { if (!gone.current && S.current.phase === 'run' && !S.current.endsAt) set(s => { s.endsAt = Date.now() + askSeconds(page.block) * 1000; }); };
  const onAudio = state => {
    if (state === 'done' || state === 'blocked') setHeard(h => ({ at, done: state === 'done' || (h.at === at && h.done), free: true }));
    if (!page.item) return;
    if (state === 'on' && st.endsAt) set(s => { s.endsAt = null; });       // só quando o professor permite ouvir de novo
    if (state === 'done') arm();
  };
  useEffect(() => { if (listening && st.phase === 'run' && !needsTap && page.item && !own) arm(); }, [at, st.phase, needsTap]);

  async function finish() {
    if (ending.current || gone.current) return;
    ending.current = true; setErr(null); setAsking(false);
    const r = rec.current;
    if (!isLastModule) {
      set(s => { s.m++; s.p = 0; s.phase = 'intro'; s.endsAt = null; });
      ending.current = false; scrollTo(0, 0); return;
    }
    set(s => { s.phase = 'sending'; });
    try {
      await r?.done;
      await Promise.all([...uploads.current.values()].map(u => u.go()));
      await saver.end(st);
      go('/resultado/' + attempt.id);
    } catch (e) { console.error(e); setErr(e); } finally { ending.current = false; }
  }
  // Sair no meio descarta o módulo: ele recomeça do zero. Os módulos já terminados continuam valendo.
  const inModule = id => mod.blocks.some(b => b.id === id || b.items?.some(i => i.id === id));
  async function leave() {
    gone.current = true;
    set(s => {
      for (const k of Object.keys(s.answers)) if (inModule(k)) delete s.answers[k];
      for (const a of audiosOf(mod)) delete s.plays[a];
      s.phase = 'intro'; s.p = 0; s.endsAt = null;
    });
    await Promise.race([saver.flush(), new Promise(r => setTimeout(r, 3000))]);
    go('/');
  }
  const timeUp = useRef(); timeUp.current = listening ? next : finish;

  useEffect(() => {
    const t = setInterval(() => { if (S.current.phase === 'run' && S.current.endsAt && Date.now() >= S.current.endsAt) timeUp.current(); }, 250);
    const hide = () => saver.flush();
    const warn = e => { if ([...uploads.current.values()].some(u => !u.ok)) e.preventDefault(); };
    guard.leave = () => {
      if (S.current.phase !== 'run' || gone.current || location.hash.endsWith(attempt.id)) return false;
      go('/prova/' + attempt.id); setAsking(true); return true;
    };
    document.addEventListener('visibilitychange', hide); addEventListener('beforeunload', warn);
    return () => { guard.leave = null; clearInterval(t); saver.flush(); document.removeEventListener('visibilitychange', hide); removeEventListener('beforeunload', warn); mic.current?.getTracks().forEach(t => t.stop()); };
  }, []);

  // Envia a gravação em segundo plano; se falhar, tenta de novo na entrega.
  const upload = (item, blob) => {
    const dropped = () => gone.current && inModule(item);
    if (dropped()) return;
    const u = { ok: false, run: null, go() {
      if (u.ok) return; return u.run ||= db.putRecording(attempt, item, blob)
        .then(path => { u.ok = true; if (!dropped()) answer(item, { path }); }).finally(() => { u.run = null; });
    } };
    uploads.current.set(item, u); u.go().catch(e => console.error(e));
  };

  const us = useMemo(() => units(section).filter(u => u.m === st.m), [st.m]);
  const missing = us.filter(u => !answered(u, st.answers)).length;
  const shell = (body, foot, cls = '') => html`<div class=${'exam ' + cls}>
    <header class="exam-bar">
      <div class="exam-id"><strong>${SECTIONS[section.type].name}</strong><span>${section.modules.length > 1 ? mod.title : test.title}</span></div>
      ${listening ? (st.phase === 'run' && st.endsAt ? html`<${Clock} endsAt=${st.endsAt} total=${askSeconds(page.block)} low=${5} />` : html`<span class="clock idle">${st.phase === 'run' ? mmss(askSeconds(page.block)) : ''}</span>`)
        : st.phase === 'run' ? html`<${Clock} endsAt=${st.endsAt} total=${mod.minutes * 60} />` : html`<span class="clock idle">${mod.minutes}:00</span>`}
      <div class="exam-end">${net === 'offline' ? html`<span class="net" role="status">Offline. Answers kept on this device.</span>` : null}
        ${st.phase !== 'sending' && html`<button class="link light" onClick=${() => st.phase === 'run' ? setAsking(true) : go('/')}>Exit</button>`}</div>
    </header>
    ${asking && st.phase === 'run' && html`<${Leave} onStay=${() => setAsking(false)} onLeave=${leave} />`}
    <main class="exam-main">${body}</main>
    ${foot && html`<footer class="exam-foot">${foot}</footer>`}
  </div>`;

  if (st.phase === 'sending') return shell(html`<div class="center-card"><h1>${err ? 'Your answers were not sent yet' : 'Sending your answers…'}</h1>
    <p>${err ? 'Check your connection. Nothing is lost: keep this tab open and try again.' : 'Keep this tab open for a moment.'}</p>
    ${err && html`<button class="btn primary" onClick=${finish}>Try again</button>`}</div>`);

  const secs = listening ? [...new Set(mod.blocks.map(askSeconds))].sort((a, b) => a - b) : [];
  if (st.phase === 'intro' || needsTap) return shell(html`<div class="center-card">
    <p class="kicker">${section.modules.length > 1 ? `Part ${st.m + 1} of ${section.modules.length}` : test.title}</p>
    <h1>${SECTIONS[section.type].name}: ${mod.title}</h1>
    <p class="lead">${listening ? '' : `${mod.minutes} minutes · `}${us.length} ${us.length === 1 ? 'question' : 'questions'}${listening ? ` · ${secs.join(' or ')} seconds for each` : ''}</p>
    <ul class="rules">${DIRECTIONS[speaking && mod.blocks.every(isInterview) ? 'interview' : section.type].map(d => html`<li>${d}</li>`)}</ul>
    ${!loaded ? html`<p role="status">Loading the recordings… ${loading.n} of ${sounds.length}</p>` : loading.failed ? html`<p class="notice bad" role="alert">Some recordings did not load. Check your connection and try again.</p>
      <button class="btn" onClick=${fetchSounds}>Try again</button>` : null}
    ${speaking ? html`<${MicCheck} mic=${mic} off=${!loaded} label=${needsTap ? 'Continue' : 'Start'} onReady=${needsTap ? touch : start} />`
      : html`<button class="btn primary big" disabled=${!loaded} onClick=${needsTap ? touch : start}>${needsTap ? 'Continue' : 'Start'}</button>`}
    <p class="muted">${needsTap ? (st.endsAt ? 'The clock kept running while the page was closed.' : 'Recordings that already played will not play again.') : listening ? 'The first recording starts when you press Start.' : 'The clock starts when you press Start.'}</p>
  </div>`);

  if (speaking) return shell(html`<${Speak} key=${mod.id + st.p} page=${page} pages=${pages} shelf=${shelf} stream=${mic.current} rec=${rec} played=${page.item && st.plays[page.item.audio]}
    onPlay=${name => set(s => { s.plays[name] = 1; })}
    onBlob=${blob => upload(page.item.id, blob)} onNext=${next} />`, null, 'speaking');

  const free = !listening;
  const foot = html`
    ${free && pages.length > 1 ? html`<${Strip} pages=${pages} st=${st} us=${us} go=${i => move(i - st.p)} />` : html`<span class="muted">${page.item ? `Question ${us.find(u => u.id === page.item.id).n} of ${us.length}` : ''}</span>`}
    <div class="foot-nav">
      ${free && pages.length > 1 && html`<button class="btn" disabled=${st.p === 0} onClick=${() => move(-1)}>Back</button>`}
      ${last ? html`<${Finish} missing=${listening ? 0 : missing} off=${!!own && !now.free} label=${isLastModule ? 'Finish section' : 'Finish module'} onDo=${finish} />`
        : html`<button class="btn primary" disabled=${!!own && !now.free} onClick=${next}>Next</button>`}
    </div>`;
  return shell(html`<${Page} page=${page} shelf=${shelf} st=${st} set=${set} answer=${answer} us=${us} onNext=${next} onAudio=${onAudio} open=${open} max=${test.content.settings?.maxPlays || 1} />`, foot, section.type);
}

function Leave({ onStay, onLeave }) {
  const d = useRef(), [busy, setBusy] = useState(false);
  useEffect(() => { d.current.showModal(); }, []);
  return html`<dialog ref=${d} class="leave" aria-labelledby="leave-t" onClose=${onStay}><h2 id="leave-t">Leave this module?</h2>
    <p>If you leave now, nothing you have done in this module will be saved. You will have to start it again from the beginning.</p>
    <div class="row"><button class="btn primary" autofocus disabled=${busy} onClick=${() => d.current.close()}>Keep working</button>
      <button class="btn danger" disabled=${busy} onClick=${() => { setBusy(true); onLeave(); }}>Leave without saving</button></div></dialog>`;
}

function Clock({ endsAt, total, low = 60 }) {
  const left = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)), [s, set] = useState(left);
  useEffect(() => { set(left()); const t = setInterval(() => set(left()), 250); return () => clearInterval(t); }, [endsAt]);
  return html`<div class=${'clock' + (s <= low ? ' low' : '')} role="timer" aria-label="Time remaining">
    <span>${mmss(s)}</span><i style=${{ transform: `scaleX(${Math.min(1, s / total)})` }}></i>
    <span class="sr" role="status">${low === 60 && s <= 60 && s > 55 ? 'One minute left' : ''}</span></div>`;
}

function Strip({ pages, st, us, go }) {
  const nav = useRef();                                   // no celular a faixa rola para o lado: deixa a questão atual no meio
  useEffect(() => { const n = nav.current, b = n.querySelector('.on'); if (b) n.scrollLeft = b.offsetLeft - n.offsetLeft - (n.clientWidth - b.offsetWidth) / 2; }, [st.p, st.m]);
  return html`<nav ref=${nav} class="strip" aria-label="Questions">${pages.map((p, i) => {
    const mine = us.filter(u => p.item ? u.id === p.item.id : u.block === p.block), done = mine.length && mine.every(u => answered(u, st.answers));
    const label = mine.length > 1 ? `${mine[0].n}–${mine.at(-1).n}` : mine[0]?.n;
    return html`<button class=${(i === st.p ? 'on ' : '') + (done ? 'done' : '')} aria-current=${i === st.p ? 'step' : null} aria-label=${`Question ${label}${done ? ', answered' : ''}`} onClick=${() => go(i)}>${label}</button>`;
  })}</nav>`;
}

function Finish({ missing, label, onDo, off }) {
  const [ask, setAsk] = useState(false);
  if (ask) return html`<span class="ask" role="alert">${missing} unanswered. Finish anyway?</span>
    <button class="btn" onClick=${() => setAsk(false)}>Keep working</button><button class="btn primary" onClick=${onDo}>Finish</button>`;
  return html`<button class="btn primary" disabled=${off} onClick=${() => missing ? setAsk(true) : onDo()}>${label}</button>`;
}

// ───────── Leitura, escuta e escrita ─────────
function Page({ page, shelf, st, set, answer, us, onNext, onAudio, open, max }) {
  const { block: b, item, listen } = page, a = st.answers;
  const once = (name, auto) => html`<${Once} key=${name} load=${() => shelf.get(name)} plays=${st.plays[name] || 0} max=${max}
    onPlay=${() => set(s => { s.plays[name] = (s.plays[name] || 0) + 1; })} onEnd=${auto} onState=${onAudio} />`;

  if (listen) return html`<div class="listen-stage" key=${b.id}><h1>${b.title}</h1>${once(b.audio, max === 1 ? onNext : null)}
    <p class="muted">${max === 1 ? 'The questions appear when the recording ends.' : 'Press Next when you are ready for the questions.'}</p></div>`;

  if (b.kind === 'cloze') return html`<div class="sheet"><h1>${b.title}</h1><p class="muted">Type one letter in each space.</p>
    <${Cloze} key=${b.id} block=${b} value=${a[b.id]} onChange=${v => answer(b.id, v)} first=${us.find(u => u.block === b).n} /></div>`;

  if (b.kind === 'mc') {
    const q = html`<div class="question" key=${item.id}>
      ${item.audio && html`<h1 class="q-title">${b.title}</h1>${once(item.audio)}`}
      ${!open ? html`<p class="muted">The answer choices appear when the recording ends.</p>` : html`${item.q && html`<div class="q-text"><${Rich} text=${item.q} /></div>`}
      <div class="options" role="radiogroup" aria-label="Answer choices">${item.options.map((o, i) => html`<label class=${a[item.id] === i ? 'on' : ''}>
        <input type="radio" name=${item.id} checked=${a[item.id] === i} onChange=${() => answer(item.id, i)} /><b>${'ABCD'[i]}</b><span>${o}</span></label>`)}</div>`}
      ${b.audio && max > 1 && once(b.audio)}
    </div>`;
    return b.text ? html`<div class="split"><article class="passage" key=${b.id}><h1>${b.title}</h1><${Rich} text=${b.text} /></article>${q}</div>` : html`<div class="solo">${q}</div>`;
  }

  if (b.kind === 'sentence') return html`<div class="solo"><h1 class="q-title">${b.title}</h1><p class="muted">Drag the blocks into the spaces, or click a block to send it to the next one.</p>
    <${Sentence} key=${item.id} item=${item} value=${a[item.id]} onChange=${v => answer(item.id, v)} /></div>`;

  if (b.kind === 'email') return html`<div class="split"><article class="passage"><h1>${b.title}</h1><${Rich} text=${b.text} /><p><strong>${b.task}</strong></p>
      <ul>${b.bullets.map(x => html`<li>${x}</li>`)}</ul><p>Write as much as you can and in complete sentences.</p></article>
    <div class="compose"><dl><dt>To</dt><dd>${b.to}</dd><dt>Subject</dt><dd>${b.subject}</dd></dl><${Writer} value=${a[b.id]} onChange=${v => answer(b.id, v)} label="Your email" /></div></div>`;

  if (b.kind === 'discussion') return html`<div class="split"><article class="passage"><h1>${b.title}</h1><${Rich} text=${b.text} />
      <ul>${b.bullets.map(x => html`<li>${x}</li>`)}</ul>${b.posts.map((p, i) => html`<${Post} p=${p} lead=${!i} />`)}</article>
    <div class="compose"><${Writer} value=${a[b.id]} onChange=${v => answer(b.id, v)} min=${b.minWords} label="Your response" /></div></div>`;
  return null;
}
const Post = ({ p, lead }) => html`<section class=${'post' + (lead ? ' lead-post' : '')}><b>${p.name}</b><${Rich} text=${p.text} /></section>`;

function Writer({ value = '', onChange, min, label }) {
  const n = words(value);
  return html`<textarea aria-label=${label} placeholder=${label} spellcheck="false" autocorrect="off" autocapitalize="sentences" value=${value} onInput=${e => onChange(e.target.value)}></textarea>
    <p class="count">${n} ${n === 1 ? 'word' : 'words'}${min ? html` <span class=${n >= min ? 'ok' : ''}>of at least ${min}</span>` : ''}</p>`;
}

// Áudio que toca sozinho e respeita o limite de vezes, como na prova.
function Once({ load, plays, max, onPlay, onEnd, onState }) {
  const bar = useRef(), stop = useRef(), leave = useRef(), [s, set] = useState(plays < max ? 'wait' : 'done');
  const run = () => {
    let counted = false; set('wait');
    stop.current = play(load, {
      onStart: () => { set('on'); if (!counted) { counted = true; onPlay(); } },
      onTime: x => { if (bar.current) bar.current.style.transform = `scaleX(${x})`; },
      onEnd: () => { set('done'); if (onEnd) leave.current = setTimeout(onEnd, 700); },
      onFail: () => set('blocked'),
    });
  };
  useEffect(() => { if (plays < max) run(); return () => { clearTimeout(leave.current); stop.current?.(); }; }, []);
  useEffect(() => { onState?.(s); }, [s]);
  const left = max - plays;
  return html`<div class=${'once ' + s}>
    <${Icon} n="sound" size=${26} /><div class="track"><i ref=${bar}></i></div>
    <span role="status">${{ wait: 'Starting…', on: 'Playing', done: 'Recording finished', blocked: 'The recording did not start' }[s]}</span>
    ${s === 'blocked' ? html`<button class="btn small" onClick=${run}>Play</button>`
      : s === 'done' && left > 0 ? html`<button class="btn small" onClick=${run}>Play again (${left} left)</button>`
      : s === 'done' && onEnd && plays ? html`<button class="btn small" onClick=${onEnd}>Go to questions</button>` : null}</div>`;
}

// ───────── Completar letras dentro do texto ─────────
export function Cloze({ block, value, onChange, first }) {
  const root = useRef(), parts = block.text.split(/(\S*\{\d+\})/); let w = -1;
  const sizes = [...block.text.matchAll(/\{(\d+)\}/g)].map(m => +m[1]);
  const val = sizes.map((n, i) => Array.from({ length: n }, (_, j) => value?.[i]?.[j] || ''));
  const cells = () => [...root.current.querySelectorAll('input')];
  const at = (i, j) => sizes.slice(0, i).reduce((a, b) => a + b, 0) + j;
  const focus = k => { const c = cells()[k]; if (c) { c.focus(); c.select(); } };
  const type = (i, j, text) => {
    const v = val.map(r => [...r]), letters = [...text.replace(/[^\p{L}'’-]/gu, '')];
    if (!letters.length) v[i][j] = '';
    letters.forEach((c, x) => { if (j + x < sizes[i]) v[i][j + x] = c; });
    onChange(v);
    if (letters.length) focus(at(i, Math.min(j + letters.length - 1, sizes[i] - 1)) + 1);
  };
  const keys = (e, i, j) => {
    const k = at(i, j);
    if (e.key === 'Backspace' && !val[i][j]) { e.preventDefault(); if (j > 0) { const v = val.map(r => [...r]); v[i][j - 1] = ''; onChange(v); } focus(k - 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); focus(k - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); focus(k + 1); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); focus(at(i + 1, 0)); }
  };
  return html`<p class="cloze" ref=${root}>${parts.map(p => {
    const m = p.match(/^(.*)\{(\d+)\}$/); if (!m) return p.split(/(^\s+|\s+$)/).map(t => t && !t.trim() ? html`<span class="gap">${t}</span>` : t);   // espaço maior só ao lado das lacunas
    const i = ++w;
    return html`<span class=${'blank' + (val[i].every(Boolean) ? ' full' : '')} role="group" aria-label=${`Word ${first + i}, starts with ${m[1]}`}>${m[1]}${val[i].map((c, j) => html`<input value=${c}
      aria-label=${`letter ${j + 1} of ${sizes[i]}`} autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" inputmode="text"
      onFocus=${e => e.target.select()} onKeyDown=${e => keys(e, i, j)}
      onInput=${e => { const t = e.target.value; const extra = t.length > 1 && c && t.startsWith(c) ? t.slice(c.length) : t; type(i, j, extra); e.target.value = extra ? [...extra][0] : ''; }} />`)}</span>`;
  })}</p>`;
}

// ───────── Ordenar a frase arrastando blocos ─────────
export function Sentence({ item, value, onChange }) {
  const size = (item.template.match(/_/g) || []).length;
  const slots = Array.from({ length: size }, (_, i) => value?.[i] ?? null);
  const root = useRef(), [drag, setDrag] = useState(null), d = useRef(null);
  const hit = e => document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.slot != null && root.current.contains(x))?.dataset.slot;

  const place = (w, to) => {                       // to: índice do espaço, ou null para devolver
    const v = [...slots], from = v.indexOf(w);
    if (from >= 0) v[from] = null;
    if (to != null) { const old = v[to]; v[to] = w; if (old != null && from >= 0) v[from] = old; }
    onChange(v);
  };
  const down = (e, w) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); d.current = { w, x: e.clientX, y: e.clientY, moved: false }; };
  const move = e => {
    const c = d.current; if (!c) return;
    const dx = e.clientX - c.x, dy = e.clientY - c.y;
    if (!c.moved && Math.hypot(dx, dy) < 5) return;
    c.moved = true; setDrag({ w: c.w, dx, dy, over: hit(e) });
  };
  const up = (e, cancel) => {
    const c = d.current; if (!c) return; d.current = null; setDrag(null);
    if (!c.moved || cancel) return;
    const to = hit(e); skip.current = true; setTimeout(() => { skip.current = false; });
    place(c.w, to == null ? null : +to);
  };
  const skip = useRef(false);                      // o clique que vem depois de arrastar não conta
  const click = w => { if (skip.current) return; if (slots.includes(w)) place(w, null); else { const free = slots.indexOf(null); if (free >= 0) place(w, free); } };

  const chip = w => html`<button type="button" key=${'w' + w} class=${'chip' + (drag?.w === w ? ' dragging' : '')} style=${drag?.w === w ? { transform: `translate(${drag.dx}px,${drag.dy}px)` } : null}
    onPointerDown=${e => down(e, w)} onPointerMove=${move} onPointerUp=${e => up(e)} onPointerCancel=${e => up(e, true)} onClick=${() => click(w)}>${item.words[w]}</button>`;
  let s = -1;
  return html`<div class="sentence" ref=${root}>
    <div class="talk"><span class="who">A</span><p>${item.a}</p></div>
    <div class="talk reply"><span class="who">B</span><div class="line">${item.template.split(/(_)/).map(p => {
      if (p !== '_') return p.trim() && html`<span class=${/^[.?!,]/.test(p.trim()) ? 'punct' : ''}>${p.trim()}</span>`;
      const i = ++s;
      return html`<span class=${'slot' + (drag?.over === String(i) ? ' over' : '') + (slots[i] != null ? ' filled' : '')} data-slot=${i}>${slots[i] != null ? chip(slots[i]) : html`<span class="sr">empty space ${i + 1}</span>`}</span>`;
    })}</div></div>
    <div class="bank" aria-label="Word blocks">${item.words.map((_, w) => slots.includes(w) ? html`<span class="chip ghost" key=${'g' + w} aria-hidden="true">${item.words[w]}</span>` : chip(w))}</div>
    ${slots.some(x => x != null) && html`<button class="link" onClick=${() => onChange(slots.map(() => null))}>Clear</button>`}
  </div>`;
}

// ───────── Speaking ─────────
function Level({ stream }) {
  const el = useRef();
  useEffect(() => stream ? meter(stream, v => el.current?.style.setProperty('--level', v)) : undefined, [stream]);
  return html`<div class="level" ref=${el} aria-hidden="true"><i></i></div>`;
}

export function MicCheck({ mic, label, onReady, off }) {
  const [s, set] = useState(mic.current?.active ? 'ok' : 'ask');
  const ask = async () => { set('wait'); try { mic.current = await openMic(); set('ok'); } catch (e) { console.error(e); set('denied'); } };
  if (s === 'ok') return html`<div class="mic-check"><p><${Icon} n="mic" /> Say something. The bar should move.</p><${Level} stream=${mic.current} />
    <button class="btn primary big" disabled=${off} onClick=${onReady}>${label}</button></div>`;
  return html`<div class="mic-check">${s === 'denied' && html`<p class="notice bad">The microphone is blocked. Allow it in the browser’s address bar, then try again.</p>`}
    ${s === 'wait' && html`<p role="status">Allow the microphone when the browser asks.</p>`}
    <button class="btn primary big" disabled=${s === 'wait'} onClick=${ask}><${Icon} n="mic" /> ${s === 'denied' ? 'Try again' : 'Turn on microphone'}</button></div>`;
}

export function Speak({ page, pages, shelf, stream, rec, played, onPlay, onBlob, onNext }) {
  const { block, item, listen } = page, [stage, setStage] = useState('listen'), [left, setLeft] = useState(item?.seconds || 0);
  const stopRef = useRef(() => {}), replay = useRef(() => {});
  const asks = pages.filter(p => p.item && p.block === block), n = asks.indexOf(page) + 1;

  useEffect(() => {
    let alive = true, timer, recorder, resolveDone, hush;
    const playPrompt = async () => {
      setStage('listen');
      const name = item ? item.audio : block.audio;
      try {
        if (name && !played) {                        // a frase ou pergunta toca uma vez só, mesmo se a página for recarregada
          await new Promise((ok, no) => { hush = play(() => shelf.get(name), { onStart: () => item && onPlay(name), onEnd: ok, onFail: () => no(new Error('audio')) }); });
        }
      } catch (e) { if (alive) { console.error(e); setStage('blocked'); } return; }
      if (!alive) return;
      if (listen) { timer = setTimeout(onNext, 900); return; }
      if (!isInterview(block)) { await beep(); if (!alive) return; }
      recorder = record(stream);
      rec.current = { done: new Promise(r => { resolveDone = r; }) };
      const end = Date.now() + item.seconds * 1000;
      setStage('record');
      timer = setInterval(() => { const s = Math.max(0, (end - Date.now()) / 1000); setLeft(s); if (s <= 0) stop(true); }, 100);
    };
    let stopping = false;
    const stop = async advance => {
      if (stopping || !recorder) return; stopping = true; clearInterval(timer);
      if (alive) setStage('saved');
      const blob = await recorder.stop(); onBlob(blob); resolveDone(); rec.current = null;
      if (advance && alive) timer = setTimeout(onNext, 600);
    };
    stopRef.current = () => stop(true); replay.current = playPrompt;
    playPrompt();
    return () => { alive = false; clearTimeout(timer); clearInterval(timer); hush?.(); stop(false); };
  }, []);

  return html`<div class=${'speak-stage ' + stage}>
    <h1>${block.title}</h1>
    ${listen ? html`<div class="scene"><${Rich} text=${block.text} /></div>` : html`<p class="muted">Question ${n} of ${asks.length}</p>`}
    <div class="orb"><${Icon} n=${stage === 'record' ? 'mic' : stage === 'saved' ? 'check' : 'sound'} size=${44} />
      ${stage === 'record' && html`<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="47" pathLength="1" style=${{ strokeDashoffset: 1 - left / item.seconds }} /></svg>`}</div>
    <p class="stage-label" role="status">${{ listen: 'Listen', record: 'Speak now', saved: 'Recorded', blocked: 'The recording did not start' }[stage]}</p>
    ${stage === 'record' && html`<p class="left">${Math.ceil(left)}s</p><${Level} stream=${stream} /><button class="btn" onClick=${() => stopRef.current()}>I’m done</button>`}
    ${stage === 'blocked' && html`<button class="btn primary" onClick=${() => replay.current()}>Play</button>`}
  </div>`;
}
