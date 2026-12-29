import {
	parseBoundedInteger,
	parseConstrainedString,
	parseJsonObject,
} from '../domain/Primitives';
import { BoundaryValidationError, ok, type Result } from '../domain/Result';
import { parseRatelimitRuleList, type RatelimitRuleInput, type RatelimitRuleResponse } from './RatelimitRule';

const EXTERNAL_ID_PATTERN = /^[a-zA-Z0-9_.-]+$/;

export interface CreateIdentityRequest {
	readonly externalId: string;
	readonly meta?: Record<string, unknown>;
	readonly ratelimits?: readonly RatelimitRuleInput[];
}

export interface CreateIdentityResponseData {
	readonly identityId: string;
}

export interface GetIdentityRequest {
	readonly identity: string;
}

export interface IdentityResponseData {
	readonly id: string;
	readonly externalId: string;
	readonly meta?: Record<string, unknown>;
	readonly ratelimits?: readonly RatelimitRuleResponse[];
}

export interface ListIdentitiesRequest {
	readonly limit?: number;
	readonly cursor?: string;
	readonly search?: string;
}

export function parseCreateIdentityInput(
	raw: Record<string, unknown>,
): Result<CreateIdentityRequest, BoundaryValidationError> {
	const externalId = parseConstrainedString(raw.externalId, 'externalId', {
		minLength: 1,
		maxLength: 255,
		pattern: EXTERNAL_ID_PATTERN,
		patternDescription: 'must contain only letters, numbers, underscores, dots, and hyphens',
	});
	if (!externalId.ok) {
		return externalId;
	}

	const request: {
		externalId: string;
		meta?: Record<string, unknown>;
		ratelimits?: RatelimitRuleInput[];
	} = { externalId: externalId.value };

	if (raw.meta !== undefined && raw.meta !== '') {
		const meta = parseJsonObject(raw.meta, 'meta', 100);
		if (!meta.ok) {
			return meta;
		}
		request.meta = meta.value;
	}

	if (raw.ratelimits !== undefined && raw.ratelimits !== '') {
		const ratelimits = parseRatelimitRuleList(raw.ratelimits, 'ratelimits');
		if (!ratelimits.ok) {
			return ratelimits;
		}
		if (ratelimits.value.length > 0) {
			request.ratelimits = ratelimits.value;
		}
	}

	return ok(request);
}

export function parseGetIdentityInput(
	raw: Record<string, unknown>,
): Result<GetIdentityRequest, BoundaryValidationError> {
	const identity = parseConstrainedString(raw.identity, 'identity', {
		minLength: 1,
		maxLength: 255,
	});
	if (!identity.ok) {
		return identity;
	}
	return ok({ identity: identity.value });
}

export function parseListIdentitiesInput(
	raw: Record<string, unknown>,
): Result<ListIdentitiesRequest, BoundaryValidationError> {
	const request: {
		limit?: number;
		cursor?: string;
		search?: string;
	} = {};

	if (raw.limit !== undefined && raw.limit !== '') {
		const limit = parseBoundedInteger(raw.limit, 'limit', { min: 1, max: 100 });
		if (!limit.ok) {
			return limit;
		}
		request.limit = limit.value;
	}

	if (raw.cursor !== undefined && raw.cursor !== '') {
		const cursor = parseConstrainedString(raw.cursor, 'cursor', {
			minLength: 1,
			maxLength: 1024,
		});
		if (!cursor.ok) {
			return cursor;
		}
		request.cursor = cursor.value;
	}

	if (raw.search !== undefined && raw.search !== '') {
		const search = parseConstrainedString(raw.search, 'search', {
			minLength: 1,
			maxLength: 256,
		});
		if (!search.ok) {
			return search;
		}
		request.search = search.value;
	}

	return ok(request);
}
