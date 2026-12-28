import { html, useState, useEffect, useRef, Icon, SECTIONS, go, uid, useAsync, Wait, Player } from './ui.js';
import { db } from './db.js';
import { parseCloze, formatCloze, parseSentence, formatSentence, askSeconds } from './score.js';

// O rascunho do editor guarda a resposta junto da pergunta; ao salvar, texto e gabarito se separam.
const mk = {
  cloze: () => ({ id: uid(), kind: 'cloze', title: 'Fill in the missing letters in the paragraph', raw: '' }),
  mc: () => ({ id: uid(), kind: 'mc', title: '', text: '', items: [mkItem.mc()] }),
  sentence: () => ({ id: uid(), kind: 'sentence', title: 'Make an appropriate sentence', items: [mkItem.sentence()] }),
  email: () => ({ id: uid(), kind: 'email', title: 'Write an Email', text: '', task: '', bullets: ['', '', ''], to: '', subject: '' }),
  discussion: () => ({ id: uid(), kind: 'discussion', title: 'Write for an Academic Discussion', text: '', bullets: ['Express and support your opinion.', 'Make a contribution to the discussion in your own words.'], minWords: 100, posts: [{ name: 'Professor', text: '' }, { name: '', text: '' }, { name: '', text: '' }] }),
  speak: (title = '', n = 1, seconds = 10) => ({ id: uid(), kind: 'speak', title, text: '', items: Array.from({ length: n }, () => ({ ...mkItem.speak(), seconds })) }),
};
const mkItem = {
  mc: () => ({ id: uid(), q: '', options: ['', '', '', ''], answer: null }),
  sentence: () => ({ id: uid(), a: '', raw: '', extra: '', words: [] }),
  speak: () => ({ id: uid(), seconds: 10 }),
};
const KINDS = {
  reading: { cloze: 'Completar letras', mc: 'Texto com perguntas' }, listening: { mc: 'Áudio com perguntas' },
  writing: { sentence: 'Ordenar a frase', email: 'E-mail', discussion: 'Discussão' }, speaking: { speak: 'Áudio e gravação' },
};
const mod = (title, minutes, blocks) => ({ id: uid(), title, minutes, blocks });
const blank = () => ({ title: 'Novo simulado', settings: { maxPlays: 1 }, sections: [
  { type: 'reading', modules: [mod('Module 1', 12, [mk.cloze(), mk.mc()]), mod('Module 2', 12, [mk.cloze(), mk.mc()])] },
  { type: 'listening', modules: [mod('Module 1', 15, [mk.mc()]), mod('Module 2', 14, [mk.mc()])] },
  { type: 'writing', modules: [mod('Build a Sentence', 6, [mk.sentence()]), mod('Write an Email', 7, [mk.email()]), mod('Write for an Academic Discussion', 10, [mk.discussion()])] },
  { type: 'speaking', modules: [mod('Listen and Repeat', 3, [mk.speak('Listen and Repeat', 7, 10)]), mod('Take an Interview', 5, [mk.speak('Take an Interview', 4, 45)])] },
] });

function toDraft(test, keys) {
  const d = { title: test.title, ...structuredClone(test.content) };
  for (const s of d.sections) for (const m of s.modules) for (const b of m.blocks) {
    const k = keys[s.type] || {};
    if (b.kind === 'cloze') b.raw = formatCloze(b.text, k[b.id]);
    if (b.kind === 'mc') b.items.forEach(i => { i.answer = k[i.id] ?? null; });
    if (b.kind === 'sentence') b.items.forEach(i => Object.assign(i, formatSentence(i.template, k[i.id], i.words)));
  }
  return d;
}
function fromDraft(draft) {
  const { title, ...content } = structuredClone(draft), keys = {};
  for (const s of content.sections) {
    const k = keys[s.type] = {};
    for (const m of s.modules) for (const b of m.blocks) {
      if (b.kind === 'cloze') { const r = parseCloze(b.raw || ''); b.text = r.text; if (r.key.every(w => !/^\?+$/.test(w))) k[b.id] = r.key; delete b.raw; }
      if (b.kind === 'mc') b.items.forEach(i => { if (i.answer != null) k[i.id] = i.answer; delete i.answer; });
      if (b.kind === 'sentence') b.items.forEach(i => { const r = parseSentence(i.raw || '', i.extra || '', i.words); i.template = r.template; i.words = r.words; if (r.key.length) k[i.id] = r.key; delete i.raw; delete i.extra; });
      if (b.bullets) b.bullets = b.bullets.filter(x => x.trim());
    }
  }
  return { title: title.trim() || 'Simulado sem nome', content, keys };
}
// O que falta para o aluno conseguir fazer a seção. Avisa, mas não impede de salvar.
function problems(sec) {
  const out = []; let noKey = 0;
  sec.modules.forEach(m => { if (!m.blocks.length) out.push(`${m.title}: sem exercícios.`); m.blocks.forEach((b, i) => {
    const at = `${m.title}, exercício ${i + 1}`;
    if (b.kind === 'cloze' && !/\[[^\]]+\]/.test(b.raw || '')) out.push(`${at}: nenhuma palavra com letras entre colchetes.`);
    if (b.kind === 'mc') b.items.forEach((q, n) => { if (q.options.some(o => !o.trim())) out.push(`${at}: pergunta ${n + 1} tem alternativa vazia.`); if (!q.q.trim() && !q.audio) out.push(`${at}: pergunta ${n + 1} sem enunciado nem áudio.`); if (q.answer == null) noKey++; });
    if (b.kind === 'sentence') b.items.forEach((q, n) => { if (!/\[[^\]]+\]/.test(q.raw || '')) out.push(`${at}: frase ${n + 1} sem blocos entre colchetes.`); });
    if (b.kind === 'speak') b.items.forEach((q, n) => { if (!q.audio) out.push(`${at}: pergunta ${n + 1} sem áudio.`); });
    if ((b.kind === 'email' || b.kind === 'discussion') && !b.text.trim()) out.push(`${at}: falta o enunciado.`);
  }); });
  return { out, noKey };
}

export function Editor({ id }) {
  const s = useAsync(async () => id === 'novo' ? blank() : toDraft(await db.test(id), await db.keys(id)), []);
  return html`<${Wait} s=${s}>${d => html`<${Form} id=${id === 'novo' ? null : id} init=${d} />`}<//>`;
}

function Form({ id: first, init }) {
  const D = useRef(init).current, [, bump] = useState(0), [id, setId] = useState(first), [tab, setTab] = useState(init.sections[0].type), [st, setSt] = useState('');
  const dirty = useRef(false), idRef = useRef(first);
  const edit = fn => { fn(D); dirty.current = true; setSt(''); bump(n => n + 1); };
  const save = async () => {
    setSt('Salvando…');
    try { const { title, content, keys } = fromDraft(D); const x = await db.saveTest({ id: idRef.current, title, content }, keys); dirty.current = false;
      // guarda a ordem embaralhada que foi salva, para não mudar no próximo salvar
      content.sections.forEach((s, a) => s.modules.forEach((m, b) => m.blocks.forEach((bl, c) => { if (bl.kind === 'sentence') bl.items.forEach((i, d) => { D.sections[a].modules[b].blocks[c].items[d].words = i.words; }); })));
      idRef.current = x; setId(x); history.replaceState(null, '', '#/simulado/' + x); setSt('Salvo'); return x; }
    catch (e) { console.error(e); setSt('Não salvou. ' + (e.message || '')); throw e; }
  };
  useEffect(() => { const f = e => { if (dirty.current) e.preventDefault(); }; addEventListener('beforeunload', f); return () => removeEventListener('beforeunload', f); }, []);
  const leave = () => { if (!dirty.current || confirm('Sair sem salvar as mudanças?')) go('/simulados'); };
  // Envia o áudio na hora; se o simulado ainda não existe, salva antes para ter onde guardar.
  const upload = async file => {
    const tid = idRef.current || await save();
    const name = `${uid()}-${file.name.normalize('NFD').replace(/[^\w.-]+/g, '_')}`;
    await db.putMedia(tid, name, file); return name;
  };
  const sec = D.sections.find(x => x.type === tab), pr = problems(sec), c = { edit, upload, testId: () => idRef.current, drill: D.kind === 'exercise' };
  return html`<div class="page editor">
    <button class="link" onClick=${leave}><${Icon} n="back" size=${18} /> Simulados</button>
    <div class="head-row"><label class="field title"><span>Nome do simulado</span><input value=${D.title} onInput=${e => edit(d => { d.title = e.target.value; })} /></label>
      <label class="field"><span>Quantas vezes cada áudio toca</span><select value=${D.settings.maxPlays} onChange=${e => edit(d => { d.settings.maxPlays = +e.target.value; })}><option value="1">1 vez, como na prova</option><option value="2">2 vezes</option><option value="3">3 vezes</option></select></label></div>
    <nav class="tabs">${D.sections.map(x => html`<button aria-current=${x.type === tab ? 'page' : null} onClick=${() => setTab(x.type)}>${SECTIONS[x.type].name}</button>`)}</nav>
    ${sec.modules.map((m, mi) => html`<section class="mod" key=${m.id}><div class="mod-head"><label class="field"><span>Parte</span><input value=${m.title} onInput=${e => edit(() => { m.title = e.target.value; })} /></label>
        ${tab !== 'listening' && html`<label class="field short"><span>Minutos</span><input type="number" min="1" max="120" value=${m.minutes} onInput=${e => edit(() => { m.minutes = Math.max(1, +e.target.value || 1); })} /></label>`}
        ${sec.modules.length > 1 && html`<${Del} what="parte" onDo=${() => edit(() => { sec.modules.splice(mi, 1); })} />`}</div>
      ${m.blocks.map((b, i) => html`<div class="block edit" key=${b.id}><div class="block-head"><h3>${i + 1}. ${KINDS[tab][b.kind]}</h3><div class="row">
          <button class="icon-btn" disabled=${!i} aria-label="Mover para cima" onClick=${() => edit(() => { m.blocks.splice(i - 1, 0, m.blocks.splice(i, 1)[0]); })}><${Icon} n="up" /></button>
          <button class="icon-btn" disabled=${i === m.blocks.length - 1} aria-label="Mover para baixo" onClick=${() => edit(() => { m.blocks.splice(i + 1, 0, m.blocks.splice(i, 1)[0]); })}><${Icon} n="down" /></button>
          <${Del} what="exercício" onDo=${() => edit(() => { m.blocks.splice(i, 1); })} /></div></div><${BlockForm} b=${b} sec=${tab} c=${c} /></div>`)}
      <div class="row add">${Object.entries(KINDS[tab]).map(([k, n]) => html`<button class="btn small" onClick=${() => edit(() => { m.blocks.push(mk[k]()); })}><${Icon} n="plus" size=${16} /> ${n}</button>`)}</div></section>`)}
    <button class="link" onClick=${() => edit(() => { sec.modules.push(mod(`Module ${sec.modules.length + 1}`, 10, [])); })}><${Icon} n="plus" size=${16} /> Adicionar parte em ${SECTIONS[tab].name}</button>
    ${(pr.out.length > 0 || pr.noKey > 0) && html`<div class="notice"><b>Antes de liberar ${SECTIONS[tab].name}</b><ul>${pr.out.map(p => html`<li>${p}</li>`)}${pr.noKey > 0 && html`<li>${pr.noKey} ${pr.noKey === 1 ? 'pergunta está' : 'perguntas estão'} sem gabarito. Você pode marcar certo ou errado na correção.</li>`}</ul></div>`}
    <div class="release"><span role="status">${st || (dirty.current ? 'Mudanças não salvas' : id ? 'Tudo salvo' : 'Ainda não salvo')}</span><button class="btn primary" onClick=${() => save().catch(() => {})}>Salvar</button></div>
  </div>`;
}

function Del({ what, onDo }) {
  const [ask, setAsk] = useState(false);
  return ask ? html`<button class="btn small" onClick=${() => setAsk(false)}>Manter</button><button class="btn small danger" onClick=${onDo}>Remover ${what}</button>` : html`<button class="icon-btn" aria-label=${`Remover ${what}`} onClick=${() => setAsk(true)}><${Icon} n="x" /></button>`;
}
const In = ({ label, v, on, rows, ph, cls = '' }) => html`<label class=${'field ' + cls}><span>${label}</span>${rows ? html`<textarea rows=${rows} value=${v || ''} placeholder=${ph} onInput=${e => on(e.target.value)}></textarea>` : html`<input value=${v || ''} placeholder=${ph} onInput=${e => on(e.target.value)} />`}</label>`;

function AudioField({ o, c, label = 'Áudio' }) {
  const [st, setSt] = useState(''), [over, setOver] = useState(false);
  const take = async f => { if (!f) return; if (!/^audio\/|^video\/mp4/.test(f.type)) return setSt('Esse arquivo não é de áudio.'); setSt('Enviando…'); try { const n = await c.upload(f); c.edit(() => { o.audio = n; }); setSt(''); } catch (e) { console.error(e); setSt('Não enviou. Tente de novo.'); } };
  return html`<div class=${'audio-field' + (over ? ' over' : '')} onDragOver=${e => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)} onDrop=${e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }}>
    <span>${label}</span>${o.audio && html`<${Player} key=${o.audio} load=${() => db.mediaUrl(c.testId(), o.audio)} />`}
    <label class="btn small">${o.audio ? 'Trocar' : 'Escolher arquivo'}<input class="sr" type="file" accept="audio/*" onChange=${e => { take(e.target.files[0]); e.target.value = ''; }} /></label>
    ${o.audio ? html`<button class="link" onClick=${() => c.edit(() => { delete o.audio; })}>Tirar</button>` : html`<span class="muted">ou arraste para cá</span>`}${st && html`<span role="status">${st}</span>`}</div>`;
}

function BlockForm({ b, sec, c }) {
  const set = (k, o = b) => v => c.edit(() => { o[k] = v; });
  const items = (body, label, make) => html`<ol class="q-list">${b.items.map((q, i) => html`<li key=${q.id}><div class="q-head"><b>${label} ${i + 1}</b>${b.items.length > 1 && html`<${Del} what=${label.toLowerCase()} onDo=${() => c.edit(() => { b.items.splice(i, 1); })} />`}</div>${body(q)}</li>`)}</ol>
    <button class="link" onClick=${() => c.edit(() => { const n = make(); if (b.items.at(-1)?.seconds) n.seconds = b.items.at(-1).seconds; b.items.push(n); })}><${Icon} n="plus" size=${16} /> Adicionar ${label.toLowerCase()}</button>`;

  if (b.kind === 'cloze') return html`<${In} label="Texto completo, com as letras que o aluno vai digitar entre colchetes" v=${b.raw} on=${set('raw')} rows="7" ph="Early civilizations developed sophis[ticated] social struc[tures]." />`;
  if (b.kind === 'mc') return html`<${In} label="Título" v=${b.title} on=${set('title')} ph=${sec === 'listening' ? 'Listen to a conversation' : 'Read an email'} />
    ${sec === 'listening' ? html`<${AudioField} o=${b} c=${c} label="Áudio do exercício (conversa, anúncio ou aula)" />
      <label class="field short"><span>Segundos por pergunta</span><input type="number" min="5" max="300" value=${askSeconds(b)} onChange=${e => c.edit(() => { b.seconds = Math.max(5, +e.target.value || 20); })} /></label>` : html`<${In} label="Texto (deixe uma linha em branco entre parágrafos)" v=${b.text} on=${set('text')} rows="7" />`}
    ${items(q => html`${sec === 'listening' && !b.audio && html`<${AudioField} o=${q} c=${c} label="Áudio da pergunta" />`}<${In} label="Pergunta" v=${q.q} on=${set('q', q)} rows="2" />
      <div class="opts" role="radiogroup" aria-label="Alternativas. Marque a correta.">${q.options.map((o, i) => html`<div class=${q.answer === i ? 'on' : ''}><label title="Marcar como certa"><input type="radio" name=${'k' + q.id} checked=${q.answer === i} onChange=${() => c.edit(() => { q.answer = i; })} /><b>${'ABCD'[i]}</b></label><input aria-label=${`Alternativa ${'ABCD'[i]}`} value=${o} onInput=${e => c.edit(() => { q.options[i] = e.target.value; })} /></div>`)}</div>
      <p class="muted">${q.answer == null ? 'Clique na letra da alternativa certa para definir o gabarito.' : html`Gabarito: ${'ABCD'[q.answer]}. <button class="link" onClick=${() => c.edit(() => { q.answer = null; })}>Tirar gabarito</button>`}</p>`, 'Pergunta', mkItem.mc)}`;
  if (b.kind === 'sentence') return items(q => html`<${In} label="Fala da pessoa A" v=${q.a} on=${set('a', q)} ph="Why are you asking about the new restaurant?" />
      <${In} label="Resposta certa, com cada bloco entre colchetes" v=${q.raw} on=${set('raw', q)} ph="My [friend] [Jenna] [is wondering] [when] [it] [is going] [to open]." />
      <${In} label="Blocos extras que não entram na frase, separados por /" v=${q.extra} on=${set('extra', q)} ph="she" />`, 'Frase', mkItem.sentence);
  if (b.kind === 'speak') return html`<${In} label="Título" v=${b.title} on=${set('title')} /><${In} label="Situação" v=${b.text} on=${set('text')} rows="2" /><${AudioField} o=${b} c=${c} label="Áudio de abertura" />
    ${items(q => html`${c.drill && html`<${In} label="Pergunta (o aluno só lê depois de responder)" v=${q.q} on=${set('q', q)} rows="2" />`}<div class="row"><${AudioField} o=${q} c=${c} /><label class="field short"><span>Segundos para falar</span><input type="number" min="3" max="180" value=${q.seconds} onInput=${e => c.edit(() => { q.seconds = Math.max(3, +e.target.value || 3); })} /></label></div>`, 'Pergunta', mkItem.speak)}`;
  const bullets = html`<${In} label="O que o aluno deve fazer (um item por linha)" v=${b.bullets.join('\n')} on=${v => c.edit(() => { b.bullets = v.split('\n'); })} rows="3" />`;
  if (b.kind === 'email') return html`<${In} label="Situação" v=${b.text} on=${set('text')} rows="4" /><${In} label="Instrução" v=${b.task} on=${set('task')} ph="Write an email to Maria. In your email, do the following." />${bullets}
    <div class="two"><${In} label="Para" v=${b.to} on=${set('to')} /><${In} label="Assunto" v=${b.subject} on=${set('subject')} /></div>`;
  return html`<${In} label="Instrução" v=${b.text} on=${set('text')} rows="2" ph="Your professor is teaching a class on sociology. Write a post responding to the professor’s question." />${bullets}
    ${b.posts.map((p, i) => html`<div class="post-form"><${In} label=${i ? `Nome do colega ${i}` : 'Quem pergunta'} v=${p.name} on=${set('name', p)} /><${In} label=${i ? 'Opinião' : 'Pergunta do professor'} v=${p.text} on=${set('text', p)} rows="3" /></div>`)}
    <label class="field short"><span>Mínimo de palavras</span><input type="number" min="0" value=${b.minWords || 0} onInput=${e => c.edit(() => { b.minWords = +e.target.value || 0; })} /></label>`;
}
