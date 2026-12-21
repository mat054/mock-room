import { html, useState, useEffect, useRef } from '../vendor/preact.js';
export { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from '../vendor/preact.js';

export const SECTIONS = {
  reading: { name: 'Reading', pt: 'Leitura' },
  listening: { name: 'Listening', pt: 'Escuta' },
  writing: { name: 'Writing', pt: 'Escrita' },
  speaking: { name: 'Speaking', pt: 'Fala' },
};
export const go = path => { location.hash = '#' + path; };
export const guard = { leave: null };   // a prova usa para segurar a seta de voltar do navegador
export const uid = () => crypto.randomUUID().slice(0, 8);
export const words = s => (s || '').trim().split(/\s+/).filter(Boolean).length;
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const day = d => d ? new Date(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }) : '';
export const when = d => d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

const inline = t => t.split(/\*\*(.+?)\*\*/).map((s, i) => {
  const lines = s.split('\n').flatMap((l, j) => j ? [html`<br />`, l] : [l]);
  return i % 2 ? html`<strong>${lines}</strong>` : lines;
});
export const Rich = ({ text }) => (text || '').split(/\n{2,}/).filter(Boolean).map(p => html`<p>${inline(p)}</p>`);

const PATHS = {
  play: 'M8 5.5v13l11-6.5z', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  mic: 'M12 4a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3zM6 11.5a6 6 0 0 0 12 0M12 17.5V21',
  sound: 'M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11', back: 'M15 5l-7 7 7 7', plus: 'M12 5v14M5 12h14',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0', pencil: 'M4 20h4.5L19 9.5 14.5 5 4 15.5zM13 6.5l4.5 4.5',
  folder: 'M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2h8A1.5 1.5 0 0 1 20.5 9v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  up: 'M6 14.5l6-6 6 6', down: 'M6 9.5l6 6 6-6', more: 'M5.5 12h.01M12 12h.01M18.5 12h.01', trash: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7M10.5 11v5M13.5 11v5',
};
export const Icon = ({ n, size = 20 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true"
  fill=${n === 'play' ? 'currentColor' : 'none'} stroke="currentColor" stroke-width=${n === 'play' ? 0 : 2} stroke-linecap="round" stroke-linejoin="round"><path d=${PATHS[n]} /></svg>`;

export function useAsync(fn, deps) {
  const [s, set] = useState({ loading: true });
  const run = useRef(0);
  const load = () => {
    const id = ++run.current;
    return fn().then(data => id === run.current && set({ data }), error => { console.error(error); if (id === run.current) set({ error }); });
  };
  useEffect(() => { set({ loading: true }); load(); }, deps);
  return { ...s, reload: load };
}
export const ROLES = { student: 'Aluno', teacher: 'Professor', admin: 'Administrador' };
export const Wait = ({ s, children }) => s.loading ? html`<p class="muted pad" role="status">Carregando…</p>`
  : s.error ? html`<div class="notice bad"><p>Não consegui carregar. ${s.error.message || ''}</p><button class="btn" onClick=${s.reload}>Tentar de novo</button></div>`
  : children(s.data);

// Player livre, para a revisão e a correção.
export function Player({ load, label = 'Ouvir' }) {
  const [url, setUrl] = useState(null), [err, setErr] = useState(false), el = useRef();
  useEffect(() => { if (url) el.current.play().catch(() => { }); }, [url]);
  const open = () => { setErr(false); load().then(setUrl, () => setErr(true)); };
  if (url) return html`<audio ref=${el} class="player" controls src=${url} onError=${() => { setUrl(null); setErr(true); }}></audio>`;
  return html`<button type="button" class="btn small" onClick=${open}><${Icon} n="sound" size=${18} /> ${err ? 'Não abriu. Tentar de novo' : label}</button>`;
}
