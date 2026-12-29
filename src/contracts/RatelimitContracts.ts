import {
	MAX_INT64_SAFE,
	parseBoundedInteger,
	parseConstrainedString,
} from '../domain/Primitives';
import { BoundaryValidationError, err, ok, type Result } from '../domain/Result';

export type RatelimitRecordMode = 'IF_ALLOWED' | 'ALWAYS' | 'NEVER';

const VALID_RECORD_MODES: ReadonlySet<string> = new Set([
	'IF_ALLOWED',
	'ALWAYS',
	'NEVER',
]);

export const MIN_RATELIMIT_DURATION_MS = 10_000;
export const MAX_RATELIMIT_DURATION_MS = 86_400_000;

export interface RatelimitLimitRequest {
	readonly namespace: string;
	readonly identifier: string;
	readonly limit: number;
	readonly duration: number;
	readonly cost?: number;
	readonly record?: RatelimitRecordMode;
}

export interface RatelimitLimitResponseData {
	readonly allowed: boolean;
	readonly limit: number;
	readonly remaining: number;
	readonly retryAfter: number;
	readonly overrideId?: string;
}

export function parseRatelimitLimitInput(
	raw: Record<string, unknown>,
): Result<RatelimitLimitRequest, BoundaryValidationError> {
	const namespace = parseConstrainedString(raw.namespace, 'namespace', {
		minLength: 1,
		maxLength: 512,
	});
	if (!namespace.ok) {
		return namespace;
	}

	const identifier = parseConstrainedString(raw.identifier, 'identifier', {
		minLength: 1,
		maxLength: 512,
	});
	if (!identifier.ok) {
		return identifier;
	}

	const limit = parseBoundedInteger(raw.limit, 'limit', {
		min: 1,
		max: MAX_INT64_SAFE,
	});
	if (!limit.ok) {
		return limit;
	}

	const duration = parseBoundedInteger(raw.duration, 'duration', {
		min: MIN_RATELIMIT_DURATION_MS,
		max: MAX_RATELIMIT_DURATION_MS,
	});
	if (!duration.ok) {
		return duration;
	}

	const request: {
		namespace: string;
		identifier: string;
		limit: number;
		duration: number;
		cost?: number;
		record?: RatelimitRecordMode;
	} = {
		namespace: namespace.value,
		identifier: identifier.value,
		limit: limit.value,
		duration: duration.value,
	};

	if (raw.cost !== undefined && raw.cost !== '') {
		const cost = parseBoundedInteger(raw.cost, 'cost', {
			min: 0,
			max: MAX_INT64_SAFE,
		});
		if (!cost.ok) {
			return cost;
		}
		request.cost = cost.value;
	}

	if (raw.record !== undefined && raw.record !== '') {
		if (typeof raw.record !== 'string' || !VALID_RECORD_MODES.has(raw.record)) {
			return err(
				new BoundaryValidationError(
					'record',
					"must be one of 'IF_ALLOWED', 'ALWAYS', or 'NEVER'",
				),
			);
		}
		request.record = raw.record as RatelimitRecordMode;
	}

	return ok(request);
}
