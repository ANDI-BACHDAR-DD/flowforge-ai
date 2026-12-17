/** A step failed for a reason the owner of the workflow can understand. The message is shown to them as is. */
export class StepError extends Error {
  constructor(message: string, readonly retryable = false, readonly waitMs?: number) {
    super(message);
  }
}

const ATTEMPTS = 3;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Tries up to three times, but only for failures that can pass by themselves, such as a timeout or a 503.
 * The pause doubles each time, with some randomness so that many runs do not all come back at the same moment.
 */
export async function withRetry<T>(work: () => Promise<T>, baseMs = 800): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof StepError) || !error.retryable) throw error;
      if (attempt === ATTEMPTS) throw new StepError(`${error.message.replace(/\.$/, "")} setelah ${ATTEMPTS} percobaan.`);
      await wait(error.waitMs ?? baseMs * 2 ** (attempt - 1) * (0.75 + Math.random() / 2));
    }
  }
}
