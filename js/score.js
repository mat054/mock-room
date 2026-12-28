// Correção automática. Funções puras, testadas em score.test.mjs.
const norm = s => (s || '').toLowerCase().replace(/[’‘]/g, "'").trim();

// Cada pergunta que vale ponto numa seção, na ordem em que aparece.
export function units(section) {
  const out = [];
  section.modules.forEach((mod, m) => {
    let n = 0;
    for (const b of mod.blocks) {
      if (b.kind === 'cloze') (b.text.match(/\{\d+\}/g) || []).forEach((_, i) => out.push({ id: `${b.id}#${i}`, m, n: ++n, kind: 'cloze', block: b, i }));
      else if (b.kind === 'mc' || b.kind === 'sentence' || b.kind === 'speak') b.items.forEach(item => out.push({ id: item.id, m, n: ++n, kind: b.kind, block: b, item }));
      else out.push({ id: b.id, m, n: ++n, kind: b.kind, block: b });
    }
  });
  return out;
}
// Listening: segundos para responder cada pergunta depois do áudio. A ETS não publica o número; quem fez a prova relata 20, e 30 nas palestras.
export const askSeconds = b => b.seconds || (/\b(talk|lecture)\b/i.test(b.title) ? 30 : 20);
export const isDrill = t => t?.content.kind === 'exercise';     // conjunto de exercícios: aberto a todos, fora da lista de simulados
export const isOpen = u => u.kind === 'email' || u.kind === 'discussion' || u.kind === 'speak';

export function answered(u, answers) {
  const a = answers[u.kind === 'cloze' ? u.block.id : u.id];
  if (u.kind === 'cloze') return !!a?.[u.i]?.some(Boolean);
  if (u.kind === 'sentence') return !!a?.some(x => x != null);
  if (u.kind === 'mc') return a != null;
  return !!a;
}

// true = certo, false = errado, null = ainda sem gabarito nem marcação do professor.
export function check(u, answers, key = {}, marks = {}) {
  if (marks[u.id] != null) return marks[u.id];
  if (u.kind === 'cloze') {
    const k = key[u.block.id]?.[u.i];
    return k ? norm((answers[u.block.id]?.[u.i] || []).join('')) === norm(k) : null;
  }
  if (u.kind === 'mc') return key[u.id] == null ? null : answers[u.id] === key[u.id];
  if (u.kind === 'sentence') {
    const k = key[u.id];
    if (!k?.length) return null;
    const a = (answers[u.id] || []).map(i => i == null ? '' : u.item.words[i]);
    return k.length === a.length && k.every((w, i) => norm(w) === norm(a[i]));
  }
  return null;
}

export function tally(section, answers, key, fb = {}) {
  const us = units(section), auto = us.filter(u => !isOpen(u)), open = us.filter(isOpen);
  const res = auto.map(u => check(u, answers, key, fb.marks));
  const scores = open.map(u => fb.scores?.[u.id]).filter(s => s != null);
  return {
    right: res.filter(r => r === true).length, graded: res.filter(r => r !== null).length, total: auto.length,
    open: open.length, openGraded: scores.length,
    openAvg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
  };
}

// Diferença palavra a palavra entre o texto do aluno e o corrigido: [['=',..],['-',..],['+',..]]
export function diff(a, b) {
  const A = a.match(/\s+|[^\s]+/g) || [], B = b.match(/\s+|[^\s]+/g) || [];
  const L = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
    L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0;
  const push = (op, t) => { const l = out.at(-1); l && l[0] === op ? l[1] += t : out.push([op, t]); };
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { push('=', A[i]); i++; j++; }
    else if (i < A.length && (j >= B.length || L[i + 1][j] >= L[i][j + 1])) push('-', A[i++]);
    else push('+', B[j++]);
  }
  return out;
}

// ── Notação com colchetes usada pelo professor no editor ──
// "sophis[ticated]" → texto que o aluno recebe (sem a resposta) + gabarito
export function parseCloze(raw) {
  const key = [];
  const text = raw.replace(/\[([^\]]+)\]/g, (_, w) => { key.push(w.trim()); return `{${w.trim().length}}`; });
  return { text, key };
}
export function formatCloze(text, key = []) {
  let i = 0;
  return text.replace(/\{(\d+)\}/g, (_, n) => `[${key[i++] ?? '?'.repeat(+n)}]`);
}
// "My [friend] [Jenna] [is wondering]." + blocos extras → modelo, blocos embaralhados e gabarito
export function parseSentence(raw, extra, prevWords = []) {
  const key = [];
  const template = raw.replace(/\[([^\]]+)\]/g, (_, w) => { key.push(w.trim()); return '_'; });
  const all = [...key, ...extra.split('/').map(s => s.trim()).filter(Boolean)];
  const same = [...all].sort().join('|') === [...prevWords].sort().join('|');
  return { template, key, words: same ? prevWords : shuffle(all) };
}
export function formatSentence(template, key = [], wordsList = []) {
  let i = 0;
  const raw = template.replace(/_/g, () => `[${key[i++] ?? '?'}]`);
  const rest = [...wordsList];
  key.forEach(k => { const x = rest.indexOf(k); if (x >= 0) rest.splice(x, 1); });
  return { raw, extra: rest.join(' / ') };
}
function shuffle(a) {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}
