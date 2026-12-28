import { html, useState, useEffect, useRef, Icon, Rich, SECTIONS, go, when, words, useAsync, Wait, Player } from './ui.js';
import { db } from './db.js';
import { units, isOpen, check, tally, diff, isDrill } from './score.js';
import { SELF } from './drill.js';

// Mesma tela para o aluno (leitura) e para o professor (correção).
export function Review({ id, teacher, onTab }) {
  const s = useAsync(async () => {
    const attempt = await db.attempt(id);
    const [test, keys, fb, people] = await Promise.all([db.test(attempt.test_id), db.keys(attempt.test_id), db.feedback(id), teacher ? db.people() : []]);
    return { attempt, test, answerKey: keys[attempt.section] || {}, fb, student: people.find(p => p.id === attempt.student_id) };
  }, [id]);
  useEffect(() => { if (s.data && isDrill(s.data.test)) onTab?.('exercicios'); return () => onTab?.(null); }, [s.data]);
  return html`<${Wait} s=${s}>${d => html`<${Body} ...${d} teacher=${teacher} key=${id} />`}<//>`;
}

const EMPTY = { marks: {}, scores: {}, comments: {}, corrected: {}, overall: '' };

function Body({ attempt, test, answerKey, fb, student, teacher }) {
  const [data, setData] = useState({ ...EMPTY, ...fb.data }), [released, setReleased] = useState(fb.released), [status, setStatus] = useState('');
  const timer = useRef(), latest = useRef(null), chain = useRef(Promise.resolve());
  const drill = isDrill(test), whole = test.content.sections.find(x => x.type === attempt.section), theme = drill && whole.modules.find(m => m.blocks.some(b => b.items.some(i => i.id === attempt.state.item)));
  // Exercício: a tentativa tem uma pergunta só, então a tela mostra só ela.
  const nth = theme && theme.blocks.flatMap(b => b.items).findIndex(i => i.id === attempt.state.item) + 1;
  const section = !drill ? whole : { ...whole, modules: theme ? [{ ...theme, blocks: theme.blocks.map(b => ({ ...b, items: b.items.filter(i => i.id === attempt.state.item) })).filter(b => b.items.length) }] : [] }, answers = attempt.state.answers || {};
  const persist = (d, rel) => { latest.current = null; clearTimeout(timer.current); setStatus('Salvando…');
    return chain.current = chain.current.catch(() => {}).then(() => db.saveFeedback(attempt.id, d, rel)).then(() => { setStatus('Salvo'); return true; }, e => { console.error(e); latest.current = [d, rel]; setStatus('Não salvou. Confira a internet.'); return false; }); };
  const edit = (group, id, v) => {
    const d = { ...data }; if (id) { d[group] = { ...d[group] }; if (v == null || v === '') delete d[group][id]; else d[group][id] = v; } else d[group] = v;
    setData(d); setStatus('…'); latest.current = [d, released]; clearTimeout(timer.current); timer.current = setTimeout(() => persist(d, released), 700);
  };
  useEffect(() => () => { if (latest.current) persist(...latest.current); }, []);
  const release = async v => { if (await persist(data, v)) { setReleased(v); setStatus(''); } };

  const show = teacher || released, view = show ? data : EMPTY, us = units(section), t = tally(section, answers, answerKey, view);
  const ctx = { teacher, answers, key: answerKey, data: view, edit, test, nth };
  return html`<div class="page review">
    <button class="link" onClick=${() => go(teacher ? '/correcoes' + (drill ? '/exercicios' : '') : drill ? `/exercicios/${theme?.id}/${attempt.state.item}` : '/')}><${Icon} n="back" size=${18} /> ${teacher ? 'Correções' : drill ? `Pergunta ${nth}` : 'Meus simulados'}</button>
    <header class="review-head">
      <div><h1>${drill ? `${theme?.title}, pergunta ${nth}` : SECTIONS[section.type].name}</h1><p class="muted">${test.title}${student ? ` · ${student.name}` : ''} · entregue em ${when(attempt.submitted_at)}</p>${attempt.state.self && html`<p class="muted">Autoavaliação: <b>${SELF[attempt.state.self]}</b></p>`}</div>
      <div class="marks">
        ${t.total > 0 && html`<div><b>${t.right}<small>/${t.graded || t.total}</small></b><span>${t.graded < t.total ? `${t.total - t.graded} sem gabarito ainda` : 'acertos'}</span></div>`}
        ${t.open > 0 && html`<div><b>${t.openAvg == null ? '–' : t.openAvg.toFixed(1)}<small>/5</small></b><span>${t.openGraded < t.open ? `${t.openGraded} de ${t.open} com nota` : drill ? 'nota' : 'média das notas'}</span></div>`}
      </div>
    </header>
    ${!teacher && !released && html`<p class="notice">${t.total ? 'Esta é a correção automática pelo gabarito. ' : ''}Os comentários e as notas do professor aparecem aqui quando ele liberar a correção.</p>`}
    ${teacher && drill ? null : teacher ? html`<label class="field overall"><span>Comentário geral</span><textarea rows="3" value=${data.overall} onInput=${e => edit('overall', null, e.target.value)} placeholder="O que foi bem e no que focar na próxima"></textarea></label>`
      : view.overall && html`<section class="comment big"><b>Comentário do professor</b><${Rich} text=${view.overall} /></section>`}
    ${section.modules.map((mod, m) => html`<section class="mod">${!drill && html`<h2>${mod.title}</h2>`}${mod.blocks.map(b => html`<${Block} b=${b} us=${us.filter(u => u.m === m && u.block === b)} c=${ctx} />`)}</section>`)}
    ${teacher && html`<div class="release"><span role="status">${status || (released ? 'Correção liberada para o aluno' : 'Só você vê esta correção')}</span>
      ${released ? html`<button class="btn" onClick=${() => release(false)}>Voltar a esconder</button>` : html`<button class="btn primary" onClick=${() => release(true)}>Liberar correção para o aluno</button>`}</div>`}
  </div>`;
}

const Stamp = ({ ok }) => html`<span class=${'stamp ' + (ok == null ? 'none' : ok ? 'right' : 'wrong')} title=${ok == null ? 'Sem gabarito' : ok ? 'Certo' : 'Errado'}>${ok == null ? '?' : html`<${Icon} n=${ok ? 'check' : 'x'} size=${16} />`}<span class="sr">${ok == null ? 'sem gabarito' : ok ? 'certo' : 'errado'}</span></span>`;

function Judge({ u, c, label }) {
  const ok = check(u, c.answers, c.key, c.data.marks), manual = c.data.marks[u.id] != null;
  const set = v => c.edit('marks', u.id, c.data.marks[u.id] === v ? null : v);
  return html`<div class="judge" role="group" aria-label=${`Marcar ${label || `questão ${u.n}`}`}>
    <button class=${ok === true ? 'on right' : ''} aria-pressed=${ok === true} onClick=${() => set(true)}><${Icon} n="check" size=${16} /> Certo</button>
    <button class=${ok === false ? 'on wrong' : ''} aria-pressed=${ok === false} onClick=${() => set(false)}><${Icon} n="x" size=${16} /> Errado</button>
    <span class="muted">${manual ? 'marcado por você' : ok == null ? 'sem gabarito' : 'pelo gabarito'}</span></div>`;
}
function Score({ u, c }) {
  const v = c.data.scores[u.id];
  if (!c.teacher) return v == null ? null : html`<p class="score-given"><b>${v}</b>/5</p>`;
  return html`<div class="judge score" role="group" aria-label="Nota de 0 a 5"><span>Nota</span>${[0, 1, 2, 3, 4, 5].map(n => html`<button class=${v === n ? 'on' : ''} aria-pressed=${v === n} onClick=${() => c.edit('scores', u.id, v === n ? null : n)}>${n}</button>`)}</div>`;
}
function Comment({ id, c }) {
  const v = c.data.comments[id], [open, setOpen] = useState(!!v);
  if (!c.teacher) return v ? html`<div class="comment"><b>Professor</b><${Rich} text=${v} /></div>` : null;
  if (!open) return html`<button class="link" onClick=${() => setOpen(true)}><${Icon} n="plus" size=${16} /> Comentar</button>`;
  return html`<label class="field"><span class="sr">Comentário</span><textarea rows="2" value=${v || ''} placeholder="Comentário para o aluno" onInput=${e => c.edit('comments', id, e.target.value)}></textarea></label>`;
}
const media = (c, name) => html`<${Player} load=${() => db.mediaUrl(c.test.id, name)} label="Ouvir o áudio" />`;

function Block({ b, us, c }) {
  const text = b.text && b.kind !== 'cloze';
  return html`<div class="block"><div class="block-head"><h3>${b.title}</h3>${b.audio && media(c, b.audio)}</div>
    ${text && html`<details><summary>${b.kind === 'speak' ? 'Ver a situação' : 'Ver o texto'}</summary><div class="passage-mini"><${Rich} text=${b.text} />${b.posts?.map(p => html`<p><strong>${p.name}:</strong> ${p.text}</p>`)}${b.bullets && html`<ul>${b.bullets.map(x => html`<li>${x}</li>`)}</ul>`}</div></details>`}
    ${b.kind === 'cloze' ? html`<${ClozeReview} b=${b} us=${us} c=${c} />` : us.map(u => html`<${Item} u=${u} c=${c} />`)}</div>`;
}

function ClozeReview({ b, us, c }) {
  const [sel, setSel] = useState(null); let i = -1;
  return html`<p class="cloze-done">${b.text.split(/(\S*\{\d+\})/).map(p => {
      const m = p.match(/^(.*)\{(\d+)\}$/); if (!m) return p;
      const u = us[++i], ok = check(u, c.answers, c.key, c.data.marks), got = (c.answers[b.id]?.[u.i] || []);
      const typed = Array.from({ length: +m[2] }, (_, j) => got[j] || '_').join(''), key = c.key[b.id]?.[u.i];
      const inner = html`${m[1]}<u>${typed}</u>${ok === false && key ? html` <ins>${m[1]}${key}</ins>` : ''}`, cls = 'word ' + (ok == null ? 'none' : ok ? 'right' : 'wrong');
      return c.teacher ? html`<button class=${cls + (sel === u.id ? ' sel' : '')} onClick=${() => setSel(sel === u.id ? null : u.id)}>${inner}</button>` : html`<span class=${cls}>${inner}</span>`;
    })}</p>
    ${c.teacher && (sel ? html`<${Judge} u=${us.find(u => u.id === sel)} c=${c} label="palavra selecionada" />` : html`<p class="muted">Clique em uma palavra para mudar a marcação dela.</p>`)}
    <${Comment} id=${b.id} c=${c} />`;
}

function Item({ u, c }) {
  const { item, block: b } = u, a = c.answers[u.id], k = c.key[u.id];
  if (isOpen(u)) return html`<div class="item">
    ${u.kind === 'speak' ? html`<div class="item-q"><b>${c.nth || u.n}</b><div>${item.q && html`<p class="q-said">${item.q}</p>`}<div class="row">${item.audio && media(c, item.audio)}
        ${a?.path ? html`<${Player} load=${() => db.recordingUrl(a.path)} label=${c.teacher ? 'Ouvir o aluno' : 'Ouvir minha gravação'} />` : html`<span class="muted">Sem gravação</span>`}</div></div></div>`
      : html`<${Text} u=${u} a=${a || ''} c=${c} />`}
    <${Score} u=${u} c=${c} /><${Comment} id=${u.id} c=${c} /></div>`;
  const ok = check(u, c.answers, c.key, c.data.marks);
  return html`<div class="item"><div class="item-q"><b>${u.n}</b><div>${item.q ? html`<${Rich} text=${item.q} />` : item.audio ? media(c, item.audio) : html`<p>${item.a}</p>`}</div><${Stamp} ok=${ok} /></div>
    ${u.kind === 'mc' ? html`<${Options} list=${item.options} a=${a} k=${k} teacher=${c.teacher} />`
      : html`<p class="built">${fill(item.template, (a || []).map(i => i == null ? null : item.words[i]))}</p>${ok === false && k && html`<p class="built key"><span class="sr">Resposta certa: </span>${fill(item.template, k)}</p>`}
        <details><summary>Ver todos os blocos</summary><p class="bits">${item.words.map(w => html`<span>${w}</span>`)}</p></details>`}
    ${c.teacher && html`<${Judge} u=${u} c=${c} />`}<${Comment} id=${u.id} c=${c} /></div>`;
}
// O aluno vê a resposta dele e a certa, e abre as outras opções se quiser. O professor já vê todas.
function Options({ list, a, k, teacher }) {
  const [all, setAll] = useState(false), full = teacher || k == null;
  return html`${!full && html`<button class="link reveal" aria-expanded=${all} onClick=${() => setAll(!all)}>${all ? 'Esconder as outras opções' : 'Ver todas as opções'}</button>`}
    <ol class="answers">${list.map((o, i) => (full || all || i === a || i === k) && html`<li key=${i} class=${(i === k ? 'key ' : '') + (i === a ? 'mine' : '')}>
      <b>${'ABCD'[i]}</b><span>${o}</span>${i === a && html`<em>${teacher ? 'aluno' : 'sua resposta'}</em>`}${i === k && html`<em>gabarito</em>`}</li>`)}</ol>${a == null && html`<p class="muted">Sem resposta</p>`}`;
}
const fill = (tpl, w) => { let i = -1; return tpl.replace(/_/g, () => w[++i] || '____').replace(/ ([.?!,])/g, '$1'); };

// Texto do aluno. O professor corrige direto em uma cópia e o aluno vê o que mudou.
function Text({ u, a, c }) {
  const fixed = c.data.corrected[u.id], [open, setOpen] = useState(fixed != null);
  const marked = fixed != null && fixed !== a;
  return html`<div class="essay"><p class="muted">${words(a)} palavras</p>
    ${marked ? html`<div class="diff">${diff(a, fixed).map(([op, t]) => op === '-' ? html`<del>${t}</del>` : op === '+' ? html`<ins>${t}</ins>` : t)}</div>` : html`<div class="diff">${a || html`<span class="muted">Sem resposta</span>`}</div>`}
    ${c.teacher && a && (open ? html`<label class="field"><span>Corrija no próprio texto. O aluno vê as mudanças marcadas.</span><textarea rows="8" value=${fixed ?? a} onInput=${e => c.edit('corrected', u.id, e.target.value === a ? null : e.target.value)}></textarea></label>`
      : html`<button class="link" onClick=${() => setOpen(true)}>Corrigir o texto</button>`)}</div>`;
}
