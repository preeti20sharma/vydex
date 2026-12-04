/** Thrown by every API surface that is reserved for a future native release. */
export class NotImplementedError extends Error {
  readonly code = 'not_implemented';

  constructor(feature: string, detail: string) {
    super(`${feature} is not available in this preview SDK. ${detail}`);
    this.name = 'NotImplementedError';
  }
}
