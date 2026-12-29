import { BoundaryValidationError, err, ok, type Result } from './Result';

const REDACTED = '[REDACTED]';
const INSPECT_SYMBOL = Symbol.for('nodejs.util.inspect.custom');
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const BEARER_PATTERN = /(Bearer\s+)[^\s"',;}\]]+/gi;
const UNKEY_TOKEN_PATTERN = /\bunkey_[A-Za-z0-9_-]{4,}\b/g;

export interface RedactableSecret {
	redactFrom(text: string): string;
}

function validateSecretText(
	raw: unknown,
	field: string,
	maxLength: number,
): Result<string, BoundaryValidationError> {
	if (typeof raw !== 'string') {
		return err(new BoundaryValidationError(field, 'must be a non-empty string'));
	}
	const trimmed = raw.trim();
	if (trimmed.length === 0) {
		return err(new BoundaryValidationError(field, 'must not be empty'));
	}
	if (trimmed.length > maxLength) {
		return err(
			new BoundaryValidationError(field, `must be at most ${maxLength} characters`),
		);
	}
	if (CONTROL_CHAR_PATTERN.test(trimmed)) {
		return err(
			new BoundaryValidationError(field, 'must not contain control characters'),
		);
	}
	return ok(trimmed);
}

/**
 * Opaque wrapper for an Unkey root key.
 * Deliberately exposes no stringification or serialization accessor so secrets
 * cannot leak through logs, templates, JSON.stringify, or util.inspect.
 */
export class RootKey implements RedactableSecret {
	readonly #value: string;

	private constructor(value: string) {
		this.#value = value;
	}

	static parse(raw: unknown, field = 'rootKey'): Result<RootKey, BoundaryValidationError> {
		const parsed = validateSecretText(raw, field, 1024);
		if (!parsed.ok) {
			return parsed;
		}
		if (/\s/.test(parsed.value)) {
			return err(new BoundaryValidationError(field, 'must not contain whitespace'));
		}
		return ok(new RootKey(parsed.value));
	}

	toAuthorizationHeader(): string {
		return `Bearer ${this.#value}`;
	}

	redactFrom(text: string): string {
		return text.split(this.#value).join(REDACTED);
	}

	toString(): string {
		return REDACTED;
	}

	toJSON(): string {
		return REDACTED;
	}

	valueOf(): string {
		return REDACTED;
	}

	[INSPECT_SYMBOL](): string {
		return `RootKey(${REDACTED})`;
	}
}

/**
 * Opaque wrapper for an end-user API key passed to keys.verifyKey.
 * Prevents the plaintext key from leaking into validation errors or diagnostics.
 */
export class ApiKeySecret implements RedactableSecret {
	readonly #value: string;

	private constructor(value: string) {
		this.#value = value;
	}

	static parse(raw: unknown, field = 'key'): Result<ApiKeySecret, BoundaryValidationError> {
		const parsed = validateSecretText(raw, field, 512);
		if (!parsed.ok) {
			return parsed;
		}
		return ok(new ApiKeySecret(parsed.value));
	}

	toWireValue(): string {
		return this.#value;
	}

	redactFrom(text: string): string {
		return text.split(this.#value).join(REDACTED);
	}

	toString(): string {
		return REDACTED;
	}

	toJSON(): string {
		return REDACTED;
	}

	valueOf(): string {
		return REDACTED;
	}

	[INSPECT_SYMBOL](): string {
		return `ApiKeySecret(${REDACTED})`;
	}
}

export function redactText(text: string, secrets: readonly RedactableSecret[] = []): string {
	let sanitized = text;
	for (const secret of secrets) {
		sanitized = secret.redactFrom(sanitized);
	}
	sanitized = sanitized.replace(BEARER_PATTERN, `$1${REDACTED}`);
	sanitized = sanitized.replace(UNKEY_TOKEN_PATTERN, REDACTED);
	return sanitized;
}
