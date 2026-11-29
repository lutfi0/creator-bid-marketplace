/** An error the client caused or can act on. Everything else is a 500 and is logged. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string): ApiError => new ApiError(404, 'not_found', `${what} was not found.`);
export const conflict = (code: string, message: string, details?: unknown): ApiError =>
  new ApiError(409, code, message, details);
export const invalid = (code: string, message: string, details?: unknown): ApiError =>
  new ApiError(422, code, message, details);
