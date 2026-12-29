// Minimal Web Audio test double: records nodes, connections and parameter automation.

export class FakeParam {
  value: number;
  readonly calls: { method: string; value: number; time: number }[] = [];
  constructor(v = 0) {
    this.value = v;
  }
  private rec(method: string, value: number, time: number): this {
    this.calls.push({ method, value, time });
    this.value = value;
    return this;
  }
  setValueAtTime(v: number, t: number) {
    return this.rec('setValueAtTime', v, t);
  }
  setTargetAtTime(v: number, t: number) {
    return this.rec('setTargetAtTime', v, t);
  }
  linearRampToValueAtTime(v: number, t: number) {
    return this.rec('linearRampToValueAtTime', v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    return this.rec('exponentialRampToValueAtTime', v, t);
  }
  cancelScheduledValues() {
    return this;
  }
}

export class FakeNode {
  readonly outputs: FakeNode[] = [];
  started: number | null = null;
  stopped: number | null = null;
  constructor(readonly kind: string, readonly ctx: FakeAudioContext) {
    ctx.nodes.push(this);
  }
  connect<T extends FakeNode>(n: T): T {
    this.outputs.push(n);
    return n;
  }
  disconnect() {}
  start(t = 0) {
    this.started = t;
  }
  stop(t = 0) {
    this.stopped = t;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super('gain', ctx);
  }
}
export class FakeOsc extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeParam(440);
  constructor(ctx: FakeAudioContext) {
    super('osc', ctx);
  }
}
export class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super('filter', ctx);
  }
}
export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  constructor(ctx: FakeAudioContext) {
    super('noise', ctx);
  }
}

export class FakeAudioContext {
  readonly nodes: FakeNode[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  resumed = 0;
  readonly destination: FakeNode;
  constructor() {
    this.destination = new FakeNode('destination', this);
  }
  createGain() {
    return new FakeGain(this);
  }
  createOscillator() {
    return new FakeOsc(this);
  }
  createBiquadFilter() {
    return new FakeFilter(this);
  }
  createBufferSource() {
    return new FakeBufferSource(this);
  }
  createBuffer(_ch: number, len: number) {
    const data = new Float32Array(len);
    return { getChannelData: () => data, length: len };
  }
  resume() {
    this.resumed++;
    this.state = 'running';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  /** Gain nodes connected directly to the destination (the master). */
  master(): FakeGain {
    return this.nodes.find((n) => n instanceof FakeGain && n.outputs.includes(this.destination)) as FakeGain;
  }
  /** Bus gains feeding the master, in creation order: [effects, music]. */
  buses(): FakeGain[] {
    const m = this.master();
    return this.nodes.filter((n) => n instanceof FakeGain && n.outputs.includes(m)) as FakeGain[];
  }
  /** Oscillators and noise sources started at or after a given node index. */
  sourcesSince(index: number): FakeNode[] {
    return this.nodes.slice(index).filter((n) => (n.kind === 'osc' || n.kind === 'noise') && n.started !== null);
  }
}

/** Timer stand-in: tick() runs the registered interval callback once. */
export function fakeTimers() {
  const fns: (() => void)[] = [];
  let cleared = 0;
  return {
    setInterval: (fn: () => void) => {
      fns.push(fn);
      return fns.length;
    },
    clearInterval: () => {
      cleared++;
    },
    tick: () => fns.forEach((f) => f()),
    get registered() {
      return fns.length;
    },
    get cleared() {
      return cleared;
    },
  };
}
