// Supabase: contas, banco e arquivos. As permissões de verdade estão em supabase/setup.sql.
export function cloud({ url, key }) {
  const sb = window.supabase.createClient(url, key, { auth: { detectSessionInUrl: false, storageKey: 'mockroom' } });
  const ok = async q => { const { data, error } = await q; if (error) throw error; return data; };
  const T = n => sb.from(n);
  const signed = async (bucket, path) => (await ok(sb.storage.from(bucket).createSignedUrl(path, 3 * 3600))).signedUrl;
  const ext = blob => ({ 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3' }[blob.type] || 'audio');
  let meCache;

  return {
    mode: 'cloud',
    async me() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return (meCache = null);
      if (meCache?.id === session.user.id) return meCache;
      return (meCache = await ok(T('profiles').select('id,name,role').eq('id', session.user.id).maybeSingle()));
    },
    async signIn(email, password) { meCache = null; await ok(sb.auth.signInWithPassword({ email, password })); },
    async signUp(email, password, invite) {
      meCache = null;
      const { session } = await ok(sb.auth.signUp({ email, password, options: { data: { invite } } }));
      if (!session) throw new Error('confirm-email');
    },
    async signOut() { meCache = null; await sb.auth.signOut(); },
    async checkInvite(invite) { return (await ok(sb.rpc('check_invite', { invite })))[0] || null; },

    tests: () => ok(T('tests').select('id,title,content,created_at').order('created_at')),
    test: id => ok(T('tests').select('id,title,content').eq('id', id).single()),
    async keys(testId) { return Object.fromEntries((await ok(T('answer_keys').select('section,key').eq('test_id', testId))).map(r => [r.section, r.key])); },
    async saveTest({ id, title, content }, keys) {
      const row = { title, content, updated_at: new Date().toISOString() };
      const saved = await ok(id ? T('tests').update(row).eq('id', id).select('id').single() : T('tests').insert(row).select('id').single());
      await ok(T('answer_keys').upsert(Object.entries(keys).map(([section, key]) => ({ test_id: saved.id, section, key }))));
      return saved.id;
    },
    async removeTest(id) {
      const files = await ok(sb.storage.from('media').list(id, { limit: 1000 }));
      if (files.length) await ok(sb.storage.from('media').remove(files.map(f => `${id}/${f.name}`)));
      await ok(T('tests').delete().eq('id', id));
    },

    people: () => ok(T('profiles').select('id,name,role').order('name')),
    setRole: (person, new_role) => ok(sb.rpc('set_role', { person, new_role })),
    async removePerson(person) {
      const R = sb.storage.from('recordings');
      for (const dir of await ok(R.list(person, { limit: 1000 }))) {
        const files = await ok(R.list(`${person}/${dir.name}`, { limit: 1000 }));
        if (files.length) await ok(R.remove(files.map(f => `${person}/${dir.name}/${f.name}`)));
      }
      await ok(sb.rpc('remove_person', { person }));
    },
    invites: () => ok(T('invites').select('code,name,role').is('used_by', null).order('created_at')),
    async invite(name, role) { const code = crypto.randomUUID().replace(/-/g, '').slice(0, 20); await ok(T('invites').insert({ code, name, role })); return code; },
    removeInvite: code => ok(T('invites').delete().eq('code', code)),
    assignments: () => ok(T('assignments').select('test_id,student_id')),
    assign: (test_id, student_id, on) => ok(on ? T('assignments').upsert({ test_id, student_id }) : T('assignments').delete().eq('test_id', test_id).eq('student_id', student_id)),

    attempts: () => ok(T('attempts').select('id,test_id,student_id,section,status,state,started_at,submitted_at').order('started_at', { ascending: false })),
    attempt: id => ok(T('attempts').select('*').eq('id', id).single()),
    async start(test_id, section, state) { return (await ok(T('attempts').insert({ test_id, section, state, student_id: (await this.me()).id }).select('id').single())).id; },
    saveState: (id, state) => ok(T('attempts').update({ state }).eq('id', id)),
    submit: (id, state) => ok(T('attempts').update({ state, status: 'submitted', submitted_at: new Date().toISOString() }).eq('id', id)),

    async removeAttempt({ id, student_id }) {
      const R = sb.storage.from('recordings'), dir = `${student_id}/${id}`, files = await ok(R.list(dir, { limit: 1000 }));
      if (files.length) await ok(R.remove(files.map(f => `${dir}/${f.name}`)));
      await ok(T('attempts').delete().eq('id', id).select('id').single());      // sem permissão nada é apagado, e o single() avisa
    },

    feedbacks: () => ok(T('feedback').select('attempt_id,data,released')),
    async feedback(id) { return (await ok(T('feedback').select('data,released').eq('attempt_id', id).maybeSingle())) || { data: {}, released: false }; },
    saveFeedback: (attempt_id, data, released) => ok(T('feedback').upsert({ attempt_id, data, released, updated_at: new Date().toISOString() })),

    putMedia: (testId, name, blob) => ok(sb.storage.from('media').upload(`${testId}/${name}`, blob, { upsert: true, contentType: blob.type || 'audio/mpeg' })),
    mediaUrl: (testId, name) => signed('media', `${testId}/${name}`),
    async putRecording(attempt, item, blob) {
      const path = `${attempt.student_id}/${attempt.id}/${item}-${Date.now()}.${ext(blob)}`;
      await ok(sb.storage.from('recordings').upload(path, blob, { contentType: blob.type }));
      return path;
    },
    recordingUrl: path => signed('recordings', path),
  };
}
