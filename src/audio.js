// [과제 목적] 사인파 합성 효과음을 재생하고 같은 표본을 PCM WAV로 저장한다.
const Sound = (() => {
  const rate = 44100;
  const presets = {
    wood: { length: 0.11, from: 270, to: 85 },
    stone: { length: 0.13, from: 156, to: 52 },
    dash: { length: 0.17, from: 470, to: 1220 },
    collect: { length: 0.24, from: 580, to: 980 },
    launch: { length: 0.32, from: 340, to: 970 },
    hit: { length: 0.16, from: 185, to: 55 },
    success: { length: 0.78, notes: [523.25, 659.25, 783.99] },
  };
  let context,
    muted = false;
  function samples(name) {
    const spec = presets[name],
      n = Math.round(rate * spec.length),
      pcm = new Int16Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n,
        part = spec.notes ? (u * 3) % 1 : u;
      const f = spec.notes ? spec.notes[Math.floor(u * 3)] : spec.from + (spec.to - spec.from) * u;
      phase += (2 * Math.PI * f) / rate;
      const envelope = Math.min(1, part / 0.035) * Math.pow(1 - part, 1.7);
      pcm[i] = Math.round(10500 * envelope * Math.sin(phase));
    }
    return pcm;
  }
  function wave(pcm) {
    const buffer = new ArrayBuffer(44 + 2 * pcm.length),
      view = new DataView(buffer);
    const label = (offset, str) =>
      [...str].forEach((s, i) => view.setUint8(offset + i, s.charCodeAt(0)));
    label(0, 'RIFF');
    view.setUint32(4, buffer.byteLength - 8, true);
    label(8, 'WAVE');
    label(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, 2 * rate, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    label(36, 'data');
    view.setUint32(40, pcm.length * 2, true);
    pcm.forEach((s, i) => view.setInt16(44 + i * 2, s, true));
    return buffer;
  }
  function unlock() {
    try {
      context ||= new AudioContext();
      if (context.state === 'suspended') context.resume().catch(() => {});
    } catch {}
  }
  function play(name) {
    if (!context || muted) return;
    const pcm = samples(name),
      buffer = context.createBuffer(1, pcm.length, rate);
    const channel = buffer.getChannelData(0);
    pcm.forEach((s, i) => (channel[i] = s / 32768));
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
  }
  return {
    rate,
    samples,
    wave,
    unlock,
    play,
    setMuted(value) {
      muted = value;
    },
  };
})();
if (typeof module !== 'undefined') module.exports = Sound;
