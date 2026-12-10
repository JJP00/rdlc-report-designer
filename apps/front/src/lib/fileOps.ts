interface InFlight {
  kind: string;
  promise: Promise<boolean>;
}

export interface SessionOps {
  isBusy(sessionId: string): boolean;
  busyIds(): string[];
  pending(sessionId: string): Promise<boolean> | undefined;
  run(
    sessionId: string,
    kind: string,
    task: () => Promise<boolean>,
    options?: { join?: boolean },
  ): Promise<boolean>;
}

export function createSessionOps(): SessionOps {
  const inFlight = new Map<string, InFlight>();
  return {
    isBusy: (sessionId) => inFlight.has(sessionId),
    busyIds: () => [...inFlight.keys()],
    pending: (sessionId) => inFlight.get(sessionId)?.promise,
    run(sessionId, kind, task, options) {
      const current = inFlight.get(sessionId);
      if (current && options?.join) return current.promise;
      const started = current
        ? current.promise.then(
            () => task(),
            () => task(),
          )
        : task();
      const entry: InFlight = { kind, promise: started };
      const settled = started.finally(() => {
        if (inFlight.get(sessionId) === entry) inFlight.delete(sessionId);
      });
      settled.catch(() => {});
      inFlight.set(sessionId, entry);
      return started;
    },
  };
}

export interface SerialQueue {
  enqueue(job: () => Promise<void>): boolean;
  isBusy(): boolean;
  pending(): number;
}

export function createSerialQueue(): SerialQueue {
  const jobs: Array<() => Promise<void>> = [];
  let running = false;

  async function drain(): Promise<void> {
    running = true;
    try {
      for (let job = jobs.shift(); job !== undefined; job = jobs.shift()) {
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop
          await job();
        } catch {}
      }
    } finally {
      running = false;
    }
  }

  return {
    enqueue(job) {
      const startsNow = !running;
      jobs.push(job);
      if (startsNow) void drain();
      return startsNow;
    },
    isBusy: () => running,
    pending: () => jobs.length,
  };
}

export interface BusyOperation {
  id: number;
  sessionId: string | null;
  label: string;
}

export function visibleBusyLabel(
  operations: readonly BusyOperation[],
  activeSessionId: string | null,
): string | null {
  const own = operations.find((op) => op.sessionId !== null && op.sessionId === activeSessionId);
  if (own) return own.label;
  return operations.find((op) => op.sessionId === null)?.label ?? null;
}
