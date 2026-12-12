// Zero-dependency offline Web Audio soundscape & breathing phase chime engine.

export type SoundscapeMode = 'off' | 'rain' | 'ocean' | 'wind';

let ctx: AudioContext | null = null;
let activeNodes: AudioNode[] = [];
let masterGain: GainNode | null = null;
let currentMode: SoundscapeMode = 'off';

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function createNoiseBuffer(audioCtx: AudioContext, seconds: number, color: 'brown' | 'pink'): AudioBuffer {
  const bufferSize = audioCtx.sampleRate * seconds;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const out = buffer.getChannelData(0);

  if (color === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      out[i] = (lastOut + 0.02 * white) / 1.02;
      lastOut = out[i];
      out[i] *= 2.4;
    }
  } else {
    // Paul Kellet pink noise approximation for softer rain shimmer
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
      b6 = white * 0.115926;
    }
  }
  return buffer;
}

export function stopCalmSoundscape(): void {
  const now = ctx?.currentTime ?? 0;
  if (masterGain && ctx) {
    try {
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setTargetAtTime(0.0001, now, 0.08);
    } catch {
      // ignore
    }
  }
  const nodesToClean = activeNodes;
  activeNodes = [];
  masterGain = null;
  currentMode = 'off';

  setTimeout(() => {
    for (const node of nodesToClean) {
      try {
        if ('stop' in node && typeof (node as AudioBufferSourceNode).stop === 'function') {
          (node as AudioBufferSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore
      }
    }
  }, 180);
}

export function startCalmSoundscape(mode: Exclude<SoundscapeMode, 'off'> = 'rain'): void {
  if (currentMode === mode && activeNodes.length > 0) return;
  stopCalmSoundscape();

  const audioCtx = ensureContext();
  if (!audioCtx) return;

  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
  gain.connect(audioCtx.destination);
  masterGain = gain;
  currentMode = mode;

  const created: AudioNode[] = [gain];

  if (mode === 'rain') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 3, 'pink');
    src.loop = true;

    const lowpass = audioCtx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 1100;

    const highpass = audioCtx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 180;

    src.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(gain);
    src.start();

    gain.gain.exponentialRampToValueAtTime(0.22, audioCtx.currentTime + 0.6);
    created.push(src, highpass, lowpass);
  } else if (mode === 'ocean') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 4, 'brown');
    src.loop = true;

    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    const waveGain = audioCtx.createGain();
    waveGain.gain.value = 0.55;

    // Gentle 10-second ocean surf swell LFO
    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.1;
    const lfoDepth = audioCtx.createGain();
    lfoDepth.gain.value = 0.35;

    lfo.connect(lfoDepth);
    lfoDepth.connect(waveGain.gain);

    src.connect(filter);
    filter.connect(waveGain);
    waveGain.connect(gain);

    src.start();
    lfo.start();
    gain.gain.exponentialRampToValueAtTime(0.28, audioCtx.currentTime + 0.8);
    created.push(src, filter, waveGain, lfo, lfoDepth);
  } else if (mode === 'wind') {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, 4, 'brown');
    src.loop = true;

    const bandpass = audioCtx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 340;
    bandpass.Q.value = 1.6;

    const lfo = audioCtx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoDepth = audioCtx.createGain();
    lfoDepth.gain.value = 140;
    lfo.connect(lfoDepth);
    lfoDepth.connect(bandpass.frequency);

    src.connect(bandpass);
    bandpass.connect(gain);

    src.start();
    lfo.start();
    gain.gain.exponentialRampToValueAtTime(0.24, audioCtx.currentTime + 0.8);
    created.push(src, bandpass, lfo, lfoDepth);
  }

  activeNodes = created;
}

/**
 * Plays a soft warm harmonic bell tone on breathing phase transitions so users can close their eyes.
 */
export function playBreathChime(phase: 'in' | 'hold' | 'out'): void {
  const audioCtx = ensureContext();
  if (!audioCtx) return;

  const freqMap: Record<'in' | 'hold' | 'out', number> = {
    in: 396, // calm G4-ish warm tone
    hold: 440, // gentle A4 sustain
    out: 330 // settling E4 release
  };

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const env = audioCtx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freqMap[phase], now);

  env.gain.setValueAtTime(0.0001, now);
  env.gain.exponentialRampToValueAtTime(0.06, now + 0.06);
  env.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);

  osc.connect(env);
  env.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.8);
}

/**
 * Subtle tactile pulse on supported mobile browsers.
 */
export function triggerSubtleHaptic(pattern: number | number[] = 12): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // ignore unsupported or blocked haptics
    }
  }
}
