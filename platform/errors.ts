/** An expected, user-presentable failure. Throwing it inside a transaction rolls the transaction back. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export type ActionResult<T = undefined> =
  | { success: true; data: T }
  | { success: false; error: string; code?: string };

export const ok = <T>(data: T): ActionResult<T> => ({ success: true, data });
export const fail = (error: string, code?: string): ActionResult<never> => ({
  success: false,
  error,
  code,
});
