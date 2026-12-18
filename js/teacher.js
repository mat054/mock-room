import { html, useState, Icon, SECTIONS, go, when, useAsync, Wait } from './ui.js';
import { db } from './db.js';
import { tally } from './score.js';

export function Teacher({ tab = 'correcoes' }) {
  const tabs = { correcoes: ['Correções', Grading], simulados: ['Simulados', Tests], alunos: ['Alunos', Students] }, cur = tabs[tab] ? tab : 'correcoes', View = tabs[cur][1];
  return html`<div class="page"><nav class="tabs" aria-label="Área do professor">${Object.entries(tabs).map(([k, [n]]) => html`<a href=${'#/' + k} aria-current=${k === cur ? 'page' : null}>${n}</a>`)}</nav><${View} /></div>`;
}

function Grading() {
  const s = useAsync(async () => {
    const [attempts, tests, students, fbs] = await Promise.all([db.attempts(), db.tests(), db.students(), db.feedbacks()]);
    const keys = Object.fromEntries(await Promise.all(tests.map(async t => [t.id, await db.keys(t.id)])));
    return attempts.filter(a => a.status === 'submitted').map(a => {
      const test = tests.find(t => t.id === a.test_id), section = test?.content.sections.find(x => x.type === a.section), fb = fbs.find(f => f.attempt_id === a.id);
      return { a, test, fb, name: students.find(p => p.id === a.student_id)?.name || 'Aluno', t: section && tally(section, a.state.answers || {}, keys[a.test_id][a.section] || {}, fb?.data) };
    }).filter(r => r.t).sort((x, y) => (!!x.fb?.released - !!y.fb?.released) || (x.a.submitted_at < y.a.submitted_at ? 1 : -1));
  }, []);
  return html`<h1>Correções</h1><${Wait} s=${s}>${rows => !rows.length ? html`<p class="empty">Nada para corrigir. As seções entregues pelos alunos aparecem aqui.</p>` : html`<ul class="list">${rows.map(r => html`<li>
    <a class="row-link" href=${'#/corrigir/' + r.a.id}><span class="grow"><b>${r.name}</b><span class="muted">${r.test.title} · ${SECTIONS[r.a.section].name}</span></span>
      <span class="num">${r.t.total ? `${r.t.right}/${r.t.graded || r.t.total}` : r.t.openAvg == null ? '' : `${r.t.openAvg.toFixed(1)}/5`}</span>
      <span class="muted hide-s">${when(r.a.submitted_at)}</span>
      <span class=${'tag ' + (r.fb?.released ? 'ok' : 'todo')}>${r.fb?.released ? 'Liberada' : r.fb ? 'Em andamento' : 'Para corrigir'}</span></a></li>`)}</ul>`}<//>`;
}

function Tests() {
  const s = useAsync(async () => { const [tests, students, asg] = await Promise.all([db.tests(), db.students(), db.assignments()]); return { tests, students, asg }; }, []);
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
        return html`<label class=${'pick' + (on ? ' on' : '')}><input type="checkbox" checked=${on} onChange=${() => toggle(t.id, p.id, !on)} />${p.name}</label>`; }) : html`<span class="muted">Convide alunos na aba Alunos.</span>`}</fieldset></div>
      <div class="row">${del === t.id ? html`<span>Apaga também as respostas dos alunos.</span><button class="btn" onClick=${() => setDel(null)}>Cancelar</button><button class="btn danger" onClick=${async () => { setDel(null); await db.removeTest(t.id).catch(x => setErr('Não consegui apagar. ' + x.message)); s.reload(); }}>Apagar ${t.title}</button>`
        : html`<button class="btn" onClick=${() => go('/simulado/' + t.id)}>Editar</button><button class="btn" onClick=${() => setDel(t.id)}>Apagar</button>`}</div></li>`)}</ul>`}<//>`;
}

function Students() {
  const s = useAsync(async () => { const [students, invites, tests, asg] = await Promise.all([db.students(), db.invites(), db.tests(), db.assignments()]); return { students, invites, tests, asg }; }, []);
  const [name, setName] = useState(''), [copied, setCopied] = useState(''), [err, setErr] = useState('');
  const link = code => `${location.origin}${location.pathname}#/convite/${code}`;
  const copy = async code => { try { await navigator.clipboard.writeText(link(code)); setCopied(code); } catch { setErr('O navegador não deixou copiar. Selecione o link e copie à mão.'); } };
  const add = async e => { e.preventDefault(); if (!name.trim()) return; setErr(''); try { const c = await db.invite(name.trim()); setName(''); s.reload(); copy(c); } catch (x) { setErr('Não consegui criar o convite. ' + x.message); } };
  return html`<h1>Alunos</h1>
    ${db.mode === 'local' ? html`<p class="notice">No modo local existe só um aluno de teste. Os convites funcionam quando o site estiver ligado ao Supabase.</p>`
      : html`<form class="row invite" onSubmit=${add}><label class="field"><span>Nome do aluno</span><input value=${name} onInput=${e => setName(e.target.value)} /></label><button class="btn primary">Criar link de convite</button></form>`}
    ${err && html`<p class="notice bad" role="alert">${err}</p>`}
    <${Wait} s=${s}>${d => html`<ul class="list">${d.invites.map(i => html`<li class="test-row"><div class="grow"><b>${i.name}</b><code>${link(i.code)}</code></div><div class="row">
        <button class="btn" onClick=${() => copy(i.code)}>${copied === i.code ? 'Link copiado' : 'Copiar link'}</button><button class="btn" onClick=${async () => { await db.removeInvite(i.code); s.reload(); }}>Cancelar convite</button></div></li>`)}
      ${d.students.map(p => { const mine = d.tests.filter(t => d.asg.some(a => a.test_id === t.id && a.student_id === p.id)); return html`<li><div class="grow"><b>${p.name}</b><span class="muted">${mine.length ? mine.map(t => t.title).join(', ') : 'Nenhum simulado liberado'}</span></div></li>`; })}</ul>
      ${!d.students.length && !d.invites.length && html`<p class="empty">Nenhum aluno ainda. Crie um link de convite e mande para ele.</p>`}`}<//>`;
}
