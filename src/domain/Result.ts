export interface Ok<T> {
	readonly ok: true;
	readonly value: T;
}

export interface Err<E> {
	readonly ok: false;
	readonly error: E;
}

export type Result<T, E> = Ok<T> | Err<E>;

export function ok<T>(value: T): Ok<T> {
	return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
	return { ok: false, error };
}

export function assertNever(value: never): never {
	throw new Error(`Unhandled discriminated union member: ${String(value)}`);
}

export class BoundaryValidationError extends Error {
	readonly field: string;
	readonly reason: string;

	constructor(field: string, reason: string) {
		super(`Invalid ${field}: ${reason}`);
		this.name = 'BoundaryValidationError';
		this.field = field;
		this.reason = reason;
		Object.setPrototypeOf(this, new.target.prototype);
	}
}
