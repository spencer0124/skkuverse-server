import { Stop } from "./output/answer";

const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/** A signal that asks the program to end. It ends once it can say what is stored. */
export class Interruption {
  #stop: Stop | null = null;
  #isHandedOver = false;
  #reject: (stop: Stop) => void = () => undefined;
  readonly #stopped = new Promise<never>((_, reject) => {
    this.#reject = reject;
  });

  constructor() {
    this.#stopped.catch(() => undefined);
  }

  get stop(): Stop | null {
    return this.#stop;
  }

  listen(): void {
    for (const signal of SIGNALS) process.on(signal, () => this.interrupt(signal));
  }

  interrupt(signal: string): void {
    if (this.#stop !== null) return;
    this.#stop = new Stop({ answer: "failed", why: `it was stopped by ${signal}` });
    this.#reject(this.#stop);
  }

  throwIfStopped(): void {
    if (this.#stop !== null) throw this.#stop;
  }

  /** Whoever takes over tells what the signal left; until then nothing is written, and the program can end at once. */
  handOver(): void {
    this.throwIfStopped();
    this.#isHandedOver = true;
  }

  orStopped<T>(work: Promise<T>): Promise<T> {
    return Promise.race([work, this.#stopped]);
  }

  unlessHandedOver<T>(work: Promise<T>): Promise<T> {
    return this.orStopped(work).catch((error: unknown) => {
      if (error === this.#stop && this.#isHandedOver) return work;
      throw error;
    });
  }
}
