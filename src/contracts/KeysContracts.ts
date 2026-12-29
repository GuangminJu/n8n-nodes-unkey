import {
	MAX_INT64_SAFE,
	parseBoolean,
	parseBoundedInteger,
	parseConstrainedString,
	parseJsonObject,
	parseStringList,
	parseUnixMs,
} from '../domain/Primitives';
import { BoundaryValidationError, err, ok, type Result } from '../domain/Result';
import { ApiKeySecret } from '../domain/Secrets';
import { parseRatelimitRuleList, type RatelimitRuleInput, type RatelimitRuleResponse } from './RatelimitRule';

const ID_PATTERN = /^[a-zA-Z0-9_]+$/;
const EXTERNAL_ID_PATTERN = /^[a-zA-Z0-9_.-]+$/;
const PERMISSION_PATTERN = /^[a-zA-Z0-9_:\-.*]+$/;

export type CreditRefillInterval = 'daily' | 'monthly';

export interface KeyCreditsRefillInput {
	readonly interval: CreditRefillInterval;
	readonly amount: number;
	readonly refillDay?: number;
}

export interface KeyCreditsInput {
	readonly remaining: number | null;
	readonly refill?: KeyCreditsRefillInput;
}

export interface UpdateKeyCreditsInput {
	readonly remaining?: number | null;
	readonly refill?: KeyCreditsRefillInput | null;
}

export interface CreateKeyRequest {
	readonly apiId: string;
	readonly prefix?: string;
	readonly name?: string;
	readonly byteLength?: number;
	readonly externalId?: string;
	readonly meta?: Record<string, unknown>;
	readonly roles?: readonly string[];
	readonly permissions?: readonly string[];
	readonly expires?: number;
	readonly credits?: KeyCreditsInput;
	readonly ratelimits?: readonly RatelimitRuleInput[];
	readonly enabled?: boolean;
	readonly recoverable?: boolean;
}

export interface CreateKeyResponseData {
	readonly keyId: string;
	readonly key: string;
}

export interface VerifyKeyRatelimitInput {
	readonly name: string;
	readonly cost?: number;
	readonly limit?: number;
	readonly duration?: number;
}

export interface VerifyKeyRequest {
	readonly key: ApiKeySecret;
	readonly tags?: readonly string[];
	readonly permissions?: string;
	readonly credits?: { readonly cost: number };
	readonly ratelimits?: readonly VerifyKeyRatelimitInput[];
	readonly keyspaces?: readonly string[];
	readonly migrationId?: string;
}

export type VerifyKeyCode =
	| 'VALID'
	| 'NOT_FOUND'
	| 'FORBIDDEN'
	| 'INSUFFICIENT_PERMISSIONS'
	| 'USAGE_EXCEEDED'
	| 'RATE_LIMITED'
	| 'DISABLED'
	| 'EXPIRED'
	| (string & {});

export interface VerifyKeyRatelimitData {
	readonly id: string;
	readonly name: string;
	readonly limit: number;
	readonly duration: number;
	readonly reset: number;
	readonly remaining: number;
	readonly autoApply: boolean;
	readonly exceeded: boolean;
}

export interface KeyIdentitySummary {
	readonly id: string;
	readonly externalId: string;
	readonly meta?: Record<string, unknown>;
	readonly ratelimits?: readonly RatelimitRuleResponse[];
}

export interface VerifyKeyResponseData {
	readonly valid: boolean;
	readonly code: VerifyKeyCode;
	readonly keyId?: string;
	readonly keyspaceId?: string;
	readonly name?: string;
	readonly meta?: Record<string, unknown>;
	readonly expires?: number;
	readonly credits?: number;
	readonly enabled?: boolean;
	readonly roles?: readonly string[];
	readonly permissions?: readonly string[];
	readonly identity?: KeyIdentitySummary;
	readonly ratelimits?: readonly VerifyKeyRatelimitData[];
}

export interface UpdateKeyRequest {
	readonly keyId: string;
	readonly name?: string | null;
	readonly externalId?: string | null;
	readonly meta?: Record<string, unknown> | null;
	readonly expires?: number | null;
	readonly credits?: UpdateKeyCreditsInput | null;
	readonly ratelimits?: readonly RatelimitRuleInput[] | null;
	readonly enabled?: boolean;
	readonly roles?: readonly string[];
	readonly permissions?: readonly string[];
}

export interface RevokeKeyRequest {
	readonly keyId: string;
	readonly permanent?: boolean;
}

export interface ListKeysRequest {
	readonly apiId: string;
	readonly limit?: number;
	readonly cursor?: string;
	readonly externalId?: string;
	readonly decrypt?: boolean;
	readonly revalidateKeysCache?: boolean;
}

export interface KeyResponseData {
	readonly keyId: string;
	readonly start: string;
	readonly createdAt: number;
	readonly enabled: boolean;
	readonly name?: string;
	readonly updatedAt?: number;
	readonly lastUsedAt?: number;
	readonly expires?: number;
	readonly meta?: Record<string, unknown>;
	readonly credits?: KeyCreditsInput;
	readonly roles?: readonly string[];
	readonly permissions?: readonly string[];
	readonly ratelimits?: readonly RatelimitRuleResponse[];
	readonly identity?: KeyIdentitySummary;
	readonly plaintext?: string;
}

export type EmptyResponseData = Record<string, never>;

function parseCreditsRefill(
	raw: unknown,
	field: string,
): Result<KeyCreditsRefillInput, BoundaryValidationError> {
	if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
		return err(new BoundaryValidationError(field, 'must be an object'));
	}
	const record = raw as Record<string, unknown>;
	if (record.interval !== 'daily' && record.interval !== 'monthly') {
		return err(
			new BoundaryValidationError(`${field}.interval`, "must be 'daily' or 'monthly'"),
		);
	}
	const amount = parseBoundedInteger(record.amount, `${field}.amount`, {
		min: 1,
		max: MAX_INT64_SAFE,
	});
	if (!amount.ok) {
		return amount;
	}
	if (record.refillDay !== undefined && record.refillDay !== '') {
		if (record.interval === 'daily') {
			return err(
				new BoundaryValidationError(
					`${field}.refillDay`,
					"can only be set when interval is 'monthly'",
				),
			);
		}
		const refillDay = parseBoundedInteger(record.refillDay, `${field}.refillDay`, {
			min: 1,
			max: 31,
		});
		if (!refillDay.ok) {
			return refillDay;
		}
		return ok({
			interval: record.interval,
			amount: amount.value,
			refillDay: refillDay.value,
		});
	}
	return ok({
		interval: record.interval,
		amount: amount.value,
	});
}

function parseCreateKeyCredits(
	raw: unknown,
	field: string,
): Result<KeyCreditsInput, BoundaryValidationError> {
	let candidate: unknown = raw;
	if (typeof raw === 'string') {
		try {
			candidate = JSON.parse(raw) as unknown;
		} catch {
			return err(new BoundaryValidationError(field, 'must be valid JSON'));
		}
	}
	if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
		return err(new BoundaryValidationError(field, 'must be an object'));
	}
	const record = candidate as Record<string, unknown>;
	let remaining: number | null;
	if (record.remaining === null) {
		remaining = null;
	} else {
		const parsedRemaining = parseBoundedInteger(record.remaining, `${field}.remaining`, {
			min: 0,
			max: MAX_INT64_SAFE,
		});
		if (!parsedRemaining.ok) {
			return parsedRemaining;
		}
		remaining = parsedRemaining.value;
	}
	if (record.refill !== undefined) {
		const refill = parseCreditsRefill(record.refill, `${field}.refill`);
		if (!refill.ok) {
			return refill;
		}
		return ok({ remaining, refill: refill.value });
	}
	return ok({ remaining });
}

function parseUpdateKeyCredits(
	raw: unknown,
	field: string,
): Result<UpdateKeyCreditsInput | null, BoundaryValidationError> {
	if (raw === null) {
		return ok(null);
	}
	let candidate: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === 'null') {
			return ok(null);
		}
		try {
			candidate = JSON.parse(trimmed) as unknown;
		} catch {
			return err(new BoundaryValidationError(field, 'must be valid JSON or null'));
		}
	}
	if (candidate === null) {
		return ok(null);
	}
	if (typeof candidate !== 'object' || Array.isArray(candidate)) {
		return err(new BoundaryValidationError(field, 'must be an object or null'));
	}
	const record = candidate as Record<string, unknown>;
	const result: { remaining?: number | null; refill?: KeyCreditsRefillInput | null } = {};
	if ('remaining' in record && record.remaining !== undefined) {
		if (record.remaining === null) {
			result.remaining = null;
		} else {
			const parsed = parseBoundedInteger(record.remaining, `${field}.remaining`, {
				min: 0,
				max: MAX_INT64_SAFE,
			});
			if (!parsed.ok) {
				return parsed;
			}
			result.remaining = parsed.value;
		}
	}
	if ('refill' in record && record.refill !== undefined) {
		if (record.refill === null) {
			result.refill = null;
		} else {
			const refill = parseCreditsRefill(record.refill, `${field}.refill`);
			if (!refill.ok) {
				return refill;
			}
			result.refill = refill.value;
		}
	}
	return ok(result);
}

export function parseCreateKeyInput(
	raw: Record<string, unknown>,
): Result<CreateKeyRequest, BoundaryValidationError> {
	const apiId = parseConstrainedString(raw.apiId, 'apiId', {
		minLength: 3,
		maxLength: 255,
		pattern: ID_PATTERN,
		patternDescription: 'must contain only letters, numbers, and underscores',
	});
	if (!apiId.ok) {
		return apiId;
	}

	const request: {
		apiId: string;
		prefix?: string;
		name?: string;
		byteLength?: number;
		externalId?: string;
		meta?: Record<string, unknown>;
		roles?: string[];
		permissions?: string[];
		expires?: number;
		credits?: KeyCreditsInput;
		ratelimits?: RatelimitRuleInput[];
		enabled?: boolean;
		recoverable?: boolean;
	} = { apiId: apiId.value };

	if (raw.prefix !== undefined && raw.prefix !== '') {
		const prefix = parseConstrainedString(raw.prefix, 'prefix', {
			minLength: 1,
			maxLength: 16,
			pattern: ID_PATTERN,
			patternDescription: 'must contain only letters, numbers, and underscores',
		});
		if (!prefix.ok) return prefix;
		request.prefix = prefix.value;
	}

	if (raw.name !== undefined && raw.name !== '') {
		const name = parseConstrainedString(raw.name, 'name', {
			minLength: 1,
			maxLength: 255,
		});
		if (!name.ok) return name;
		request.name = name.value;
	}

	if (raw.byteLength !== undefined && raw.byteLength !== '') {
		const byteLength = parseBoundedInteger(raw.byteLength, 'byteLength', {
			min: 16,
			max: 255,
		});
		if (!byteLength.ok) return byteLength;
		request.byteLength = byteLength.value;
	}

	if (raw.externalId !== undefined && raw.externalId !== '') {
		const externalId = parseConstrainedString(raw.externalId, 'externalId', {
			minLength: 1,
			maxLength: 255,
			pattern: EXTERNAL_ID_PATTERN,
			patternDescription: 'must contain only letters, numbers, underscores, dots, and hyphens',
		});
		if (!externalId.ok) return externalId;
		request.externalId = externalId.value;
	}

	if (raw.meta !== undefined && raw.meta !== '') {
		const meta = parseJsonObject(raw.meta, 'meta', 100);
		if (!meta.ok) return meta;
		request.meta = meta.value;
	}

	if (raw.roles !== undefined && raw.roles !== '') {
		const roles = parseStringList(raw.roles, 'roles', {
			maxItems: 100,
			item: { minLength: 1, maxLength: 128 },
		});
		if (!roles.ok) return roles;
		if (roles.value.length > 0) {
			request.roles = roles.value;
		}
	}

	if (raw.permissions !== undefined && raw.permissions !== '') {
		const permissions = parseStringList(raw.permissions, 'permissions', {
			maxItems: 1000,
			item: {
				minLength: 1,
				maxLength: 128,
				pattern: PERMISSION_PATTERN,
				patternDescription: 'must contain only letters, numbers, _, :, -, ., or *',
			},
		});
		if (!permissions.ok) return permissions;
		if (permissions.value.length > 0) {
			request.permissions = permissions.value;
		}
	}

	if (raw.expires !== undefined && raw.expires !== '') {
		const expires = parseUnixMs(raw.expires, 'expires');
		if (!expires.ok) return expires;
		request.expires = expires.value;
	}

	if (raw.credits !== undefined && raw.credits !== '') {
		const credits = parseCreateKeyCredits(raw.credits, 'credits');
		if (!credits.ok) return credits;
		request.credits = credits.value;
	}

	if (raw.ratelimits !== undefined && raw.ratelimits !== '') {
		const ratelimits = parseRatelimitRuleList(raw.ratelimits, 'ratelimits');
		if (!ratelimits.ok) return ratelimits;
		if (ratelimits.value.length > 0) {
			request.ratelimits = ratelimits.value;
		}
	}

	if (raw.enabled !== undefined) {
		const enabled = parseBoolean(raw.enabled, 'enabled');
		if (!enabled.ok) return enabled;
		request.enabled = enabled.value;
	}

	if (raw.recoverable !== undefined) {
		const recoverable = parseBoolean(raw.recoverable, 'recoverable');
		if (!recoverable.ok) return recoverable;
		request.recoverable = recoverable.value;
	}

	return ok(request);
}

function parseVerifyRatelimitList(
	raw: unknown,
	field: string,
): Result<VerifyKeyRatelimitInput[], BoundaryValidationError> {
	let candidate: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === '') return ok([]);
		try {
			candidate = JSON.parse(trimmed) as unknown;
		} catch {
			return err(new BoundaryValidationError(field, 'must be a valid JSON array'));
		}
	}
	if (!Array.isArray(candidate)) {
		return err(new BoundaryValidationError(field, 'must be an array'));
	}
	if (candidate.length > 50) {
		return err(new BoundaryValidationError(field, 'must contain at most 50 entries'));
	}

	const entries: VerifyKeyRatelimitInput[] = [];
	for (let i = 0; i < candidate.length; i++) {
		const item = candidate[i];
		if (item === null || typeof item !== 'object' || Array.isArray(item)) {
			return err(new BoundaryValidationError(`${field}[${i}]`, 'must be an object'));
		}
		const record = item as Record<string, unknown>;
		const name = parseConstrainedString(record.name, `${field}[${i}].name`, {
			minLength: 3,
			maxLength: 255,
		});
		if (!name.ok) return name;

		const parsedItem: {
			name: string;
			cost?: number;
			limit?: number;
			duration?: number;
		} = { name: name.value };

		if (record.cost !== undefined && record.cost !== '') {
			const cost = parseBoundedInteger(record.cost, `${field}[${i}].cost`, {
				min: 0,
				max: MAX_INT64_SAFE,
			});
			if (!cost.ok) return cost;
			parsedItem.cost = cost.value;
		}
		if (record.limit !== undefined && record.limit !== '') {
			const limit = parseBoundedInteger(record.limit, `${field}[${i}].limit`, {
				min: 0,
				max: MAX_INT64_SAFE,
			});
			if (!limit.ok) return limit;
			parsedItem.limit = limit.value;
		}
		if (record.duration !== undefined && record.duration !== '') {
			const duration = parseBoundedInteger(record.duration, `${field}[${i}].duration`, {
				min: 0,
				max: 31_536_000_000,
			});
			if (!duration.ok) return duration;
			parsedItem.duration = duration.value;
		}
		entries.push(parsedItem);
	}
	return ok(entries);
}

export function parseVerifyKeyInput(
	raw: Record<string, unknown>,
): Result<VerifyKeyRequest, BoundaryValidationError> {
	const key = ApiKeySecret.parse(raw.key, 'key');
	if (!key.ok) {
		return key;
	}

	const request: {
		key: ApiKeySecret;
		tags?: string[];
		permissions?: string;
		credits?: { cost: number };
		ratelimits?: VerifyKeyRatelimitInput[];
		keyspaces?: string[];
		migrationId?: string;
	} = { key: key.value };

	if (raw.tags !== undefined && raw.tags !== '') {
		const tags = parseStringList(raw.tags, 'tags', {
			maxItems: 20,
			item: { minLength: 1, maxLength: 512 },
		});
		if (!tags.ok) return tags;
		if (tags.value.length > 0) {
			request.tags = tags.value;
		}
	}

	if (raw.permissions !== undefined && raw.permissions !== '') {
		const permissions = parseConstrainedString(raw.permissions, 'permissions', {
			minLength: 1,
			maxLength: 1000,
		});
		if (!permissions.ok) return permissions;
		request.permissions = permissions.value;
	}

	if (raw.creditsCost !== undefined && raw.creditsCost !== '') {
		const cost = parseBoundedInteger(raw.creditsCost, 'credits.cost', {
			min: 0,
			max: 1_000_000_000_000,
		});
		if (!cost.ok) return cost;
		request.credits = { cost: cost.value };
	} else if (raw.credits !== undefined && raw.credits !== '') {
		if (raw.credits === null || typeof raw.credits !== 'object' || Array.isArray(raw.credits)) {
			return err(new BoundaryValidationError('credits', 'must be an object with a cost integer'));
		}
		const cost = parseBoundedInteger(
			(raw.credits as Record<string, unknown>).cost,
			'credits.cost',
			{ min: 0, max: 1_000_000_000_000 },
		);
		if (!cost.ok) return cost;
		request.credits = { cost: cost.value };
	}

	if (raw.ratelimits !== undefined && raw.ratelimits !== '') {
		const ratelimits = parseVerifyRatelimitList(raw.ratelimits, 'ratelimits');
		if (!ratelimits.ok) return ratelimits;
		if (ratelimits.value.length > 0) {
			request.ratelimits = ratelimits.value;
		}
	}

	if (raw.keyspaces !== undefined && raw.keyspaces !== '') {
		const keyspaces = parseStringList(raw.keyspaces, 'keyspaces', {
			minItems: 1,
			maxItems: 5,
			item: { minLength: 1, maxLength: 100 },
		});
		if (!keyspaces.ok) return keyspaces;
		request.keyspaces = keyspaces.value;
	}

	if (raw.migrationId !== undefined && raw.migrationId !== '') {
		const migrationId = parseConstrainedString(raw.migrationId, 'migrationId', {
			minLength: 1,
			maxLength: 256,
		});
		if (!migrationId.ok) return migrationId;
		request.migrationId = migrationId.value;
	}

	return ok(request);
}

export function parseUpdateKeyInput(
	raw: Record<string, unknown>,
): Result<UpdateKeyRequest, BoundaryValidationError> {
	const keyId = parseConstrainedString(raw.keyId, 'keyId', {
		minLength: 3,
		maxLength: 255,
		pattern: ID_PATTERN,
		patternDescription: 'must contain only letters, numbers, and underscores',
	});
	if (!keyId.ok) {
		return keyId;
	}

	const request: {
		keyId: string;
		name?: string | null;
		externalId?: string | null;
		meta?: Record<string, unknown> | null;
		expires?: number | null;
		credits?: UpdateKeyCreditsInput | null;
		ratelimits?: RatelimitRuleInput[] | null;
		enabled?: boolean;
		roles?: string[];
		permissions?: string[];
	} = { keyId: keyId.value };

	if ('name' in raw && raw.name !== undefined) {
		if (raw.name === null) {
			request.name = null;
		} else if (raw.name !== '') {
			const name = parseConstrainedString(raw.name, 'name', {
				minLength: 1,
				maxLength: 255,
			});
			if (!name.ok) return name;
			request.name = name.value;
		}
	}

	if ('externalId' in raw && raw.externalId !== undefined) {
		if (raw.externalId === null) {
			request.externalId = null;
		} else if (raw.externalId !== '') {
			const externalId = parseConstrainedString(raw.externalId, 'externalId', {
				minLength: 1,
				maxLength: 255,
				pattern: EXTERNAL_ID_PATTERN,
				patternDescription: 'must contain only letters, numbers, underscores, dots, and hyphens',
			});
			if (!externalId.ok) return externalId;
			request.externalId = externalId.value;
		}
	}

	if ('meta' in raw && raw.meta !== undefined) {
		if (raw.meta === null || raw.meta === 'null') {
			request.meta = null;
		} else if (raw.meta !== '') {
			const meta = parseJsonObject(raw.meta, 'meta', 100);
			if (!meta.ok) return meta;
			request.meta = meta.value;
		}
	}

	if ('expires' in raw && raw.expires !== undefined) {
		if (raw.expires === null) {
			request.expires = null;
		} else if (raw.expires !== '') {
			const expires = parseUnixMs(raw.expires, 'expires');
			if (!expires.ok) return expires;
			request.expires = expires.value;
		}
	}

	if ('credits' in raw && raw.credits !== undefined && raw.credits !== '') {
		const credits = parseUpdateKeyCredits(raw.credits, 'credits');
		if (!credits.ok) return credits;
		request.credits = credits.value;
	}

	if ('ratelimits' in raw && raw.ratelimits !== undefined) {
		if (raw.ratelimits === null || raw.ratelimits === 'null') {
			request.ratelimits = null;
		} else if (raw.ratelimits !== '') {
			const ratelimits = parseRatelimitRuleList(raw.ratelimits, 'ratelimits');
			if (!ratelimits.ok) return ratelimits;
			request.ratelimits = ratelimits.value;
		}
	}

	if ('enabled' in raw && raw.enabled !== undefined) {
		const enabled = parseBoolean(raw.enabled, 'enabled');
		if (!enabled.ok) return enabled;
		request.enabled = enabled.value;
	}

	if ('roles' in raw && raw.roles !== undefined && raw.roles !== '') {
		const roles = parseStringList(raw.roles, 'roles', {
			maxItems: 100,
			item: { minLength: 1, maxLength: 128 },
		});
		if (!roles.ok) return roles;
		request.roles = roles.value;
	}

	if ('permissions' in raw && raw.permissions !== undefined && raw.permissions !== '') {
		const permissions = parseStringList(raw.permissions, 'permissions', {
			maxItems: 1000,
			item: {
				minLength: 1,
				maxLength: 128,
				pattern: PERMISSION_PATTERN,
				patternDescription: 'must contain only letters, numbers, _, :, -, ., or *',
			},
		});
		if (!permissions.ok) return permissions;
		request.permissions = permissions.value;
	}

	return ok(request);
}

export function parseRevokeKeyInput(
	raw: Record<string, unknown>,
): Result<RevokeKeyRequest, BoundaryValidationError> {
	const keyId = parseConstrainedString(raw.keyId, 'keyId', {
		minLength: 3,
		maxLength: 255,
		pattern: ID_PATTERN,
		patternDescription: 'must contain only letters, numbers, and underscores',
	});
	if (!keyId.ok) {
		return keyId;
	}

	if (raw.permanent !== undefined) {
		const permanent = parseBoolean(raw.permanent, 'permanent');
		if (!permanent.ok) return permanent;
		return ok({ keyId: keyId.value, permanent: permanent.value });
	}
	return ok({ keyId: keyId.value });
}

export function parseListKeysInput(
	raw: Record<string, unknown>,
): Result<ListKeysRequest, BoundaryValidationError> {
	const apiId = parseConstrainedString(raw.apiId, 'apiId', {
		minLength: 1,
		maxLength: 255,
	});
	if (!apiId.ok) {
		return apiId;
	}

	const request: {
		apiId: string;
		limit?: number;
		cursor?: string;
		externalId?: string;
		decrypt?: boolean;
		revalidateKeysCache?: boolean;
	} = { apiId: apiId.value };

	if (raw.limit !== undefined && raw.limit !== '') {
		const limit = parseBoundedInteger(raw.limit, 'limit', { min: 1, max: 100 });
		if (!limit.ok) return limit;
		request.limit = limit.value;
	}

	if (raw.cursor !== undefined && raw.cursor !== '') {
		const cursor = parseConstrainedString(raw.cursor, 'cursor', {
			minLength: 1,
			maxLength: 1024,
		});
		if (!cursor.ok) return cursor;
		request.cursor = cursor.value;
	}

	if (raw.externalId !== undefined && raw.externalId !== '') {
		const externalId = parseConstrainedString(raw.externalId, 'externalId', {
			minLength: 1,
			maxLength: 255,
		});
		if (!externalId.ok) return externalId;
		request.externalId = externalId.value;
	}

	if (raw.decrypt !== undefined) {
		const decrypt = parseBoolean(raw.decrypt, 'decrypt');
		if (!decrypt.ok) return decrypt;
		request.decrypt = decrypt.value;
	}

	if (raw.revalidateKeysCache !== undefined) {
		const revalidateKeysCache = parseBoolean(
			raw.revalidateKeysCache,
			'revalidateKeysCache',
		);
		if (!revalidateKeysCache.ok) return revalidateKeysCache;
		request.revalidateKeysCache = revalidateKeysCache.value;
	}

	return ok(request);
}
