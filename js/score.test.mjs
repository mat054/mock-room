// node js/score.test.mjs
import assert from 'node:assert/strict';
import { units, check, tally, diff, parseCloze, formatCloze, parseSentence, formatSentence, askSeconds } from './score.js';

const raw = 'Th[ey] developed sophis[ticated] tools.';
const c = parseCloze(raw);
assert.deepEqual(c, { text: 'Th{2} developed sophis{7} tools.', key: ['ey', 'ticated'] });
assert.equal(formatCloze(c.text, c.key), raw);

const s = parseSentence('My [friend] [Jenna] left.', 'she');
assert.equal(s.template, 'My _ _ left.');
assert.deepEqual([...s.words].sort(), ['Jenna', 'friend', 'she']);
assert.deepEqual(formatSentence(s.template, s.key, s.words), { raw: 'My [friend] [Jenna] left.', extra: 'she' });
assert.equal(parseSentence('My [friend] [Jenna] left.', 'she', s.words).words, s.words, 'não reembaralha sem mudança');

const section = { modules: [{ blocks: [
  { id: 'c', kind: 'cloze', text: c.text },
  { id: 'b', kind: 'mc', items: [{ id: 'q1' }, { id: 'q2' }] },
  { id: 's', kind: 'sentence', items: [{ id: 's1', template: s.template, words: s.words }] },
  { id: 'e', kind: 'email' },
] }] };
const key = { c: c.key, q1: 0, s1: s.key };
const answers = { c: [['E', 'y'], ['t']], q1: 0, q2: 3, s1: s.key.map(k => s.words.indexOf(k)), e: 'Hi' };
const us = units(section);
assert.deepEqual(us.map(u => check(u, answers, key)), [true, false, true, null, true, null]);
assert.equal(check(us[3], answers, key, { q2: true }), true, 'marcação do professor vale sem gabarito');
assert.equal(check(us[2], answers, key, { q1: false }), false, 'marcação do professor vence o gabarito');
assert.deepEqual(tally(section, answers, key, { scores: { e: 4 } }), { right: 3, graded: 4, total: 5, open: 1, openGraded: 1, openAvg: 4 });

assert.deepEqual([{ title: 'Listen to a talk in an economics class' }, { title: 'Listen to a conversation' }, { title: 'Listen to a talk', seconds: 45 }].map(askSeconds), [30, 20, 45]);

assert.deepEqual(diff('where I could meet him', 'where I could take him').filter(d => d[0] !== '='), [['-', 'meet'], ['+', 'take']]);
assert.equal(diff('a b c', 'a c d').filter(d => d[0] !== '-').map(d => d[1]).join(''), 'a c d');
console.log('score ok');
