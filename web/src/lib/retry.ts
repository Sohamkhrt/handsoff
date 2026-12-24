/**
 * Public servers turn requests away when they arrive too fast, so try again
 * after a growing pause. Only for reads: repeating them changes nothing.
 */
export async function withRetry<T>(request: () => Promise<T>, attempts = 5, baseMs = 500): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request();
    } catch (e) {
      if (attempt >= attempts) throw e;
      // The random part stops parallel requests retrying in step.
      await new Promise((resolve) => setTimeout(resolve, baseMs * 2 ** (attempt - 1) * (1 + Math.random())));
    }
  }
}
