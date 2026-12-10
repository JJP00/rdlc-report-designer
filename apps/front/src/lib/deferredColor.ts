export interface DeferredCommit {
  schedule(value: string): void;
  flush(): void;
  cancel(): void;
}

export function createDeferredCommit(
  delay: number,
  commit: (value: string) => void,
): DeferredCommit {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: string | null = null;

  const stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const deliver = (): void => {
    const next = pending;
    pending = null;
    if (next !== null) commit(next);
  };

  return {
    schedule(value) {
      pending = value;
      stop();
      timer = setTimeout(() => {
        timer = null;
        deliver();
      }, delay);
    },
    flush() {
      stop();
      deliver();
    },
    cancel() {
      stop();
      pending = null;
    },
  };
}
