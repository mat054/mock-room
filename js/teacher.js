import { html, useState, useEffect, useLayoutEffect, useRef, Icon, SECTIONS, ROLES, go, when, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { tally, isDrill } from './score.js';
import { Drills, SELF } from './drill.js';

const DRILLS = { exercicios: ['Exercícios', Drills] };
export const tabsFor = me => me.role === 'student' ? { provas: ['Simulados', null], ...DRILLS }
  : me.role === 'admin' ? { provas: ['Fazer provas', null], ...DRILLS, correcoes: ['Correções', Grading], simulados: ['Simulados', Tests], pessoas: ['Pessoas', People] }
  : { correcoes: ['Correções', Grading], simulados: ['Simulados', Tests], ...DRILLS, alunos: ['Alunos', People] };

export function Teacher({ me, Home, tab, sub }) {
  const tabs = tabsFor(me), cur = tabs[tab] ? tab : Object.keys(tabs)[0], View = tabs[cur][1] || Home;
  return html`<div class="page"><${View} me=${me} sub=${sub} /></div>`;
}

// Menu de três pontinhos com ações simples. items: [{ label, onClick, danger }]
export function Menu({ label, items, icon = 'more', cls = 'dots', aria, head }) {
  const [open, setOpen] = useState(false), box = useRef(), first = useRef();
  const close = () => { setOpen(false); box.current.firstElementChild.focus(); };
  useLayoutEffect(() => {
    if (!open) return; first.current?.focus();
    const out = e => { if (!box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  return html`<div class="more" ref=${box} onKeyDown=${e => e.key === 'Escape' && open && close()}><button type="button" class=${cls} aria-label=${aria || `Mais opções: ${label}`} title=${aria || 'Mais opções'} aria-expanded=${open} onClick=${() => open ? close() : setOpen(true)}><${Icon} n=${icon} size=${icon === 'more' ? 20 : 16} /></button>
    ${open && html`<div class="menu">${head && html`<p class="menu-head">${head}</p>`}${items.map((it, i) => html`<button type="button" ref=${i ? null : first} class=${it.danger ? 'danger' : null} onClick=${() => { setOpen(false); it.onClick(); }}>${it.label}</button>`)}</div>`}</div>`;
}

// Só o administrador vê. O banco também recusa a remoção por qualquer outra pessoa (supabase/setup.sql).
// No computador, três pontinhos. No celular, a linha rola para o lado e mostra o botão (".swipe" no style.css); children é a linha.
export function RemoveAttempt({ a, label, onDone, children }) {
  const [view, setView] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''); // view: '' | 'menu' | 'ask'
  const box = useRef(), first = useRef(), swipe = useRef(), del = useRef();
  const close = () => { setView(''); setErr(''); del.current.focus({ preventScroll: true }); box.current.firstElementChild.focus(); }; // só um dos dois está na tela
  const ask = () => {
    const stop = e => { e.preventDefault(); e.stopPropagation(); }; // o segundo toque de um toque duplo não pode apagar nem abrir outra linha
    document.addEventListener('click', stop, true); setTimeout(() => document.removeEventListener('click', stop, true), 600);
    swipe.current.scrollLeft = 0; setView('ask');
  };
  useEffect(() => { // tocar fora, ou arrastar outra linha, fecha esta
    const out = e => { if (swipe.current.scrollLeft && !swipe.current.contains(e.target)) swipe.current.scrollLeft = 0; };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, []);
  const tap = e => { if (swipe.current.scrollLeft > 8) { e.preventDefault(); e.stopPropagation(); swipe.current.scrollLeft = 0; } }; // linha aberta: o toque só fecha
  useLayoutEffect(() => {
    if (view) first.current.focus();
    if (view !== 'menu') return;
    const out = e => { if (!box.current.contains(e.target)) setView(''); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [view]);
  const remove = async () => {
    setBusy(true); setErr(''); try { await db.removeAttempt(a); onDone(); } catch (x) { console.error(x); setErr('Não consegui remover. Confira a internet e tente de novo.'); setBusy(false); } };
  return html`<div class="swipe" ref=${swipe}><div class="swipe-row" onClickCapture=${tap}>${children}</div><button class="swipe-del" ref=${del} aria-label=${`Remover tentativa: ${label}`} disabled=${busy} onClick=${ask}><${Icon} n="trash" /><span>Remover</span></button></div>
    <div class="more" ref=${box} onKeyDown=${e => e.key === 'Escape' && view && close()}><button class="dots" aria-label=${`Mais opções: ${label}`} title="Mais opções" aria-expanded=${view === 'menu'} disabled=${busy} onClick=${() => view ? close() : setView('menu')}><${Icon} n="more" /></button>
      ${view === 'menu' && html`<div class="menu"><button ref=${first} class="danger" onClick=${ask}>Remover tentativa</button></div>`}</div>
    ${view === 'ask' && html`<div class="drop-ask"><span role="status">${err || 'Apaga as respostas, as gravações e a correção desta tentativa. Não dá para desfazer.'}</span>
      <button class="btn" ref=${first} disabled=${busy} onClick=${close}>Cancelar</button><button class="btn danger" disabled=${busy} onClick=${remove}>Remover tentativa</button></div>`}`;
}

// Pessoas no celular: arrastar a linha mostra os três pontinhos e a lixeira. No computador estes botões não aparecem.
function Swipe({ label, onDel, onMore, pick, children }) {
  const sw = useRef();
  useEffect(() => { // tocar fora, ou arrastar outra linha, fecha esta
    const out = e => { if (sw.current?.scrollLeft && !sw.current.contains(e.target)) sw.current.scrollLeft = 0; };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, []);
  const tap = e => { if (sw.current.scrollLeft > 8) { e.preventDefault(); e.stopPropagation(); sw.current.scrollLeft = 0; } }; // linha aberta: o toque só fecha
  const hit = f => () => { // o segundo toque de um toque duplo não pode cair no botão que aparece em seguida
    const stop = e => { e.preventDefault(); e.stopPropagation(); };
    document.addEventListener('click', stop, true); setTimeout(() => document.removeEventListener('click', stop, true), 600);
    sw.current.scrollLeft = 0; f();
  };
  return html`<div class="swipe p-swipe" ref=${sw}><div class="swipe-row" onClickCapture=${tap}>${children}</div>
    ${pick ? html`<label class="swipe-more" onChange=${() => { sw.current.scrollLeft = 0; }}><${Icon} n="more" />${pick}</label>` : onMore && html`<button type="button" class="swipe-more" aria-label=${`Mais opções: ${label}`} onClick=${hit(onMore)}><${Icon} n="more" /></button>`}
    ${onDel && html`<button type="button" class="swipe-del" aria-label=${`Remover: ${label}`} onClick=${hit(onDel)}><${Icon} n="trash" /></button>`}</div>`;
}

const opened = new Set(); // grupos abertos: continuam abertos ao voltar de uma correção
const Group = ({ id, name, avatar, count, rows, children }) => {
  const left = rows.filter(r => !r.fb?.released).length;
  return html`<details class="group" open=${opened.has(id)} onToggle=${e => e.currentTarget.open ? opened.add(id) : opened.delete(id)}>
    <summary>${avatar}<span class="grow"><b>${name}</b><span class="muted">${count}</span></span><span class=${'tag ' + (left ? 'todo' : 'ok')}>${left ? `${left} ${left > 1 ? 'pendentes' : 'pendente'}` : 'Tudo liberado'}</span></summary>${children}</details>`;
};
const groupBy = (rows, key) => [...rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) || []), r]), new Map())];
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const ORDER = Object.keys(SECTIONS);

function Grading({ me, sub }) {
  const drill = sub[0] === 'exercicios';
  const s = useAsync(async () => {
    const [attempts, tests, students, fbs] = await Promise.all([db.attempts(), db.tests(), db.people(), db.feedbacks()]);
    const keys = Object.fromEntries(await Promise.all(tests.map(async t => [t.id, await db.keys(t.id)])));
    const build = drill => { const rows = attempts.filter(a => a.status === 'submitted' && isDrill(tests.find(t => t.id === a.test_id)) === drill).map(a => {
      const test = tests.find(t => t.id === a.test_id), section = test?.content.sections.find(x => x.type === a.section), fb = fbs.find(f => f.attempt_id === a.id);
      const theme = drill && section?.modules.find(m => m.blocks.some(b => b.items.some(i => i.id === a.state.item))), n = theme && theme.blocks.flatMap(b => b.items).findIndex(i => i.id === a.state.item);
      if (drill && !theme) return {};                         // a pergunta foi apagada
      return { a, test, fb, n, group: drill ? theme : test, label: drill ? `Pergunta ${n + 1}` : SECTIONS[a.section].name, order: drill ? n : ORDER.indexOf(a.section), name: students.find(p => p.id === a.student_id)?.name || 'Aluno', t: section && tally(section, a.state.answers || {}, keys[a.test_id][a.section] || {}, fb?.data) };
    }).filter(r => r.t).sort((x, y) => (!!x.fb?.released - !!y.fb?.released) || (x.a.submitted_at < y.a.submitted_at ? 1 : -1));
    // A ordem acima decide a dos estudantes: primeiro quem tem algo pendente, depois a entrega mais recente.
    return groupBy(rows, r => r.a.student_id).map(([id, rows]) => ({ id, rows, name: rows[0].name, tests: groupBy(rows, r => r.group.id)
      .map(([tid, rows]) => ({ id: tid, title: rows[0].group.title, rows: rows.sort((x, y) => x.order - y.order || (x.a.submitted_at < y.a.submitted_at ? 1 : -1)) }))
      .sort((x, y) => x.title.localeCompare(y.title, 'pt-BR', { numeric: true })) })); };
    const lists = [build(false), build(true)];
    return { lists, left: lists.map(l => l.reduce((n, p) => n + p.rows.filter(r => !r.fb?.released).length, 0)) };
  }, []);
  const row = r => { const line = html`<a class="row-link" href=${'#/corrigir/' + r.a.id}><span class="grow"><b>${r.label}</b><span class="muted">${when(r.a.submitted_at)}${r.a.state.self ? ` • Autoavaliação: ${SELF[r.a.state.self].toLowerCase()}` : ''}</span></span>
      ${r.t.total ? html`<span class="score"><span class="pts"><b>${r.t.right}</b> / ${r.t.graded || r.t.total}</span></span>` : r.t.openAvg != null && html`<span class="score"><span class="pts"><b>${r.t.openAvg.toFixed(1)}</b> / 5</span></span>`}
      <span class=${'tag ' + (r.fb?.released ? 'ok' : 'todo')}>${r.fb?.released ? 'Liberada' : r.fb ? 'Em andamento' : 'Para corrigir'}</span></a>`;
    return html`<li key=${r.a.id} class="try">${me.role === 'admin' ? html`<${RemoveAttempt} a=${r.a} label=${`${r.name}, ${r.group.title}, ${r.label}`} onDone=${s.reload}>${line}<//>` : line}</li>`; };
  return html`<div class="page-head"><div><h1>Correções</h1><p class="sub">Revise o que foi entregue e libere as correções<span class="hide-s"> para os alunos</span></p></div></div><${Wait} s=${s}>${({ lists, left }) => { const people = lists[+drill]; return html`<nav class="seg" aria-label="O que corrigir">${['Simulados', 'Exercícios'].map((n, i) => html`<a href=${'#/correcoes' + (i ? '/exercicios' : '')} aria-current=${i === +drill ? 'page' : null}>${n}${left[i] > 0 && html`<span class="left-n">${left[i]}<span class="sr"> pendentes</span></span>`}</a>`)}</nav>
    ${!people.length ? html`<p class="empty">Nada para corrigir. ${drill ? 'As respostas que os alunos enviarem' : 'As seções entregues pelos alunos'} aparecem aqui.</p>` : html`<div class="groups">${people.map(p => html`
    <${Group} key=${drill + p.id} id=${drill + p.id} name=${p.name} avatar=${html`<${Avatar} name=${p.name} i=${people.indexOf(p) + 1} />`} count=${plural(p.tests.length, drill ? 'tema' : 'teste', drill ? 'temas' : 'testes')} rows=${p.rows}>${p.tests.map(t => html`
      <${Group} key=${drill + t.id} id=${p.id + t.id} name=${t.title} count=${drill ? plural(t.rows.length, 'resposta', 'respostas') : plural(new Set(t.rows.map(r => r.a.section)).size, 'seção', 'seções')} rows=${t.rows}><ul>${t.rows.map(row)}</ul><//>`)}<//>`)}</div>`}`; }}<//>`;
}

function Tests() {
  const s = useAsync(async () => { const [tests, people, asg] = await Promise.all([db.tests(), db.people(), db.assignments()]); return { tests, students: people.filter(p => p.role === 'student'), asg }; }, []);
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), [del, setDel] = useState(null);
  const importFolder = async e => {
    const files = [...e.target.files]; e.target.value = ''; setErr('');
    const json = files.find(f => f.name.endsWith('.json') && f.name !== 'index.json');
    if (!json) return setErr('Não achei o arquivo simulado.json nessa pasta. Escolha a pasta de um único simulado.');
    if (files.filter(f => f.name === 'simulado.json').length > 1) return setErr('Essa pasta tem mais de um simulado. Escolha um de cada vez.');
    let id;
    try {
      const { test: { title, ...content }, key } = JSON.parse(await json.text()), audios = files.filter(f => /\.(mp3|m4a|wav|ogg|webm)$/i.test(f.name));
      setBusy('Criando o simulado…'); id = await db.saveTest({ title, content }, key);
      for (let i = 0; i < audios.length; i++) { setBusy(`Enviando áudio ${i + 1} de ${audios.length}…`); await db.putMedia(id, audios[i].name, audios[i]); }
      s.reload();
    } catch (x) { console.error(x); if (id) await db.removeTest(id).catch(() => {}); setErr('A importação falhou e foi desfeita. ' + (x.message || '')); }
    setBusy('');
  };
  const toggle = async (t, p, on) => { await db.assign(t, p, on).catch(x => setErr('Não consegui salvar. ' + x.message)); s.reload(); };
  const all = async (t, students, asg, on) => {
    try { for (const p of students) if (asg.some(a => a.test_id === t && a.student_id === p.id) !== on) await db.assign(t, p.id, on); } catch (x) { setErr('Não consegui salvar. ' + x.message); }
    s.reload();
  };
  const kind = t => { if (isDrill(t)) { const m = t.content.sections.flatMap(s => s.modules); return `${plural(m.length, 'tema', 'temas')} • ${plural(m.reduce((n, x) => n + x.blocks.reduce((k, b) => k + b.items.length, 0), 0), 'pergunta', 'perguntas')} • Aberto para todos`; } const ts = t.content.sections.map(x => x.type); return `${plural(ts.length, 'seção', 'seções')} • ${ORDER.every(k => ts.includes(k)) ? 'TOEFL Completo' : ts.map(k => SECTIONS[k].name).join(', ')}`; };
  return html`<div class="page-head"><div><h1>Simulados</h1><p class="sub">Gerencie os simulados<span class="hide-s"> disponíveis</span> e <span class="hide-s">permissões de </span>acesso dos alunos</p></div><div class="row">
      <button class="btn primary" onClick=${() => go('/simulado/novo')}><${Icon} n="plus" size=${18} /> Novo simulado</button>
      <label class=${'btn' + (busy ? ' disabled' : '')}><${Icon} n="folder" size=${18} /> Importar pasta<input class="sr" type="file" webkitdirectory multiple disabled=${!!busy} onChange=${importFolder} /></label></div></div>
    ${busy && html`<p class="notice" role="status">${busy}</p>`}${err && html`<p class="notice bad" role="alert">${err}</p>`}
    <${Wait} s=${s}>${({ tests, students, asg }) => !tests.length ? html`<p class="empty">Nenhum simulado ainda. Crie um do zero ou importe uma pasta pronta.</p>` : html`<ul class="list card">${tests.map(t => html`<li class="test-row">
      <div class="grow"><b class="t-title">${t.title}</b><span class="muted">${kind(t)}</span>${!isDrill(t) && html`<fieldset class="who"><legend>Quem pode fazer:</legend>${students.length ? students.map(p => { const on = asg.some(a => a.test_id === t.id && a.student_id === p.id);
        return html`<label class=${'pick' + (on ? ' on' : '')}><input type="checkbox" checked=${on} onChange=${() => toggle(t.id, p.id, !on)} /><span class="tick" aria-hidden="true">${on && html`<${Icon} n="check" size=${11} />`}</span>${p.name}</label>`; }) : html`<span class="muted">Nenhum aluno ainda. Crie o convite na aba Pessoas.</span>`}</fieldset>`}</div>
      <div class="row acts">${del === t.id ? html`<span>Apaga também as respostas dos alunos.</span><button class="btn" onClick=${() => setDel(null)}>Cancelar</button><button class="btn danger" onClick=${async () => { setDel(null); await db.removeTest(t.id).catch(x => setErr('Não consegui apagar. ' + x.message)); s.reload(); }}>Apagar ${t.title}</button>`
        : html`<button class="btn" onClick=${() => go('/simulado/' + t.id)}><${Icon} n="pencil" size=${17} /> Editar</button><button class="btn" onClick=${() => setDel(t.id)}><${Icon} n="trash" size=${17} /> Apagar</button>
          ${students.length > 0 && !isDrill(t) && html`<${Menu} label=${t.title} items=${[{ label: 'Liberar para todos os alunos', onClick: () => all(t.id, students, asg, true) }, { label: 'Tirar de todos os alunos', onClick: () => all(t.id, students, asg, false) }]} />`}`}</div></li>`)}</ul>`}<//>`;
}

// Professor vê e convida alunos. Administrador vê todos, muda papéis e remove contas.
const TINTS = [['#e5f4ec', '#22653f'], ['#e8edfb', '#3b4a86'], ['#e2effc', '#1f5288'], ['#f3e8fb', '#6b3a8a'], ['#fcefe3', '#8a4b16']];
const Avatar = ({ name, self, i = 0 }) => { const [bg, fg] = self ? ['#e9efef', '#55666c'] : TINTS[i % TINTS.length];
  return html`<span class="avatar" style=${`background:${bg};color:${fg}`} aria-hidden="true">${(name.trim()[0] || '?').toUpperCase()}</span>`; };

function People({ me }) {
  const admin = me.role === 'admin';
  const s = useAsync(async () => { const [people, invites, all, asg] = await Promise.all([db.people(), db.invites(), db.tests(), db.assignments()]), tests = all.filter(t => !isDrill(t)); return { people: admin ? people : people.filter(p => p.role === 'student'), invites, tests, asg }; }, []);
  const [name, setName] = useState(''), [role, setRole] = useState('student'), [copied, setCopied] = useState(''), [del, setDel] = useState(null), [opt, setOpt] = useState(null), [err, setErr] = useState('');
  const link = code => `${location.origin}${location.pathname}#/convite/${code}`;
  const copy = async code => { try { await navigator.clipboard.writeText(link(code)); setCopied(code); } catch { setErr('O navegador não deixou copiar. Selecione o link e copie à mão.'); } };
  const add = async e => { e.preventDefault(); if (!name.trim()) return; setErr(''); try { const c = await db.invite(name.trim(), role); setName(''); s.reload(); copy(c); } catch (x) { setErr('Não consegui criar o convite. ' + x.message); } };
  const act = async (f, fail) => { setErr(''); await f().catch(x => { console.error(x); setErr(fail); }); s.reload(); };
  const every = (p, d, on) => act(async () => { for (const t of d.tests) if (d.asg.some(a => a.test_id === t.id && a.student_id === p.id) !== on) await db.assign(t.id, p.id, on); }, 'Não consegui salvar.');
  const opts = (id, items) => opt === id && html`<div class="p-opts">${items.map(it => html`<button class=${'btn' + (it.danger ? ' danger' : '')} onClick=${() => { setOpt(null); it.onClick(); }}>${it.label}</button>`)}<button class="btn" onClick=${() => setOpt(null)}>Fechar</button></div>`;
  const options = v => Object.entries(ROLES).map(([k, n]) => html`<option value=${k} selected=${k === v}>${n}</option>`);
  return html`<div class="page-head"><div><h1>${admin ? 'Pessoas' : 'Alunos'}</h1><p class="sub">${admin ? html`Gerencie os usuários<span class="hide-s">, papéis</span> e acessos<span class="hide-s"> aos simulados</span>` : 'Convide alunos e veja quantos simulados cada um tem liberados'}</p></div></div>
    ${db.mode === 'local' ? html`<p class="notice">No modo local existe só um aluno de teste. Os convites funcionam quando o site estiver ligado ao Supabase.</p>`
      : html`<form class="card invite" onSubmit=${add}><label class="field"><span>${admin ? 'Nome' : 'Nome do aluno'}</span><input value=${name} placeholder="Digite o nome do usuário..." onInput=${e => setName(e.target.value)} /></label>
        ${admin && html`<label class="field"><span>Papel</span><select value=${role} onChange=${e => setRole(e.target.value)}>${options(role)}</select></label>`}<button class="btn primary"><${Icon} n="plus" size=${18} /> Criar link de convite</button></form>`}
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}
    <${Wait} s=${s}>${d => !d.people.length && !d.invites.length ? html`<p class="empty">Nenhum aluno ainda. Crie um link de convite e mande para ele.</p>` : html`<div class="card people">
      <div class="p-head" aria-hidden="true"><span>Nome / E-mail</span><span>Papel</span><span>Atividades / Provas</span><span>Ações</span></div><ul>
      ${d.invites.map((i, n) => { const cancel = () => act(() => db.removeInvite(i.code), 'Não consegui cancelar o convite.');
        return html`<li class="p-row"><${Swipe} label=${`convite de ${i.name}`} onDel=${cancel} onMore=${() => setOpt(i.code)}><div class="p-name"><${Avatar} name=${i.name} i=${n + 3} /><span class="grow"><b>${i.name}</b><code class="muted">${link(i.code)}</code></span></div>
        <div class="p-role"><span class="badge">${ROLES[i.role]}</span></div><div class="p-act muted">Convite ainda não usado</div>
        <div class="p-acts"><button class="btn" onClick=${() => copy(i.code)}>${copied === i.code ? 'Link copiado' : 'Copiar link'}</button><${Menu} label=${`convite de ${i.name}`} items=${[{ label: 'Cancelar convite', danger: true, onClick: cancel }]} /></div><//>
        ${opts(i.code, [{ label: copied === i.code ? 'Link copiado' : 'Copiar link', onClick: () => copy(i.code) }])}</li>`; })}
      ${d.people.map((p, n) => { const self = p.id === me.id, mine = d.tests.filter(t => d.asg.some(a => a.test_id === t.id && a.student_id === p.id));
        const role = () => html`<select class="role" aria-label=${`Papel de ${p.name}`} onChange=${e => act(() => db.setRole(p.id, e.target.value), 'Não consegui mudar o papel.')}>${options(p.role)}</select>`;
        const cells = html`<div class="p-name"><${Avatar} name=${p.name} self=${self} i=${n} /><b>${p.name}</b>${self && html`<span class="badge you">Você</span>`}</div>
          <div class="p-role">${admin && !self ? html`${role()}` : html`<span class="badge">${ROLES[p.role]}</span>`}</div>
          <div class="p-act" title=${mine.map(t => t.title).join(', ')}>${p.role !== 'student' ? 'Acesso total' : mine.length ? plural(mine.length, 'simulado ativo', 'simulados ativos') : 'Nenhum simulado liberado'}</div>
          <div class="p-acts">${self ? html`<button class="btn" disabled title="Sua própria conta não pode ser alterada por aqui"><${Icon} n="gear" size=${16} /> Configurar</button>`
            : del === p.id ? null : html`${admin && html`<button class="btn" onClick=${() => setDel(p.id)}><${Icon} n="trash" size=${16} /> Remover</button>`}
              ${p.role === 'student' && d.tests.length > 0 ? html`<${Menu} label=${p.name} items=${[{ label: 'Liberar todos os simulados', onClick: () => every(p, d, true) }, { label: 'Tirar todos os simulados', onClick: () => every(p, d, false) }]} />` : html`<span class="dots-space"></span>`}`}</div>`;
        return html`<li key=${p.id} class="p-row">${self ? cells : html`<${Swipe} label=${p.name} onDel=${admin ? () => setDel(p.id) : null} pick=${admin && role()}>${cells}<//>`}
          ${del === p.id && html`<div class="p-ask"><span>Apaga a conta, as respostas e as gravações de ${p.name}.</span><button class="btn" onClick=${() => setDel(null)}>Cancelar</button><button class="btn danger" onClick=${() => { setDel(null); act(() => db.removePerson(p.id), 'Não consegui remover essa pessoa.'); }}>Remover ${p.name}</button></div>`}</li>`; })}
      </ul></div>`}<//>`;
}
