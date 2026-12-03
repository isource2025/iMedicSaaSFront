/**
 * Promise.withResolvers: Chrome 119+ / Safari 17.4+ / Firefox 121+.
 * Necesario para pdfjs en PCs de hospital con navegadores más viejos.
 */
if (typeof Promise !== 'undefined' && typeof Promise.withResolvers !== 'function') {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (Promise as any).withResolvers = function withResolvers<T = unknown>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}

export {};
