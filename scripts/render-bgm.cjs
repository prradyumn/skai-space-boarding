// Renders the background music loop (public/audio/bgm) in headless Chromium with OfflineAudioContext.
// Usage: node scripts/render-bgm.cjs bgm.wav && ffmpeg -i bgm.wav -c:a libopus -b:a 64k public/audio/bgm.ogg && ffmpeg -i bgm.wav -c:a libmp3lame -b:a 96k public/audio/bgm.mp3
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const b64 = await p.evaluate(async () => {
    const SR = 44100, LOOP = 32, N = 3, ctx = new OfflineAudioContext(2, SR * LOOP * N, SR);
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);
    let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const master = ctx.createGain(); master.gain.value = .9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    master.connect(comp).connect(ctx.destination);
    // reverb
    const ir = ctx.createBuffer(2, SR * 5, SR);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3.2); }
    const verb = ctx.createConvolver(); verb.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .55; verb.connect(wet).connect(master);
    // echo for bells
    const dl = ctx.createDelay(2); dl.delayTime.value = .75; const fb = ctx.createGain(); fb.gain.value = .42; const dlf = ctx.createBiquadFilter(); dlf.type = 'lowpass'; dlf.frequency.value = 2400;
    dl.connect(dlf).connect(fb).connect(dl); const dlo = ctx.createGain(); dlo.gain.value = .5; dlf.connect(dlo); dlo.connect(master); dlo.connect(verb);
    // chords (midi): Dmaj9, Bm9, Gmaj9, Asus
    const CH = [[50, 57, 64, 66, 73], [47, 54, 62, 69, 73], [43, 50, 59, 66, 69], [45, 52, 59, 62, 66]];
    const CL = LOOP / CH.length;
    for (let loop = 0; loop < N; loop++) {
      CH.forEach((ch, ci) => {
        const t0 = loop * LOOP + ci * CL, t1 = t0 + CL;
        // pad: two detuned saws per note through a breathing low-pass
        ch.forEach((m, k) => {
          const g = ctx.createGain(), f = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
          f.type = 'lowpass'; f.Q.value = .4; f.frequency.setValueAtTime(500, t0); f.frequency.linearRampToValueAtTime(1100, t0 + CL * .5); f.frequency.linearRampToValueAtTime(600, t1 + 2);
          pan.pan.value = (k / (ch.length - 1) - .5) * .7;
          const v = .045 / (1 + k * .15);
          g.gain.setValueAtTime(0, Math.max(0, t0 - 1.5)); g.gain.linearRampToValueAtTime(v, t0 + 2.2); g.gain.setValueAtTime(v, t1 - .5); g.gain.linearRampToValueAtTime(0, t1 + 2.5);
          [-7, 7].forEach(dt => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = dt; o.connect(f); o.start(Math.max(0, t0 - 1.5)); o.stop(t1 + 2.6); });
          f.connect(g).connect(pan); pan.connect(master); pan.connect(verb);
        });
        // sub
        { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = hz(ch[0] - 12);
          g.gain.setValueAtTime(0, Math.max(0, t0 - 1)); g.gain.linearRampToValueAtTime(.09, t0 + 2); g.gain.setValueAtTime(.09, t1 - .5); g.gain.linearRampToValueAtTime(0, t1 + 2);
          o.connect(g).connect(master); o.start(Math.max(0, t0 - 1)); o.stop(t1 + 2.1); }
      });
      // sparse bells, same pattern every loop
      seed = 11;
      const PENT = [74, 76, 78, 81, 83, 86, 88];
      for (let s = 0; s < LOOP / 2; s++) {
        if (rnd() < .38) continue;
        const t = loop * LOOP + s * 2 + (rnd() < .5 ? 0 : 1), m = PENT[(rnd() * PENT.length) | 0];
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), pan = ctx.createStereoPanner();
        o.type = 'sine'; o2.type = 'sine'; o.frequency.value = hz(m); o2.frequency.value = hz(m) * 2.01;
        const g2 = ctx.createGain(); g2.gain.value = .25; o2.connect(g2).connect(g); o.connect(g);
        pan.pan.value = rnd() * 1.2 - .6;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.05, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + 3.2);
        g.connect(pan); pan.connect(master); pan.connect(verb); pan.connect(dl);
        o.start(t); o2.start(t); o.stop(t + 3.3); o2.stop(t + 3.3);
      }
    }
    const buf = await ctx.startRendering();
    // take the middle loop: it carries the previous loop's tails, so it wraps seamlessly
    const L = SR * LOOP, out = [buf.getChannelData(0).slice(L, 2 * L), buf.getChannelData(1).slice(L, 2 * L)];
    let pk = 0; out.forEach(c => c.forEach(v => { pk = Math.max(pk, Math.abs(v)); }));
    const gain = .7 / pk;
    const dv = new DataView(new ArrayBuffer(44 + L * 4)), w = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); dv.setUint32(4, 36 + L * 4, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, SR, true); dv.setUint32(28, SR * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, L * 4, true);
    for (let i = 0; i < L; i++) for (let c = 0; c < 2; c++) dv.setInt16(44 + (i * 2 + c) * 2, Math.max(-1, Math.min(1, out[c][i] * gain)) * 32767, true);
    const u8 = new Uint8Array(dv.buffer); let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
    return btoa(s);
  });
  fs.writeFileSync(process.argv[2], Buffer.from(b64, 'base64')); await b.close();
})();
