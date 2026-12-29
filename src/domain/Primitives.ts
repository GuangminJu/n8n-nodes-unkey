import { BoundaryValidationError, err, ok, type Result } from './Result';
import { RootKey } from './Secrets';

export const DEFAULT_UNKEY_BASE_URL = 'https://api.unkey.com';
export const MAX_UNIX_MS = 4_102_444_800_000;
export const MAX_INT64_SAFE = Number.MAX_SAFE_INTEGER;

export class BaseUrl {
	readonly #normalized: string;

	private constructor(normalized: string) {
		this.#normalized = normalized;
	}

	static parse(raw: unknown, field = 'baseUrl'): Result<BaseUrl, BoundaryValidationError> {
		const input =
			raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')
				? DEFAULT_UNKEY_BASE_URL
				: raw;

		if (typeof input !== 'string') {
			return err(new BoundaryValidationError(field, 'must be a string URL'));
		}

		let parsed: URL;
		try {
			parsed = new URL(input.trim());
		} catch {
			return err(new BoundaryValidationError(field, 'must be a valid HTTP or HTTPS URL'));
		}

		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return err(
				new BoundaryValidationError(field, 'must use http: or https: protocol'),
			);
		}
		if (parsed.username !== '' || parsed.password !== '') {
			return err(
				new BoundaryValidationError(field, 'must not contain embedded credentials'),
			);
		}
		if (parsed.search !== '' || parsed.hash !== '') {
			return err(
				new BoundaryValidationError(field, 'must not contain query parameters or fragments'),
			);
		}

		const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
		return ok(new BaseUrl(normalized));
	}

	resolve(endpointPath: string): string {
		const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
		return `${this.#normalized}${cleanPath}`;
	}

	get value(): string {
		return this.#normalized;
	}
}

export interface UnkeyConfig {
	readonly baseUrl: BaseUrl;
	readonly rootKey: RootKey;
}

export function parseUnkeyConfig(raw: {
	readonly baseUrl?: unknown;
	readonly rootKey?: unknown;
}): Result<UnkeyConfig, BoundaryValidationError> {
	const baseUrl = BaseUrl.parse(raw.baseUrl);
	if (!baseUrl.ok) {
		return baseUrl;
	}
	const rootKey = RootKey.parse(raw.rootKey);
	if (!rootKey.ok) {
		return rootKey;
	}
	return ok({ baseUrl: baseUrl.value, rootKey: rootKey.value });
}

export interface StringConstraint {
	readonly minLength: number;
	readonly maxLength: number;
	readonly pattern?: RegExp;
	readonly patternDescription?: string;
}

export function parseConstrainedString(
	raw: unknown,
	field: string,
	constraint: StringConstraint,
): Result<string, BoundaryValidationError> {
	if (typeof raw !== 'string') {
		return err(new BoundaryValidationError(field, 'must be a string'));
	}
	const value = raw.trim();
	if (value.length < constraint.minLength) {
		return err(
			new BoundaryValidationError(
				field,
				`must be at least ${constraint.minLength} character(s)`,
			),
		);
	}
	if (value.length > constraint.maxLength) {
		return err(
			new BoundaryValidationError(
				field,
				`must be at most ${constraint.maxLength} characters`,
			),
		);
	}
	if (constraint.pattern && !constraint.pattern.test(value)) {
		return err(
			new BoundaryValidationError(
				field,
				constraint.patternDescription ?? 'contains invalid characters',
			),
		);
	}
	return ok(value);
}

export interface IntConstraint {
	readonly min: number;
	readonly max: number;
}

export function parseBoundedInteger(
	raw: unknown,
	field: string,
	constraint: IntConstraint,
): Result<number, BoundaryValidationError> {
	let numeric: number;
	if (typeof raw === 'number') {
		numeric = raw;
	} else if (typeof raw === 'string' && raw.trim() !== '') {
		numeric = Number(raw.trim());
	} else {
		return err(new BoundaryValidationError(field, 'must be an integer'));
	}

	if (!Number.isInteger(numeric)) {
		return err(new BoundaryValidationError(field, 'must be an integer'));
	}
	if (numeric < constraint.min || numeric > constraint.max) {
		return err(
			new BoundaryValidationError(
				field,
				`must be between ${constraint.min} and ${constraint.max}`,
			),
		);
	}
	return ok(numeric);
}

export function parseBoolean(
	raw: unknown,
	field: string,
): Result<boolean, BoundaryValidationError> {
	if (typeof raw !== 'boolean') {
		return err(new BoundaryValidationError(field, 'must be a boolean'));
	}
	return ok(raw);
}

export function parseJsonObject(
	raw: unknown,
	field: string,
	maxProperties = 100,
): Result<Record<string, unknown>, BoundaryValidationError> {
	let candidate: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === '') {
			return err(new BoundaryValidationError(field, 'must be a valid JSON object'));
		}
		try {
			candidate = JSON.parse(trimmed) as unknown;
		} catch {
			return err(new BoundaryValidationError(field, 'must be valid JSON'));
		}
	}

	if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
		return err(new BoundaryValidationError(field, 'must be a JSON object'));
	}

	const entries = Object.entries(candidate as Record<string, unknown>);
	if (entries.length > maxProperties) {
		return err(
			new BoundaryValidationError(
				field,
				`must contain at most ${maxProperties} properties`,
			),
		);
	}
	return ok(Object.fromEntries(entries));
}

export interface StringListConstraint {
	readonly minItems?: number;
	readonly maxItems: number;
	readonly item: StringConstraint;
}

export function parseStringList(
	raw: unknown,
	field: string,
	constraint: StringListConstraint,
): Result<string[], BoundaryValidationError> {
	let items: unknown[];
	if (Array.isArray(raw)) {
		items = raw;
	} else if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === '') {
			items = [];
		} else {
			items = trimmed.split(',').map((part) => part.trim()).filter((part) => part !== '');
		}
	} else {
		return err(
			new BoundaryValidationError(
				field,
				'must be a list of strings or a comma-separated string',
			),
		);
	}

	if (constraint.minItems !== undefined && items.length < constraint.minItems) {
		return err(
			new BoundaryValidationError(
				field,
				`must contain at least ${constraint.minItems} item(s)`,
			),
		);
	}
	if (items.length > constraint.maxItems) {
		return err(
			new BoundaryValidationError(
				field,
				`must contain at most ${constraint.maxItems} items`,
			),
		);
	}

	const validated: string[] = [];
	for (let i = 0; i < items.length; i++) {
		const parsed = parseConstrainedString(items[i], `${field}[${i}]`, constraint.item);
		if (!parsed.ok) {
			return parsed;
		}
		validated.push(parsed.value);
	}
	return ok(validated);
}

export function parseUnixMs(
	raw: unknown,
	field: string,
): Result<number, BoundaryValidationError> {
	if (typeof raw === 'number') {
		return parseBoundedInteger(raw, field, { min: 0, max: MAX_UNIX_MS });
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === '') {
			return err(new BoundaryValidationError(field, 'must be a timestamp in milliseconds or ISO-8601 date'));
		}
		if (/^\d+$/.test(trimmed)) {
			return parseBoundedInteger(Number(trimmed), field, { min: 0, max: MAX_UNIX_MS });
		}
		const epochMs = Date.parse(trimmed);
		if (Number.isNaN(epochMs)) {
			return err(
				new BoundaryValidationError(
					field,
					'must be a valid Unix millisecond timestamp or ISO-8601 date',
				),
			);
		}
		return parseBoundedInteger(Math.trunc(epochMs), field, { min: 0, max: MAX_UNIX_MS });
	}
	return err(
		new BoundaryValidationError(
			field,
			'must be a Unix millisecond timestamp or ISO-8601 date',
		),
	);
}
