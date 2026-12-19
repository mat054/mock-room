import { html, useState, useEffect, useLayoutEffect, useRef, Icon, SECTIONS, ROLES, go, when, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { tally } from './score.js';

export function Teacher({ me, Home, tab }) {
  const tabs = { ...(me.role === 'admin' && { provas: ['Fazer provas', Home] }), correcoes: ['Correções', Grading], simulados: ['Simulados', Tests], ...(me.role === 'admin' ? { pessoas: ['Pessoas', People] } : { alunos: ['Alunos', People] }) };
  const cur = tabs[tab] ? tab : Object.keys(tabs)[0], View = tabs[cur][1];
  return html`<div class="page"><nav class="tabs" aria-label="Menu">${Object.entries(tabs).map(([k, [n]]) => html`<a href=${'#/' + k} aria-current=${k === cur ? 'page' : null}>${n}</a>`)}</nav><${View} me=${me} /></div>`;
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
      ${view === 'menu' && html`<div class="menu"><button ref=${first} onClick=${ask}>Remover tentativa</button></div>`}</div>
    ${view === 'ask' && html`<div class="drop-ask"><span role="status">${err || 'Apaga as respostas, as gravações e a correção desta tentativa. Não dá para desfazer.'}</span>
      <button class="btn" ref=${first} disabled=${busy} onClick=${close}>Cancelar</button><button class="btn danger" disabled=${busy} onClick=${remove}>Remover tentativa</button></div>`}`;
}

const opened = new Set(); // grupos abertos: continuam abertos ao voltar de uma correção
const Group = ({ id, name, count, rows, children }) => {
  const left = rows.filter(r => !r.fb?.released).length;
  return html`<details class="group" open=${opened.has(id)} onToggle=${e => e.currentTarget.open ? opened.add(id) : opened.delete(id)}>
    <summary><span class="grow"><b>${name}</b><span class="muted">${count}</span></span><span class=${'tag ' + (left ? 'todo' : 'ok')}>${left ? `${left} ${left > 1 ? 'pendentes' : 'pendente'}` : 'Tudo liberado'}</span></summary>${children}</details>`;
};
const groupBy = (rows, key) => [...rows.reduce((m, r) => m.set(key(r), [...(m.get(key(r)) || []), r]), new Map())];
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const ORDER = Object.keys(SECTIONS);

function Grading({ me }) {
  const s = useAsync(async () => {
    const [attempts, tests, students, fbs] = await Promise.all([db.attempts(), db.tests(), db.people(), db.feedbacks()]);
    const keys = Object.fromEntries(await Promise.all(tests.map(async t => [t.id, await db.keys(t.id)])));
    const rows = attempts.filter(a => a.status === 'submitted').map(a => {
      const test = tests.find(t => t.id === a.test_id), section = test?.content.sections.find(x => x.type === a.section), fb = fbs.find(f => f.attempt_id === a.id);
      return { a, test, fb, name: students.find(p => p.id === a.student_id)?.name || 'Aluno', t: section && tally(section, a.state.answers || {}, keys[a.test_id][a.section] || {}, fb?.data) };
    }).filter(r => r.t).sort((x, y) => (!!x.fb?.released - !!y.fb?.released) || (x.a.submitted_at < y.a.submitted_at ? 1 : -1));
    // A ordem acima decide a dos estudantes: primeiro quem tem algo pendente, depois a entrega mais recente.
    return groupBy(rows, r => r.a.student_id).map(([id, rows]) => ({ id, rows, name: rows[0].name, tests: groupBy(rows, r => r.a.test_id)
      .map(([tid, rows]) => ({ id: tid, title: rows[0].test.title, rows: rows.sort((x, y) => ORDER.indexOf(x.a.section) - ORDER.indexOf(y.a.section) || (x.a.submitted_at < y.a.submitted_at ? 1 : -1)) }))
      .sort((x, y) => x.title.localeCompare(y.title, 'pt-BR', { numeric: true })) }));
  }, []);
  const row = r => { const line = html`<a class="row-link" href=${'#/corrigir/' + r.a.id}><span class="grow"><b>${SECTIONS[r.a.section].name}</b><span class="muted">${when(r.a.submitted_at)}</span></span>
      <span class="num">${r.t.total ? `${r.t.right}/${r.t.graded || r.t.total}` : r.t.openAvg == null ? '' : `${r.t.openAvg.toFixed(1)}/5`}</span>
      <span class=${'tag ' + (r.fb?.released ? 'ok' : 'todo')}>${r.fb?.released ? 'Liberada' : r.fb ? 'Em andamento' : 'Para corrigir'}</span></a>`;
    return html`<li key=${r.a.id} class="try">${me.role === 'admin' ? html`<${RemoveAttempt} a=${r.a} label=${`${r.name}, ${r.test.title}, ${SECTIONS[r.a.section].name}`} onDone=${s.reload}>${line}<//>` : line}</li>`; };
  return html`<h1>Correções</h1><${Wait} s=${s}>${people => !people.length ? html`<p class="empty">Nada para corrigir. As seções entregues pelos alunos aparecem aqui.</p>` : html`<div class="groups">${people.map(p => html`
    <${Group} key=${p.id} id=${p.id} name=${p.name} count=${plural(p.tests.length, 'teste', 'testes')} rows=${p.rows}>${p.tests.map(t => html`
      <${Group} key=${t.id} id=${p.id + t.id} name=${t.title} count=${plural(new Set(t.rows.map(r => r.a.section)).size, 'seção', 'seções')} rows=${t.rows}><ul>${t.rows.map(row)}</ul><//>`)}<//>`)}</div>`}<//>`;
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
  return html`<div class="head-row"><h1>Simulados</h1><div class="row">
      <label class=${'btn' + (busy ? ' disabled' : '')}>Importar pasta<input class="sr" type="file" webkitdirectory multiple disabled=${!!busy} onChange=${importFolder} /></label>
      <button class="btn primary" onClick=${() => go('/simulado/novo')}><${Icon} n="plus" size=${18} /> Novo simulado</button></div></div>
    ${busy && html`<p class="notice" role="status">${busy}</p>`}${err && html`<p class="notice bad" role="alert">${err}</p>`}
    <${Wait} s=${s}>${({ tests, students, asg }) => !tests.length ? html`<p class="empty">Nenhum simulado ainda. Crie um do zero ou importe uma pasta pronta.</p>` : html`<ul class="list">${tests.map(t => html`<li class="test-row">
      <div class="grow"><b>${t.title}</b><fieldset class="who"><legend>Quem pode fazer</legend>${students.length ? students.map(p => { const on = asg.some(a => a.test_id === t.id && a.student_id === p.id);
        return html`<label class=${'pick' + (on ? ' on' : '')}><input type="checkbox" checked=${on} onChange=${() => toggle(t.id, p.id, !on)} />${p.name}</label>`; }) : html`<span class="muted">Nenhum aluno ainda. Crie o convite na aba ao lado.</span>`}</fieldset></div>
      <div class="row">${del === t.id ? html`<span>Apaga também as respostas dos alunos.</span><button class="btn" onClick=${() => setDel(null)}>Cancelar</button><button class="btn danger" onClick=${async () => { setDel(null); await db.removeTest(t.id).catch(x => setErr('Não consegui apagar. ' + x.message)); s.reload(); }}>Apagar ${t.title}</button>`
        : html`<button class="btn" onClick=${() => go('/simulado/' + t.id)}>Editar</button><button class="btn" onClick=${() => setDel(t.id)}>Apagar</button>`}</div></li>`)}</ul>`}<//>`;
}

// Professor vê e convida alunos. Administrador vê todos, muda papéis e remove contas.
function People({ me }) {
  const admin = me.role === 'admin';
  const s = useAsync(async () => { const [people, invites, tests, asg] = await Promise.all([db.people(), db.invites(), db.tests(), db.assignments()]); return { people: admin ? people : people.filter(p => p.role === 'student'), invites, tests, asg }; }, []);
  const [name, setName] = useState(''), [role, setRole] = useState('student'), [copied, setCopied] = useState(''), [del, setDel] = useState(null), [err, setErr] = useState('');
  const link = code => `${location.origin}${location.pathname}#/convite/${code}`;
  const copy = async code => { try { await navigator.clipboard.writeText(link(code)); setCopied(code); } catch { setErr('O navegador não deixou copiar. Selecione o link e copie à mão.'); } };
  const add = async e => { e.preventDefault(); if (!name.trim()) return; setErr(''); try { const c = await db.invite(name.trim(), role); setName(''); s.reload(); copy(c); } catch (x) { setErr('Não consegui criar o convite. ' + x.message); } };
  const act = async (f, fail) => { setErr(''); await f().catch(x => { console.error(x); setErr(fail); }); s.reload(); };
  const options = v => Object.entries(ROLES).map(([k, n]) => html`<option value=${k} selected=${k === v}>${n}</option>`);
  return html`<h1>${admin ? 'Pessoas' : 'Alunos'}</h1>
    ${db.mode === 'local' ? html`<p class="notice">No modo local existe só um aluno de teste. Os convites funcionam quando o site estiver ligado ao Supabase.</p>`
      : html`<form class="row invite" onSubmit=${add}><label class="field"><span>${admin ? 'Nome' : 'Nome do aluno'}</span><input value=${name} onInput=${e => setName(e.target.value)} /></label>
        ${admin && html`<label class="field"><span>Papel</span><select value=${role} onChange=${e => setRole(e.target.value)}>${options(role)}</select></label>`}<button class="btn primary">Criar link de convite</button></form>`}
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}
    <${Wait} s=${s}>${d => html`<ul class="list">${d.invites.map(i => html`<li class="test-row"><div class="grow"><b>${i.name}</b><span class="muted">${admin && ROLES[i.role] + ' · '}Convite ainda não usado</span><code>${link(i.code)}</code></div><div class="row">
        <button class="btn" onClick=${() => copy(i.code)}>${copied === i.code ? 'Link copiado' : 'Copiar link'}</button><button class="btn" onClick=${() => act(() => db.removeInvite(i.code), 'Não consegui cancelar o convite.')}>Cancelar convite</button></div></li>`)}
      ${d.people.map(p => { const mine = d.tests.filter(t => d.asg.some(a => a.test_id === t.id && a.student_id === p.id)); return html`<li key=${p.id} class="test-row"><div class="grow"><b>${p.name}</b><span class="muted">${p.role !== 'student' ? ROLES[p.role] + (p.id === me.id ? ' · você' : '') : mine.length ? mine.map(t => t.title).join(', ') : 'Nenhum simulado liberado'}</span></div>
        ${admin && p.id !== me.id && html`<div class="row">${del === p.id ? html`<span>Apaga a conta, as respostas e as gravações.</span><button class="btn" onClick=${() => setDel(null)}>Cancelar</button><button class="btn danger" onClick=${() => { setDel(null); act(() => db.removePerson(p.id), 'Não consegui remover essa pessoa.'); }}>Remover ${p.name}</button>`
          : html`<select class="role" aria-label=${`Papel de ${p.name}`} onChange=${e => act(() => db.setRole(p.id, e.target.value), 'Não consegui mudar o papel.')}>${options(p.role)}</select><button class="btn" onClick=${() => setDel(p.id)}>Remover</button>`}</div>`}</li>`; })}</ul>
      ${!d.people.length && !d.invites.length && html`<p class="empty">Nenhum aluno ainda. Crie um link de convite e mande para ele.</p>`}`}<//>`;
}
