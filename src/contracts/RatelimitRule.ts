import {
	MAX_INT64_SAFE,
	parseBoolean,
	parseBoundedInteger,
	parseConstrainedString,
} from '../domain/Primitives';
import { BoundaryValidationError, err, ok, type Result } from '../domain/Result';

export interface RatelimitRuleInput {
	readonly name: string;
	readonly limit: number;
	readonly duration: number;
	readonly autoApply: boolean;
}

export interface RatelimitRuleResponse {
	readonly id: string;
	readonly name: string;
	readonly limit: number;
	readonly duration: number;
	readonly autoApply: boolean;
}

export function parseRatelimitRuleList(
	raw: unknown,
	field: string,
): Result<RatelimitRuleInput[], BoundaryValidationError> {
	let candidate: unknown = raw;
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (trimmed === '') {
			return ok([]);
		}
		try {
			candidate = JSON.parse(trimmed) as unknown;
		} catch {
			return err(new BoundaryValidationError(field, 'must be valid JSON array of rate limits'));
		}
	}

	if (!Array.isArray(candidate)) {
		return err(new BoundaryValidationError(field, 'must be an array of rate limit rules'));
	}
	if (candidate.length > 50) {
		return err(new BoundaryValidationError(field, 'must contain at most 50 rate limits'));
	}

	const rules: RatelimitRuleInput[] = [];
	for (let i = 0; i < candidate.length; i++) {
		const item = candidate[i];
		if (item === null || typeof item !== 'object' || Array.isArray(item)) {
			return err(new BoundaryValidationError(`${field}[${i}]`, 'must be an object'));
		}
		const record = item as Record<string, unknown>;
		const name = parseConstrainedString(record.name, `${field}[${i}].name`, {
			minLength: 3,
			maxLength: 128,
		});
		if (!name.ok) {
			return name;
		}
		const limit = parseBoundedInteger(record.limit, `${field}[${i}].limit`, {
			min: 1,
			max: MAX_INT64_SAFE,
		});
		if (!limit.ok) {
			return limit;
		}
		const duration = parseBoundedInteger(record.duration, `${field}[${i}].duration`, {
			min: 1000,
			max: MAX_INT64_SAFE,
		});
		if (!duration.ok) {
			return duration;
		}
		const autoApply = parseBoolean(
			record.autoApply === undefined ? false : record.autoApply,
			`${field}[${i}].autoApply`,
		);
		if (!autoApply.ok) {
			return autoApply;
		}
		rules.push({
			name: name.value,
			limit: limit.value,
			duration: duration.value,
			autoApply: autoApply.value,
		});
	}
	return ok(rules);
}
