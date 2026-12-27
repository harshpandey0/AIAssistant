import { TimeoutError } from '../errors/AppError.js';

/**
 * Executes an async operation with a strict timeout and optional AbortSignal linkage.
 */
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  label = 'Operation',
  externalSignal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error(`${label} aborted`));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new TimeoutError(`${label} was cancelled`, 'ABORTED');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(new TimeoutError(`${label} timed out after ${timeoutMs}ms`));
      reject(new TimeoutError(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}
