import { err, ok, type Result } from '../domain/Result';
import { type RedactableSecret, redactText } from '../domain/Secrets';

export interface UnkeyResponseMeta {
	readonly requestId: string;
}

export interface UnkeyPagination {
	readonly cursor?: string;
	readonly hasMore: boolean;
}

export interface UnkeyValidationIssue {
	readonly location: string;
	readonly message: string;
	readonly fix?: string;
}

export interface UnkeySuccessEnvelope<T> {
	readonly meta: UnkeyResponseMeta;
	readonly data: T;
}

export interface UnkeyPaginatedEnvelope<T> {
	readonly meta: UnkeyResponseMeta;
	readonly data: readonly T[];
	readonly pagination: UnkeyPagination;
}

export type UnkeyApiErrorKind =
	| 'bad_request'
	| 'unauthorized'
	| 'forbidden'
	| 'not_found'
	| 'conflict'
	| 'gone'
	| 'rate_limited'
	| 'server_error'
	| 'invalid_response'
	| 'transport_error';

export interface UnkeyApiErrorDetails {
	readonly kind: UnkeyApiErrorKind;
	readonly httpStatus?: number;
	readonly requestId?: string;
	readonly errorType?: string;
	readonly title: string;
	readonly detail: string;
	readonly validationErrors?: readonly UnkeyValidationIssue[];
}

export class UnkeyApiError extends Error {
	readonly kind: UnkeyApiErrorKind;
	readonly httpStatus: number | undefined;
	readonly requestId: string | undefined;
	readonly errorType: string | undefined;
	readonly title: string;
	readonly detail: string;
	readonly validationErrors: readonly UnkeyValidationIssue[];

	constructor(details: UnkeyApiErrorDetails, secrets: readonly RedactableSecret[] = []) {
		const title = redactText(details.title, secrets);
		const detail = redactText(details.detail, secrets);
		const requestId =
			details.requestId !== undefined ? redactText(details.requestId, secrets) : undefined;
		const errorType =
			details.errorType !== undefined ? redactText(details.errorType, secrets) : undefined;
		const validationErrors = (details.validationErrors ?? []).map((issue): UnkeyValidationIssue => {
			const sanitizedIssue: UnkeyValidationIssue = {
				location: redactText(issue.location, secrets),
				message: redactText(issue.message, secrets),
				...(issue.fix !== undefined ? { fix: redactText(issue.fix, secrets) } : {}),
			};
			return sanitizedIssue;
		});

		const statusPrefix = details.httpStatus !== undefined ? `HTTP ${details.httpStatus} ` : '';
		const reqSuffix = requestId !== undefined ? ` (requestId: ${requestId})` : '';
		const issueSummary =
			validationErrors.length > 0
				? ` [${validationErrors.map((e) => `${e.location}: ${e.message}`).join('; ')}]`
				: '';

		super(`Unkey API ${statusPrefix}${title}: ${detail}${issueSummary}${reqSuffix}`);
		this.name = 'UnkeyApiError';
		this.kind = details.kind;
		this.httpStatus = details.httpStatus;
		this.requestId = requestId;
		this.errorType = errorType;
		this.title = title;
		this.detail = detail;
		this.validationErrors = validationErrors;
		Object.setPrototypeOf(this, new.target.prototype);
	}
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function statusToErrorKind(status: number): UnkeyApiErrorKind {
	switch (status) {
		case 400:
			return 'bad_request';
		case 401:
			return 'unauthorized';
		case 403:
			return 'forbidden';
		case 404:
			return 'not_found';
		case 409:
			return 'conflict';
		case 410:
			return 'gone';
		case 429:
			return 'rate_limited';
		default:
			return status >= 500 ? 'server_error' : 'bad_request';
	}
}

function extractRequestId(body: unknown): string | undefined {
	if (!isPlainRecord(body)) {
		return undefined;
	}
	const meta = body.meta;
	if (!isPlainRecord(meta) || typeof meta.requestId !== 'string' || meta.requestId.trim() === '') {
		return undefined;
	}
	return meta.requestId;
}

function parseValidationIssues(raw: unknown): UnkeyValidationIssue[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const issues: UnkeyValidationIssue[] = [];
	for (const item of raw) {
		if (!isPlainRecord(item)) {
			continue;
		}
		if (typeof item.location === 'string' && typeof item.message === 'string') {
			issues.push({
				location: item.location,
				message: item.message,
				...(typeof item.fix === 'string' ? { fix: item.fix } : {}),
			});
		}
	}
	return issues;
}

export function parseUnkeyErrorResponse(
	status: number,
	body: unknown,
	secrets: readonly RedactableSecret[],
): UnkeyApiError {
	const requestId = extractRequestId(body);
	const kind = statusToErrorKind(status);

	if (isPlainRecord(body) && isPlainRecord(body.error)) {
		const errorObj = body.error;
		const title =
			typeof errorObj.title === 'string' && errorObj.title.trim() !== ''
				? errorObj.title
				: `Request Failed (${status})`;
		const detail =
			typeof errorObj.detail === 'string' && errorObj.detail.trim() !== ''
				? errorObj.detail
				: 'Unkey API returned an error response';
		const errorType = typeof errorObj.type === 'string' ? errorObj.type : undefined;
		const validationErrors = parseValidationIssues(errorObj.errors);

		return new UnkeyApiError(
			{
				kind,
				httpStatus: status,
				...(requestId !== undefined ? { requestId } : {}),
				...(errorType !== undefined ? { errorType } : {}),
				title,
				detail,
				validationErrors,
			},
			secrets,
		);
	}

	const fallbackDetail =
		typeof body === 'string' && body.trim() !== ''
			? body.trim().slice(0, 500)
			: `Unexpected HTTP ${status} response from Unkey API`;

	return new UnkeyApiError(
		{
			kind,
			httpStatus: status,
			...(requestId !== undefined ? { requestId } : {}),
			title: `HTTP ${status}`,
			detail: fallbackDetail,
		},
		secrets,
	);
}

export function parseUnkeyEnvelope<T>(
	status: number,
	body: unknown,
	secrets: readonly RedactableSecret[],
): Result<UnkeySuccessEnvelope<T>, UnkeyApiError> {
	if (status < 200 || status >= 300) {
		return err(parseUnkeyErrorResponse(status, body, secrets));
	}

	if (!isPlainRecord(body) || !('data' in body)) {
		return err(
			new UnkeyApiError(
				{
					kind: 'invalid_response',
					httpStatus: status,
					title: 'Invalid Response Envelope',
					detail: 'Unkey API response is missing the required data field',
				},
				secrets,
			),
		);
	}

	const requestId = extractRequestId(body);
	if (requestId === undefined) {
		return err(
			new UnkeyApiError(
				{
					kind: 'invalid_response',
					httpStatus: status,
					title: 'Invalid Response Envelope',
					detail: 'Unkey API response is missing meta.requestId',
				},
				secrets,
			),
		);
	}

	return ok({
		meta: { requestId },
		data: body.data as T,
	});
}

export function parseUnkeyPaginatedEnvelope<T>(
	status: number,
	body: unknown,
	secrets: readonly RedactableSecret[],
): Result<UnkeyPaginatedEnvelope<T>, UnkeyApiError> {
	const base = parseUnkeyEnvelope<unknown>(status, body, secrets);
	if (!base.ok) {
		return base;
	}

	if (!Array.isArray(base.value.data)) {
		return err(
			new UnkeyApiError(
				{
					kind: 'invalid_response',
					httpStatus: status,
					requestId: base.value.meta.requestId,
					title: 'Invalid Paginated Response',
					detail: 'Unkey API paginated response data must be an array',
				},
				secrets,
			),
		);
	}

	const rawPagination = isPlainRecord(body) ? body.pagination : undefined;
	if (!isPlainRecord(rawPagination) || typeof rawPagination.hasMore !== 'boolean') {
		return err(
			new UnkeyApiError(
				{
					kind: 'invalid_response',
					httpStatus: status,
					requestId: base.value.meta.requestId,
					title: 'Invalid Paginated Response',
					detail: 'Unkey API paginated response is missing pagination.hasMore',
				},
				secrets,
			),
		);
	}

	const cursor =
		typeof rawPagination.cursor === 'string' && rawPagination.cursor.length > 0
			? rawPagination.cursor
			: undefined;

	return ok({
		meta: base.value.meta,
		data: base.value.data as T[],
		pagination: {
			hasMore: rawPagination.hasMore,
			...(cursor !== undefined ? { cursor } : {}),
		},
	});
}
