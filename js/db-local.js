// Modo local: tudo fica neste navegador (IndexedDB). Serve para experimentar e treinar sem servidor.
export function local() {
  const open = new Promise((res, rej) => {
    const r = indexedDB.open('mockroom', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  const tx = async (mode, fn) => {
    const s = (await open).transaction('kv', mode).objectStore('kv');
    return new Promise((res, rej) => { const r = fn(s); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  };
  const get = k => tx('readonly', s => s.get(k)), put = (k, v) => tx('readwrite', s => s.put(v, k));
  const table = async n => (await get(n)) || [];
  let queue = Promise.resolve();                       // uma escrita por vez
  const edit = (n, fn) => (queue = queue.catch(() => {}).then(async () => { const rows = await table(n); const r = fn(rows); await put(n, rows); return r; }));
  const PEOPLE = { student: { id: 'aluno', name: 'Aluno', role: 'student' }, teacher: { id: 'prof', name: 'Professor', role: 'teacher' } };
  const blobUrl = async k => { const b = await get('blob:' + k); return b && URL.createObjectURL(b); };

  // Traz os simulados da pasta conteudo/, se ela existir ao lado do site.
  let seeded;
  const seed = () => seeded ??= (async () => {
    const list = await fetch('conteudo/index.json').then(r => r.ok ? r.json() : [], () => []);
    const have = (await table('tests')).map(t => t.id), gone = await table('gone');
    for (const id of list.filter(i => !have.includes(i) && !gone.includes(i))) {
      const { test, key } = await fetch(`conteudo/${id}/simulado.json`).then(r => r.json());
      const { title, ...content } = test;
      await edit('tests', t => { t.push({ id, title, content }); });
      await put('key:' + id, key);
      await edit('assign', a => { a.push({ test_id: id, student_id: 'aluno' }); });
    }
  })();

  return {
    mode: 'local',
    async me() { return PEOPLE[localStorage.getItem('mockroom-role')] || null; },
    async signAs(role) { localStorage.setItem('mockroom-role', role); },
    async signOut() { localStorage.removeItem('mockroom-role'); },
    async checkInvite() { return null; },

    async tests() {
      await seed(); const all = await table('tests'), me = await this.me();
      if (me.role === 'teacher') return all;
      const mine = (await table('assign')).map(a => a.test_id); return all.filter(t => mine.includes(t.id) || t.content.kind === 'exercise');
    },
    async test(id) { await seed(); const t = (await table('tests')).find(t => t.id === id); if (!t) throw new Error('Simulado não encontrado.'); return t; },
    async keys(id) { return (await get('key:' + id)) || {}; },
    async saveTest({ id, title, content }, keys) {
      id ||= crypto.randomUUID();
      await edit('tests', t => { const i = t.findIndex(x => x.id === id); i < 0 ? t.push({ id, title, content }) : t[i] = { id, title, content }; });
      await put('key:' + id, keys); return id;
    },
    async removeTest(id) { await edit('tests', t => { t.splice(t.findIndex(x => x.id === id), 1); }); await edit('gone', g => { g.push(id); }); },

    async people() { return Object.values(PEOPLE); },
    async invites() { return []; },
    assignments: () => table('assign'),
    assign: (test_id, student_id, on) => edit('assign', a => {
      const i = a.findIndex(x => x.test_id === test_id && x.student_id === student_id);
      if (on && i < 0) a.push({ test_id, student_id }); if (!on && i >= 0) a.splice(i, 1);
    }),

    async attempts() { return (await table('attempts')).reverse(); },
    async attempt(id) { const a = (await table('attempts')).find(a => a.id === id); if (!a) throw new Error('Tentativa não encontrada.'); return a; },
    async start(test_id, section, state) {
      const id = crypto.randomUUID();
      await edit('attempts', a => { a.push({ id, test_id, section, state, student_id: 'aluno', status: 'in_progress', started_at: new Date().toISOString() }); });
      return id;
    },
    saveState: (id, state) => edit('attempts', a => { const x = a.find(x => x.id === id); if (x.status === 'in_progress') x.state = structuredClone(state); }),
    submit: (id, state) => edit('attempts', a => { Object.assign(a.find(x => x.id === id), { state: structuredClone(state), status: 'submitted', submitted_at: new Date().toISOString() }); }),
    async removeAttempt({ id }) {
      await tx('readwrite', s => s.delete(IDBKeyRange.bound(`blob:rec/${id}/`, `blob:rec/${id}/\uffff`)));
      for (const [n, k] of [['feedback', 'attempt_id'], ['attempts', 'id']]) await edit(n, r => { const i = r.findIndex(x => x[k] === id); if (i >= 0) r.splice(i, 1); });
    },

    feedbacks: () => table('feedback'),
    async feedback(id) { return (await table('feedback')).find(f => f.attempt_id === id) || { data: {}, released: false }; },
    saveFeedback: (attempt_id, data, released) => edit('feedback', f => {
      const i = f.findIndex(x => x.attempt_id === attempt_id), row = { attempt_id, data: structuredClone(data), released };
      i < 0 ? f.push(row) : f[i] = row;
    }),

    putMedia: (testId, name, blob) => put(`blob:${testId}/${name}`, blob),
    async mediaUrl(testId, name) { return (await blobUrl(`${testId}/${name}`)) || `conteudo/${testId}/${name}`; },
    async putRecording(attempt, item, blob) { const p = `rec/${attempt.id}/${item}-${Date.now()}`; await put('blob:' + p, blob); return p; },
    async recordingUrl(path) { const u = await blobUrl(path); if (!u) throw new Error('Gravação não encontrada.'); return u; },
  };
}
