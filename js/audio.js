let ctx;
const audioCtx = () => { ctx ||= new AudioContext(); ctx.resume(); return ctx; };

export function beep() {
  const c = audioCtx(), o = c.createOscillator(), g = c.createGain();
  o.frequency.value = 880; g.gain.setValueAtTime(0.18, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
  return new Promise(r => setTimeout(r, 300));
}

export const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });

// Grava do microfone. stop() devolve o áudio; pode ser chamado mais de uma vez.
export function record(stream) {
  const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : {}), chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise(res => { rec.onstop = () => res(new Blob(chunks, { type: (rec.mimeType || mime || 'audio/webm').split(';')[0] })); });
  rec.start(1000);
  return { stop() { if (rec.state !== 'inactive') rec.stop(); return done; } };
}

// Chama onLevel(0..1) a cada quadro, para o medidor do microfone.
export function meter(stream, onLevel) {
  const c = audioCtx(), src = c.createMediaStreamSource(stream), an = c.createAnalyser(), buf = new Uint8Array(512);
  an.fftSize = 512; src.connect(an);
  let id; const loop = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0; for (const v of buf) sum += (v - 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / buf.length) / 32)); id = requestAnimationFrame(loop);
  };
  loop();
  return () => { cancelAnimationFrame(id); src.disconnect(); };
}

// ───────── Áudios da prova ─────────
// Um tocador só para a prova inteira: o clique em Start libera o som dele para todas as gravações seguintes.
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let el, hum, awakeAt = 0, current;

// Acorda a saída de som (fones Bluetooth engolem o começo da fala) e a mantém acordada com um tom que não se ouve.
export function wake() {
  const c = audioCtx();
  if (hum) return;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.value = 30; g.gain.value = 0.002; o.connect(g).connect(c.destination); o.start(); hum = o;
  awakeAt = Date.now() + 1500;
  el ||= new Audio(); el.src = SILENCE; el.play().catch(() => { });
}
export function rest() { hum?.stop(); hum = null; }

// Toca desde o começo, só depois de o arquivo estar inteiro e a saída acordada. Devolve a função que para.
export function play(load, { onStart, onTime, onEnd, onFail }) {
  let live = true;
  const stop = () => { if (!live) return; live = false; if (current === me) { current = null; el?.pause(); } };
  const fail = e => { if (!live) return; stop(); console.error(e); onFail(); };
  const me = { fail };
  current?.fail(new Error('another recording started'));
  current = me;
  (async () => {
    const url = await load();
    await sleep(Math.max(0, awakeAt - Date.now()));
    if (!live) return;
    el ||= new Audio();
    el.onplaying = () => live && onStart?.();
    el.ontimeupdate = () => live && onTime?.(el.currentTime / (el.duration || 1));
    el.onended = () => { if (live) { stop(); onEnd(); } };
    el.onerror = () => fail(el.error);
    el.src = url; await el.play();
  })().catch(fail);
  return stop;
}

// Baixa as gravações inteiras para a memória, quatro por vez. O que já chegou não é baixado de novo.
export function makeShelf(urlOf) {
  const got = new Map(), inFlight = new Map();
  let closed = false;
  const fetchOne = async name => {
    for (let n = 1; ; n++) {
      try {
        const r = await fetch(await urlOf(name), { signal: AbortSignal.timeout(90000) });
        if (!r.ok) throw new Error(`${name}: ${r.status}`);
        const url = URL.createObjectURL(await r.blob());
        if (closed) URL.revokeObjectURL(url); else got.set(name, url);
        return url;
      } catch (e) { if (n === 3 || closed) throw e; await sleep(n * 1000); }
    }
  };
  const get = async name => got.get(name) || (inFlight.has(name) || inFlight.set(name, fetchOne(name).finally(() => inFlight.delete(name))), inFlight.get(name));
  return {
    get,
    async fill(names, onCount) {
      const queue = [...names]; let n = 0, failed = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (queue.length && !closed) { try { await get(queue.shift()); onCount?.(++n); } catch (e) { console.error(e); failed++; } }
      }));
      return failed;
    },
    close() { closed = true; got.forEach(u => URL.revokeObjectURL(u)); got.clear(); },
  };
}
