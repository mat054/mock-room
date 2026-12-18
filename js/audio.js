let ctx;
const audioCtx = () => { ctx ||= new AudioContext(); ctx.resume(); return ctx; };

export function beep() {
  const c = audioCtx(), o = c.createOscillator(), g = c.createGain();
  o.frequency.value = 880; g.gain.setValueAtTime(0.18, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
  o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
  return new Promise(r => setTimeout(r, 300));
}

export const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });

// Grava do microfone a 32 kbps (uns 200 KB por resposta de 45 s): cabe mais no Supabase e a fala continua nítida. stop() devolve o áudio; pode ser chamado mais de uma vez.
export function record(stream) {
  const mime = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : {}), chunks = [];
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
