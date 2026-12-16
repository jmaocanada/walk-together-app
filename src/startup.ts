export const startupTimeout = 12000;

// Firebase's callable timeout starts after token lookup. Bound the entire startup read.
export async function withStartupTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: number | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('startup-timeout')), startupTimeout);
  });
  try {
    return await Promise.race([request, deadline]);
  } finally {
    window.clearTimeout(timer);
  }
}
