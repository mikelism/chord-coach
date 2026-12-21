// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Synth } from './synth';
import { NoteBus } from '../input/noteBus';

function makeAudioParam(initial = 0) {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
  };
}

function makeFakeAudioContextClass(opts: { rejectNumericHint?: boolean } = {}) {
  const createdOptions: AudioContextOptions[] = [];
  const oscillators: Array<{
    type: string;
    frequency: ReturnType<typeof makeAudioParam>;
    detune: ReturnType<typeof makeAudioParam>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }> = [];
  const gains: Array<{
    gain: ReturnType<typeof makeAudioParam>;
    connect: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];
  const shapers: Array<{
    curve: Float32Array | null;
    oversample: OverSampleType;
    connect: ReturnType<typeof vi.fn>;
  }> = [];
  const createDynamicsCompressor = vi.fn();

  class FakeAudioContext {
    state: AudioContextState = 'running';
    currentTime = 1;
    baseLatency = 0.005;
    outputLatency = 0.015;
    destination = {};
    resume = vi.fn().mockResolvedValue(undefined);
    getOutputTimestamp = vi.fn(() => ({ contextTime: 0, performanceTime: 0 }));
    createDynamicsCompressor = createDynamicsCompressor;

    constructor(options: AudioContextOptions = {}) {
      createdOptions.push(options);
      if (opts.rejectNumericHint && typeof options.latencyHint === 'number') {
        throw new TypeError('Unsupported numeric latencyHint');
      }
    }

    createGain() {
      const node = {
        gain: makeAudioParam(1),
        connect: vi.fn((dest: unknown) => dest),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    }

    createOscillator() {
      let stopped = false;
      const node = {
        type: 'sine',
        frequency: makeAudioParam(440),
        detune: makeAudioParam(0),
        start: vi.fn(),
        stop: vi.fn(() => {
          if (stopped) throw new DOMException('Cannot call stop more than once', 'InvalidStateError');
          stopped = true;
        }),
        connect: vi.fn((dest: unknown) => dest),
        onended: null as (() => void) | null,
      };
      oscillators.push(node);
      return node;
    }

    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: makeAudioParam(1000),
        Q: makeAudioParam(1),
        connect: vi.fn((dest: unknown) => dest),
      };
    }

    createWaveShaper() {
      const node = {
        curve: null as Float32Array | null,
        oversample: 'none' as OverSampleType,
        connect: vi.fn((dest: unknown) => dest),
      };
      shapers.push(node);
      return node;
    }
  }

  return { FakeAudioContext, createdOptions, oscillators, gains, shapers, createDynamicsCompressor };
}

afterEach(() => {
  Reflect.deleteProperty(window, 'AudioContext');
  vi.restoreAllMocks();
});

describe('Synth low-latency audio pipeline', () => {
  it('requests latencyHint: 0 and uses a zero-latency waveshaper limiter instead of DynamicsCompressor', () => {
    const mock = makeFakeAudioContextClass();
    Object.defineProperty(window, 'AudioContext', { value: mock.FakeAudioContext, configurable: true });

    const s = new Synth();
    s.ensure();

    expect(mock.createdOptions).toEqual([{ latencyHint: 0 }]);
    expect(mock.createDynamicsCompressor).not.toHaveBeenCalled();
    expect(mock.shapers).toHaveLength(1);
    const shaper = mock.shapers[0];
    expect(shaper.oversample).toBe('none');
    expect(shaper.curve).not.toBeNull();
    const curve = shaper.curve!;
    const mid = (curve.length - 1) / 2;
    // Exact zero at center, linear unity gain inside +/-0.72, smoothly capped < 1.0 at overload.
    expect(curve[mid]).toBe(0);
    // u = 0.25 => x = 0.50 (inside linear zone) => y = 0.50
    expect(curve[Math.round(mid + mid * 0.25)]).toBeCloseTo(0.5, 3);
    expect(curve[curve.length - 1]).toBeLessThan(1);
    expect(curve[curve.length - 1]).toBeGreaterThan(0.99);
    expect(curve[0]).toBeGreaterThan(-1);
    expect(curve[0]).toBeLessThan(-0.99);
  });

  it('falls back to interactive latencyHint if numeric 0 is rejected', () => {
    const mock = makeFakeAudioContextClass({ rejectNumericHint: true });
    Object.defineProperty(window, 'AudioContext', { value: mock.FakeAudioContext, configurable: true });

    const s = new Synth();
    expect(s.ensure()).not.toBeNull();
    expect(mock.createdOptions).toEqual([{ latencyHint: 0 }, { latencyHint: 'interactive' }]);
  });

  it('stops EP oscillators cleanly once on release and disconnects the voice on end', () => {
    const mock = makeFakeAudioContextClass();
    Object.defineProperty(window, 'AudioContext', { value: mock.FakeAudioContext, configurable: true });

    const s = new Synth();
    s.preset = 'ep';
    s.noteOn(60, 100);
    expect(mock.oscillators).toHaveLength(3);
    // Oscillators are running and not pre-stopped, so release() can stop them cleanly.
    for (const osc of mock.oscillators) expect(osc.stop).not.toHaveBeenCalled();

    s.noteOff(60);
    for (const osc of mock.oscillators) {
      expect(osc.stop).toHaveBeenCalledTimes(1);
      expect(osc.stop).toHaveBeenCalledWith(1.45);
    }

    // Triggering carrier.onended disconnects the voice amp from the monitor bus.
    const voiceAmp = mock.gains[3]; // 0=master, 1=monitorBus, 2=backingBus, 3=voice amp
    expect(voiceAmp.disconnect).not.toHaveBeenCalled();
    mock.oscillators[0].onended?.();
    expect(voiceAmp.disconnect).toHaveBeenCalledTimes(1);
  });

  it('computes audible outputTime from getOutputTimestamp or baseLatency + outputLatency', () => {
    const mock = makeFakeAudioContextClass();
    Object.defineProperty(window, 'AudioContext', { value: mock.FakeAudioContext, configurable: true });

    const s = new Synth();
    const ctx = s.ensure() as unknown as InstanceType<typeof mock.FakeAudioContext>;
    ctx.currentTime = 2.0;

    // Fallback when getOutputTimestamp returns 0: currentTime - baseLatency (0.005) - outputLatency (0.015)
    expect(s.outputTime()).toBeCloseTo(1.98, 5);

    // When getOutputTimestamp is populated, align using eventPerformanceTime (e.g. MIDI timeStamp)
    vi.spyOn(performance, 'now').mockReturnValue(500);
    ctx.getOutputTimestamp.mockReturnValue({ contextTime: 1.95, performanceTime: 490 });
    // Event arrived at 495 ms (5 ms after timestamp) -> 1.955 s
    expect(s.outputTime(495)).toBeCloseTo(1.955, 5);
    // Current audible time (500 ms -> 10 ms after timestamp) -> 1.96 s
    expect(s.outputTime()).toBeCloseTo(1.96, 5);
    // Out-of-range bogus event timestamp is ignored in favor of performance.now()
    expect(s.outputTime(1_700_000_000_000)).toBeCloseTo(1.96, 5);
  });
});

describe('NoteBus priority dispatch and timestamps', () => {
  it('runs priority audio listeners before normal listeners regardless of registration order', () => {
    const bus = new NoteBus();
    const order: string[] = [];
    const seenTimes: number[] = [];

    bus.onEvent((e) => {
      order.push('mode');
      seenTimes.push(e.time);
    });
    bus.onEvent(
      (e) => {
        order.push('audio');
        seenTimes.push(e.time);
      },
      { priority: true },
    );

    bus.noteOn(60, 100, 'midi', 123.45);
    expect(order).toEqual(['audio', 'mode']);
    expect(seenTimes).toEqual([123.45, 123.45]);
  });
});
