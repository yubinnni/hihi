// [과제 목적] 사인파 합성 효과음을 재생하고 같은 표본을 PCM WAV로 저장한다.
const Sound = (() => {
  const rate = 44100; // [1강] 표본화 주파수 [Hz]: 1초에 44,100개 표본
  // 효과음 설정: length는 길이[s], from→to는 시작·끝 주파수[Hz].
  // 높아지는 소리(발사·돌진·회수)는 경쾌하게, 낮아지는 소리(나무·돌·충돌)는 무겁게 들린다.
  // 성공음은 도·미·솔(C5 523.25 Hz, E5 659.25 Hz, G5 783.99 Hz)을 차례로 낸다.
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
  // [1강 사인파] 효과음 표본을 16비트 정수 배열로 만든다.
  function samples(name) {
    const spec = presets[name],
      n = Math.round(rate * spec.length),
      pcm = new Int16Array(n);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const u = i / n,
        part = spec.notes ? (u * 3) % 1 : u;
      const f = spec.notes ? spec.notes[Math.floor(u * 3)] : spec.from + (spec.to - spec.from) * u;
      // 주파수가 계속 바뀌므로 sin(2πft) 대신 위상을 누적한다(주파수를 시간에 대해 적분).
      // 이렇게 해야 주파수가 변해도 파형이 끊기지 않고 '딱' 소리가 나지 않는다.
      phase += (2 * Math.PI * f) / rate;
      // 포락선: 처음 3.5% 동안 소리를 키우고(어택) 이후 (1 - u)^1.7로 줄인다(감쇠).
      const envelope = Math.min(1, part / 0.035) * Math.pow(1 - part, 1.7);
      // 진폭 10500은 16비트 최댓값 32767의 약 32%다. 소리가 겹쳐도 범위를 넘지 않도록 여유를 둔 크기다.
      pcm[i] = Math.round(10500 * envelope * Math.sin(phase));
    }
    return pcm;
  }
  // [1강 WAV] 44바이트 헤더 + PCM 데이터로 WAV 파일을 만든다. 모든 숫자는 리틀 엔디언(true)으로 쓴다.
  function wave(pcm) {
    const buffer = new ArrayBuffer(44 + 2 * pcm.length),
      view = new DataView(buffer);
    const label = (offset, str) =>
      [...str].forEach((s, i) => view.setUint8(offset + i, s.charCodeAt(0)));
    label(0, 'RIFF');
    view.setUint32(4, buffer.byteLength - 8, true); // 이 위치 뒤의 파일 크기
    label(8, 'WAVE');
    label(12, 'fmt ');
    view.setUint32(16, 16, true); // fmt 청크 크기 (PCM은 16)
    view.setUint16(20, 1, true); // 오디오 형식 1 = 압축 없는 PCM
    view.setUint16(22, 1, true); // 채널 수 1 = 모노
    view.setUint32(24, rate, true); // 표본화 주파수 44100 Hz
    view.setUint32(28, 2 * rate, true); // 초당 바이트 = 44100 × 2바이트
    view.setUint16(32, 2, true); // 표본 하나의 바이트 수 (모노 16비트 = 2)
    view.setUint16(34, 16, true); // 비트 깊이 16
    label(36, 'data');
    view.setUint32(40, pcm.length * 2, true); // 실제 소리 데이터 크기 [바이트]
    pcm.forEach((s, i) => view.setInt16(44 + i * 2, s, true));
    return buffer;
  }
  // 브라우저는 사용자가 클릭하기 전에는 소리를 막으므로, 첫 조작 때 AudioContext를 만들거나 깨운다.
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
    // Web Audio는 -1~1 실수를 쓰므로 16비트 정수를 32768로 나눠 바꾼다.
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
