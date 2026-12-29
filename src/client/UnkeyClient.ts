import {
	parseUnkeyEnvelope,
	parseUnkeyPaginatedEnvelope,
	UnkeyApiError,
	type UnkeyPaginatedEnvelope,
	type UnkeySuccessEnvelope,
} from '../contracts/EnvelopeContracts';
import {
	type CreateIdentityRequest,
	type CreateIdentityResponseData,
	type GetIdentityRequest,
	type IdentityResponseData,
	type ListIdentitiesRequest,
} from '../contracts/IdentitiesContracts';
import {
	type CreateKeyRequest,
	type CreateKeyResponseData,
	type EmptyResponseData,
	type KeyResponseData,
	type ListKeysRequest,
	type RevokeKeyRequest,
	type UpdateKeyRequest,
	type VerifyKeyRequest,
	type VerifyKeyResponseData,
} from '../contracts/KeysContracts';
import {
	type RatelimitLimitRequest,
	type RatelimitLimitResponseData,
} from '../contracts/RatelimitContracts';
import { type UnkeyConfig } from '../domain/Primitives';
import { err, ok, type Result } from '../domain/Result';
import { type RedactableSecret } from '../domain/Secrets';
import { type HttpResponse, type HttpTransport } from './HttpTransport';

export const UNKEY_ENDPOINTS = {
	keysCreate: '/v2/keys.createKey',
	keysVerify: '/v2/keys.verifyKey',
	keysUpdate: '/v2/keys.updateKey',
	keysRevoke: '/v2/keys.deleteKey',
	keysList: '/v2/apis.listKeys',
	// Live Unkey OpenAPI v2.0.0 marks /v2/ratelimit.limit deprecated in favor of /v3/ratelimit.limit,
	// which is also the active endpoint called by @unkey/api@3.0.2.
	ratelimitLimit: '/v3/ratelimit.limit',
	identitiesCreate: '/v2/identities.createIdentity',
	identitiesGet: '/v2/identities.getIdentity',
	identitiesList: '/v2/identities.listIdentities',
} as const;

export interface CollectPagesOptions {
	readonly returnAll: boolean;
	readonly maxItems?: number;
	readonly maxPages?: number;
}

export interface CollectedPagesResult<T> {
	readonly items: readonly T[];
	readonly lastRequestId: string;
	readonly pagesFetched: number;
	readonly hasMore: boolean;
	readonly nextCursor?: string;
}

export class UnkeyClient {
	readonly #config: UnkeyConfig;
	readonly #transport: HttpTransport;

	constructor(config: UnkeyConfig, transport: HttpTransport) {
		this.#config = config;
		this.#transport = transport;
	}

	async createKey(
		request: CreateKeyRequest,
	): Promise<Result<UnkeySuccessEnvelope<CreateKeyResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<CreateKeyResponseData>(
			UNKEY_ENDPOINTS.keysCreate,
			request as unknown as Record<string, unknown>,
		);
	}

	async verifyKey(
		request: VerifyKeyRequest,
	): Promise<Result<UnkeySuccessEnvelope<VerifyKeyResponseData>, UnkeyApiError>> {
		const { key, ...rest } = request;
		const wireBody: Record<string, unknown> = {
			...rest,
			key: key.toWireValue(),
		};
		return this.#postEnvelope<VerifyKeyResponseData>(
			UNKEY_ENDPOINTS.keysVerify,
			wireBody,
			[key],
		);
	}

	async updateKey(
		request: UpdateKeyRequest,
	): Promise<Result<UnkeySuccessEnvelope<EmptyResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<EmptyResponseData>(
			UNKEY_ENDPOINTS.keysUpdate,
			request as unknown as Record<string, unknown>,
		);
	}

	async revokeKey(
		request: RevokeKeyRequest,
	): Promise<Result<UnkeySuccessEnvelope<EmptyResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<EmptyResponseData>(
			UNKEY_ENDPOINTS.keysRevoke,
			request as unknown as Record<string, unknown>,
		);
	}

	async listKeys(
		request: ListKeysRequest,
	): Promise<Result<UnkeyPaginatedEnvelope<KeyResponseData>, UnkeyApiError>> {
		return this.#postPaginatedEnvelope<KeyResponseData>(
			UNKEY_ENDPOINTS.keysList,
			request as unknown as Record<string, unknown>,
		);
	}

	async listAllKeys(
		request: ListKeysRequest,
		options: CollectPagesOptions,
	): Promise<Result<CollectedPagesResult<KeyResponseData>, UnkeyApiError>> {
		return collectPaginatedPages(
			(cursor) =>
				this.listKeys(cursor !== undefined ? { ...request, cursor } : request),
			options,
		);
	}

	async limitRatelimit(
		request: RatelimitLimitRequest,
	): Promise<Result<UnkeySuccessEnvelope<RatelimitLimitResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<RatelimitLimitResponseData>(
			UNKEY_ENDPOINTS.ratelimitLimit,
			request as unknown as Record<string, unknown>,
		);
	}

	async createIdentity(
		request: CreateIdentityRequest,
	): Promise<Result<UnkeySuccessEnvelope<CreateIdentityResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<CreateIdentityResponseData>(
			UNKEY_ENDPOINTS.identitiesCreate,
			request as unknown as Record<string, unknown>,
		);
	}

	async getIdentity(
		request: GetIdentityRequest,
	): Promise<Result<UnkeySuccessEnvelope<IdentityResponseData>, UnkeyApiError>> {
		return this.#postEnvelope<IdentityResponseData>(
			UNKEY_ENDPOINTS.identitiesGet,
			request as unknown as Record<string, unknown>,
		);
	}

	async listIdentities(
		request: ListIdentitiesRequest,
	): Promise<Result<UnkeyPaginatedEnvelope<IdentityResponseData>, UnkeyApiError>> {
		return this.#postPaginatedEnvelope<IdentityResponseData>(
			UNKEY_ENDPOINTS.identitiesList,
			request as unknown as Record<string, unknown>,
		);
	}

	async listAllIdentities(
		request: ListIdentitiesRequest,
		options: CollectPagesOptions,
	): Promise<Result<CollectedPagesResult<IdentityResponseData>, UnkeyApiError>> {
		return collectPaginatedPages(
			(cursor) =>
				this.listIdentities(cursor !== undefined ? { ...request, cursor } : request),
			options,
		);
	}

	async #send(
		endpointPath: string,
		body: Record<string, unknown>,
		extraSecrets: readonly RedactableSecret[],
	): Promise<Result<HttpResponse, UnkeyApiError>> {
		const secrets: readonly RedactableSecret[] = [this.#config.rootKey, ...extraSecrets];
		try {
			const response = await this.#transport.send({
				method: 'POST',
				url: this.#config.baseUrl.resolve(endpointPath),
				headers: {
					Authorization: this.#config.rootKey.toAuthorizationHeader(),
					'Content-Type': 'application/json',
					Accept: 'application/json',
				},
				body,
			});
			return ok(response);
		} catch (cause) {
			const detail =
				cause instanceof Error ? cause.message : 'Unexpected transport error';
			return err(
				new UnkeyApiError(
					{
						kind: 'transport_error',
						title: 'Transport Error',
						detail,
					},
					secrets,
				),
			);
		}
	}

	async #postEnvelope<T>(
		endpointPath: string,
		body: Record<string, unknown>,
		extraSecrets: readonly RedactableSecret[] = [],
	): Promise<Result<UnkeySuccessEnvelope<T>, UnkeyApiError>> {
		const secrets: readonly RedactableSecret[] = [this.#config.rootKey, ...extraSecrets];
		const sent = await this.#send(endpointPath, body, extraSecrets);
		if (!sent.ok) {
			return sent;
		}
		return parseUnkeyEnvelope<T>(sent.value.status, sent.value.body, secrets);
	}

	async #postPaginatedEnvelope<T>(
		endpointPath: string,
		body: Record<string, unknown>,
		extraSecrets: readonly RedactableSecret[] = [],
	): Promise<Result<UnkeyPaginatedEnvelope<T>, UnkeyApiError>> {
		const secrets: readonly RedactableSecret[] = [this.#config.rootKey, ...extraSecrets];
		const sent = await this.#send(endpointPath, body, extraSecrets);
		if (!sent.ok) {
			return sent;
		}
		return parseUnkeyPaginatedEnvelope<T>(sent.value.status, sent.value.body, secrets);
	}
}

export async function collectPaginatedPages<T>(
	fetchPage: (cursor: string | undefined) => Promise<Result<UnkeyPaginatedEnvelope<T>, UnkeyApiError>>,
	options: CollectPagesOptions,
): Promise<Result<CollectedPagesResult<T>, UnkeyApiError>> {
	const maxPages = options.maxPages ?? 100;
	const collected: T[] = [];
	const seenCursors = new Set<string>();
	let cursor: string | undefined = undefined;
	let pagesFetched = 0;
	let lastRequestId = '';
	let hasMore = false;

	while (pagesFetched < maxPages) {
		const page = await fetchPage(cursor);
		if (!page.ok) {
			return page;
		}

		pagesFetched += 1;
		lastRequestId = page.value.meta.requestId;
		collected.push(...page.value.data);
		hasMore = page.value.pagination.hasMore;
		const nextCursor = page.value.pagination.cursor;

		if (!options.returnAll) {
			const items =
				options.maxItems !== undefined ? collected.slice(0, options.maxItems) : collected;
			return ok({
				items,
				lastRequestId,
				pagesFetched,
				hasMore,
				...(nextCursor !== undefined ? { nextCursor } : {}),
			});
		}

		if (!hasMore || nextCursor === undefined || seenCursors.has(nextCursor)) {
			return ok({
				items: collected,
				lastRequestId,
				pagesFetched,
				hasMore: false,
			});
		}

		seenCursors.add(nextCursor);
		cursor = nextCursor;
	}

	return ok({
		items: collected,
		lastRequestId,
		pagesFetched,
		hasMore,
		...(cursor !== undefined ? { nextCursor: cursor } : {}),
	});
}
