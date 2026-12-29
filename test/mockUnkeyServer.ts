import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedRequest {
	readonly method: string;
	readonly path: string;
	readonly authorization: string | undefined;
	readonly contentType: string | undefined;
	readonly accept: string | undefined;
	readonly body: Record<string, unknown>;
}

export interface FaultInjection {
	readonly status: number;
	readonly contentType?: string;
	readonly body?: unknown;
	readonly rawText?: string;
	readonly echoSecrets?: boolean;
}

interface StoredKey {
	keyId: string;
	apiId: string;
	plaintext: string;
	start: string;
	createdAt: number;
	updatedAt?: number;
	enabled: boolean;
	recoverable: boolean;
	name?: string;
	externalId?: string;
	meta?: Record<string, unknown>;
	expires?: number;
	creditsRemaining?: number | null;
	roles?: string[];
	permissions?: string[];
	ratelimits?: Array<Record<string, unknown>>;
	deleted: boolean;
}

interface StoredIdentity {
	id: string;
	externalId: string;
	meta?: Record<string, unknown>;
	ratelimits?: Array<Record<string, unknown>>;
}

export class MockUnkeyServer {
	readonly #expectedRootKey: string;
	readonly #server: http.Server;
	readonly #requests: RecordedRequest[] = [];
	readonly #keys = new Map<string, StoredKey>();
	readonly #keysByPlaintext = new Map<string, string>();
	readonly #identities = new Map<string, StoredIdentity>();
	readonly #ratelimitCounters = new Map<string, number>();
	#nextFault: FaultInjection | undefined;
	#requestSeq = 0;
	#keySeq = 0;
	#identitySeq = 0;
	#baseUrl = '';

	constructor(expectedRootKey: string) {
		this.#expectedRootKey = expectedRootKey;
		this.#server = http.createServer((req, res) => {
			void this.#handle(req, res);
		});
	}

	async start(): Promise<string> {
		await new Promise<void>((resolve, reject) => {
			this.#server.once('error', reject);
			this.#server.listen(0, '127.0.0.1', () => {
				this.#server.off('error', reject);
				resolve();
			});
		});
		const address = this.#server.address() as AddressInfo;
		this.#baseUrl = `http://127.0.0.1:${address.port}`;
		return this.#baseUrl;
	}

	async stop(): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			this.#server.close((err) => {
				if (err) reject(err);
				else resolve();
			});
		});
	}

	get baseUrl(): string {
		return this.#baseUrl;
	}

	get requests(): readonly RecordedRequest[] {
		return this.#requests;
	}

	clearRequests(): void {
		this.#requests.length = 0;
	}

	injectNextFault(fault: FaultInjection): void {
		this.#nextFault = fault;
	}

	#nextRequestId(): string {
		this.#requestSeq += 1;
		return `req_mock_${String(this.#requestSeq).padStart(4, '0')}`;
	}

	#sendJson(
		res: ServerResponse,
		status: number,
		payload: unknown,
		contentType = 'application/json',
	): void {
		const encoded = JSON.stringify(payload);
		res.writeHead(status, {
			'Content-Type': contentType,
			'Content-Length': Buffer.byteLength(encoded),
		});
		res.end(encoded);
	}

	#sendProblem(
		res: ServerResponse,
		status: number,
		requestId: string,
		title: string,
		detail: string,
		type: string,
		errors?: Array<{ location: string; message: string; fix?: string }>,
		contentType = 'application/json',
	): void {
		this.#sendJson(
			res,
			status,
			{
				meta: { requestId },
				error: {
					title,
					detail,
					status,
					type,
					...(errors !== undefined ? { errors } : {}),
				},
			},
			contentType,
		);
	}

	async #readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
		const chunks: Buffer[] = [];
		for await (const chunk of req) {
			chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
		}
		const text = Buffer.concat(chunks).toString('utf8');
		if (text.trim() === '') {
			return {};
		}
		const parsed = JSON.parse(text) as unknown;
		if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
			throw new Error('JSON body must be an object');
		}
		return parsed as Record<string, unknown>;
	}

	async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
		const requestId = this.#nextRequestId();
		const method = req.method ?? 'GET';
		const path = req.url ?? '/';
		const authorization = req.headers.authorization;
		const contentType = req.headers['content-type'];
		const accept = req.headers.accept;

		let body: Record<string, unknown>;
		try {
			body = await this.#readBody(req);
		} catch {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'Malformed JSON request body',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}

		this.#requests.push({
			method,
			path,
			authorization,
			contentType,
			accept,
			body,
		});

		if (this.#nextFault !== undefined) {
			const fault = this.#nextFault;
			this.#nextFault = undefined;

			if (fault.rawText !== undefined) {
				res.writeHead(fault.status, {
					'Content-Type': fault.contentType ?? 'text/plain',
				});
				res.end(fault.rawText);
				return;
			}

			if (fault.echoSecrets === true) {
				const echoedKey = typeof body.key === 'string' ? body.key : '';
				this.#sendProblem(
					res,
					fault.status,
					requestId,
					`Upstream Echo ${authorization ?? ''}`,
					`Rejected auth=${authorization ?? ''} key=${echoedKey}`,
					'https://unkey.com/docs/errors/unkey/internal/echo_test',
					[
						{
							location: 'body.key',
							message: `Invalid secret ${echoedKey} for ${authorization ?? ''}`,
						},
					],
					fault.contentType ?? 'application/json',
				);
				return;
			}

			this.#sendJson(
				res,
				fault.status,
				fault.body ?? {
					meta: { requestId },
					error: {
						title: 'Injected Fault',
						detail: 'Simulated error response',
						status: fault.status,
						type: 'https://unkey.com/docs/errors/unkey/internal/fault',
					},
				},
				fault.contentType ?? 'application/json',
			);
			return;
		}

		if (method !== 'POST') {
			this.#sendProblem(
				res,
				405,
				requestId,
				'Method Not Allowed',
				'Unkey v2 RPC endpoints require HTTP POST',
				'https://unkey.com/docs/errors/unkey/application/method_not_allowed',
			);
			return;
		}

		if (authorization !== `Bearer ${this.#expectedRootKey}`) {
			this.#sendProblem(
				res,
				401,
				requestId,
				'Unauthorized',
				'Invalid or missing root key',
				'https://unkey.com/docs/errors/unkey/authentication/invalid_key',
			);
			return;
		}

		switch (path) {
			case '/v2/keys.createKey':
				this.#handleCreateKey(res, requestId, body);
				return;
			case '/v2/keys.verifyKey':
				this.#handleVerifyKey(res, requestId, body);
				return;
			case '/v2/keys.updateKey':
				this.#handleUpdateKey(res, requestId, body);
				return;
			case '/v2/keys.deleteKey':
				this.#handleDeleteKey(res, requestId, body);
				return;
			case '/v2/apis.listKeys':
				this.#handleListKeys(res, requestId, body);
				return;
			case '/v3/ratelimit.limit':
				this.#handleRatelimitLimit(res, requestId, body);
				return;
			case '/v2/identities.createIdentity':
				this.#handleCreateIdentity(res, requestId, body);
				return;
			case '/v2/identities.getIdentity':
				this.#handleGetIdentity(res, requestId, body);
				return;
			case '/v2/identities.listIdentities':
				this.#handleListIdentities(res, requestId, body);
				return;
			default:
				this.#sendProblem(
					res,
					404,
					requestId,
					'Not Found',
					`Unknown endpoint ${path}`,
					'https://unkey.com/docs/errors/unkey/resource/not_found',
				);
		}
	}

	#handleCreateKey(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const apiId = body.apiId;
		if (typeof apiId !== 'string' || apiId.length < 3) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'apiId is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
				[{ location: 'body.apiId', message: 'Must be at least 3 characters' }],
			);
			return;
		}

		this.#keySeq += 1;
		const keyId = `key_mock_${String(this.#keySeq).padStart(4, '0')}`;
		const prefix = typeof body.prefix === 'string' ? `${body.prefix}_` : 'sk_';
		const plaintext = `${prefix}mocktoken_${String(this.#keySeq).padStart(6, '0')}`;
		const creditsObj =
			body.credits !== null && typeof body.credits === 'object'
				? (body.credits as Record<string, unknown>)
				: undefined;

		const stored: StoredKey = {
			keyId,
			apiId,
			plaintext,
			start: plaintext.slice(0, 10),
			createdAt: 1_760_000_000_000 + this.#keySeq * 1000,
			enabled: typeof body.enabled === 'boolean' ? body.enabled : true,
			recoverable: typeof body.recoverable === 'boolean' ? body.recoverable : false,
			...(typeof body.name === 'string' ? { name: body.name } : {}),
			...(typeof body.externalId === 'string' ? { externalId: body.externalId } : {}),
			...(body.meta !== undefined && body.meta !== null
				? { meta: body.meta as Record<string, unknown> }
				: {}),
			...(typeof body.expires === 'number' ? { expires: body.expires } : {}),
			...(creditsObj && 'remaining' in creditsObj
				? {
						creditsRemaining:
							typeof creditsObj.remaining === 'number' ? creditsObj.remaining : null,
					}
				: {}),
			...(Array.isArray(body.roles) ? { roles: body.roles as string[] } : {}),
			...(Array.isArray(body.permissions)
				? { permissions: body.permissions as string[] }
				: {}),
			...(Array.isArray(body.ratelimits)
				? { ratelimits: body.ratelimits as Array<Record<string, unknown>> }
				: {}),
			deleted: false,
		};

		this.#keys.set(keyId, stored);
		this.#keysByPlaintext.set(plaintext, keyId);

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {
				keyId,
				key: plaintext,
			},
		});
	}

	#handleVerifyKey(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const rawKey = body.key;
		if (typeof rawKey !== 'string' || rawKey.length === 0) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'key is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
				[{ location: 'body.key', message: 'Required field' }],
			);
			return;
		}

		const keyId = this.#keysByPlaintext.get(rawKey);
		const stored = keyId !== undefined ? this.#keys.get(keyId) : undefined;
		if (!stored || stored.deleted) {
			this.#sendJson(res, 200, {
				meta: { requestId },
				data: {
					valid: false,
					code: 'NOT_FOUND',
				},
			});
			return;
		}

		if (!stored.enabled) {
			this.#sendJson(res, 200, {
				meta: { requestId },
				data: {
					valid: false,
					code: 'DISABLED',
					keyId: stored.keyId,
					enabled: false,
				},
			});
			return;
		}

		if (stored.expires !== undefined && stored.expires <= Date.now()) {
			this.#sendJson(res, 200, {
				meta: { requestId },
				data: {
					valid: false,
					code: 'EXPIRED',
					keyId: stored.keyId,
					expires: stored.expires,
					enabled: stored.enabled,
				},
			});
			return;
		}

		if (typeof body.permissions === 'string') {
			const requiredPerm = body.permissions.trim();
			const held = stored.permissions ?? [];
			if (!held.includes(requiredPerm)) {
				this.#sendJson(res, 200, {
					meta: { requestId },
					data: {
						valid: false,
						code: 'INSUFFICIENT_PERMISSIONS',
						keyId: stored.keyId,
						permissions: held,
						enabled: stored.enabled,
					},
				});
				return;
			}
		}

		const costObj =
			body.credits !== null && typeof body.credits === 'object'
				? (body.credits as Record<string, unknown>)
				: undefined;
		const cost = typeof costObj?.cost === 'number' ? costObj.cost : 1;

		if (typeof stored.creditsRemaining === 'number') {
			if (stored.creditsRemaining < cost) {
				this.#sendJson(res, 200, {
					meta: { requestId },
					data: {
						valid: false,
						code: 'USAGE_EXCEEDED',
						keyId: stored.keyId,
						credits: stored.creditsRemaining,
						enabled: stored.enabled,
					},
				});
				return;
			}
			stored.creditsRemaining -= cost;
		}

		const identity =
			stored.externalId !== undefined
				? Array.from(this.#identities.values()).find(
						(entry) => entry.externalId === stored.externalId,
					)
				: undefined;

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {
				valid: true,
				code: 'VALID',
				keyId: stored.keyId,
				keyspaceId: `ks_${stored.apiId}`,
				enabled: stored.enabled,
				...(stored.name !== undefined ? { name: stored.name } : {}),
				...(stored.meta !== undefined ? { meta: stored.meta } : {}),
				...(stored.expires !== undefined ? { expires: stored.expires } : {}),
				...(typeof stored.creditsRemaining === 'number'
					? { credits: stored.creditsRemaining }
					: {}),
				...(stored.roles !== undefined ? { roles: stored.roles } : {}),
				...(stored.permissions !== undefined ? { permissions: stored.permissions } : {}),
				...(identity !== undefined ? { identity } : {}),
			},
		});
	}

	#handleUpdateKey(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const keyId = body.keyId;
		if (typeof keyId !== 'string') {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'keyId is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}
		const stored = this.#keys.get(keyId);
		if (!stored || stored.deleted) {
			this.#sendProblem(
				res,
				404,
				requestId,
				'Not Found',
				`Key ${keyId} does not exist`,
				'https://unkey.com/docs/errors/unkey/resource/not_found',
			);
			return;
		}

		if ('name' in body) {
			if (body.name === null) delete stored.name;
			else if (typeof body.name === 'string') stored.name = body.name;
		}
		if ('externalId' in body) {
			if (body.externalId === null) delete stored.externalId;
			else if (typeof body.externalId === 'string') stored.externalId = body.externalId;
		}
		if ('meta' in body) {
			if (body.meta === null) delete stored.meta;
			else if (typeof body.meta === 'object') stored.meta = body.meta as Record<string, unknown>;
		}
		if ('expires' in body) {
			if (body.expires === null) delete stored.expires;
			else if (typeof body.expires === 'number') stored.expires = body.expires;
		}
		if ('enabled' in body && typeof body.enabled === 'boolean') {
			stored.enabled = body.enabled;
		}
		if ('roles' in body && Array.isArray(body.roles)) {
			stored.roles = body.roles as string[];
		}
		if ('permissions' in body && Array.isArray(body.permissions)) {
			stored.permissions = body.permissions as string[];
		}
		if ('credits' in body) {
			if (body.credits === null) {
				delete stored.creditsRemaining;
			} else if (typeof body.credits === 'object') {
				const c = body.credits as Record<string, unknown>;
				if ('remaining' in c) {
					stored.creditsRemaining =
						typeof c.remaining === 'number' ? c.remaining : null;
				}
			}
		}
		if ('ratelimits' in body) {
			if (body.ratelimits === null) delete stored.ratelimits;
			else if (Array.isArray(body.ratelimits)) {
				stored.ratelimits = body.ratelimits as Array<Record<string, unknown>>;
			}
		}
		stored.updatedAt = Date.now();

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {},
		});
	}

	#handleDeleteKey(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const keyId = body.keyId;
		if (typeof keyId !== 'string') {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'keyId is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}
		const stored = this.#keys.get(keyId);
		if (!stored || stored.deleted) {
			this.#sendProblem(
				res,
				404,
				requestId,
				'Not Found',
				`Key ${keyId} was not found`,
				'https://unkey.com/docs/errors/unkey/resource/not_found',
			);
			return;
		}

		stored.deleted = true;
		if (body.permanent === true) {
			this.#keys.delete(keyId);
			this.#keysByPlaintext.delete(stored.plaintext);
		}

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {},
		});
	}

	#handleListKeys(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const apiId = body.apiId;
		if (typeof apiId !== 'string' || apiId.length === 0) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'apiId is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}

		const limit = typeof body.limit === 'number' ? body.limit : 100;
		const externalId = typeof body.externalId === 'string' ? body.externalId : undefined;
		const decrypt = body.decrypt === true;
		const cursorOffset =
			typeof body.cursor === 'string' && body.cursor.startsWith('offset:')
				? Number(body.cursor.slice('offset:'.length))
				: 0;

		const matching = Array.from(this.#keys.values()).filter(
			(k) =>
				!k.deleted &&
				k.apiId === apiId &&
				(externalId === undefined || k.externalId === externalId),
		);

		const slice = matching.slice(cursorOffset, cursorOffset + limit);
		const nextOffset = cursorOffset + slice.length;
		const hasMore = nextOffset < matching.length;

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: slice.map((k) => ({
				keyId: k.keyId,
				start: k.start,
				createdAt: k.createdAt,
				enabled: k.enabled,
				...(k.name !== undefined ? { name: k.name } : {}),
				...(k.updatedAt !== undefined ? { updatedAt: k.updatedAt } : {}),
				...(k.expires !== undefined ? { expires: k.expires } : {}),
				...(k.meta !== undefined ? { meta: k.meta } : {}),
				...(k.roles !== undefined ? { roles: k.roles } : {}),
				...(k.permissions !== undefined ? { permissions: k.permissions } : {}),
				...(decrypt && k.recoverable ? { plaintext: k.plaintext } : {}),
			})),
			pagination: {
				hasMore,
				...(hasMore ? { cursor: `offset:${nextOffset}` } : {}),
			},
		});
	}

	#handleRatelimitLimit(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const namespace = body.namespace;
		const identifier = body.identifier;
		const limit = body.limit;
		const duration = body.duration;
		const cost = typeof body.cost === 'number' ? body.cost : 1;
		const record = typeof body.record === 'string' ? body.record : 'IF_ALLOWED';

		if (
			typeof namespace !== 'string' ||
			typeof identifier !== 'string' ||
			typeof limit !== 'number' ||
			typeof duration !== 'number'
		) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'namespace, identifier, limit, and duration are required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}

		const bucketKey = `${namespace}::${identifier}`;
		const used = this.#ratelimitCounters.get(bucketKey) ?? 0;
		const fits = used + cost <= limit;

		let nextUsed = used;
		if (record === 'ALWAYS' || (record === 'IF_ALLOWED' && fits)) {
			nextUsed = used + cost;
			this.#ratelimitCounters.set(bucketKey, nextUsed);
		}

		const remaining = Math.max(0, limit - nextUsed);
		const retryAfter = fits ? 0 : Math.max(100, Math.floor(duration / 10));

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {
				allowed: fits,
				limit,
				remaining,
				retryAfter,
			},
		});
	}

	#handleCreateIdentity(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const externalId = body.externalId;
		if (typeof externalId !== 'string' || externalId.length === 0) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'externalId is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}

		const duplicate = Array.from(this.#identities.values()).find(
			(entry) => entry.externalId === externalId,
		);
		if (duplicate !== undefined) {
			this.#sendProblem(
				res,
				409,
				requestId,
				'Conflict',
				`Identity with externalId ${externalId} already exists`,
				'https://unkey.com/docs/errors/unkey/data/identity_already_exists',
			);
			return;
		}

		this.#identitySeq += 1;
		const id = `id_mock_${String(this.#identitySeq).padStart(4, '0')}`;
		const stored: StoredIdentity = {
			id,
			externalId,
			...(body.meta !== undefined && body.meta !== null
				? { meta: body.meta as Record<string, unknown> }
				: {}),
			...(Array.isArray(body.ratelimits)
				? {
						ratelimits: (body.ratelimits as Array<Record<string, unknown>>).map(
							(rl, index) => ({
								id: `rl_${this.#identitySeq}_${index}`,
								...rl,
							}),
						),
					}
				: {}),
		};
		this.#identities.set(id, stored);

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: {
				identityId: id,
			},
		});
	}

	#handleGetIdentity(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const lookup = body.identity;
		if (typeof lookup !== 'string' || lookup.length === 0) {
			this.#sendProblem(
				res,
				400,
				requestId,
				'Bad Request',
				'identity is required',
				'https://unkey.com/docs/errors/unkey/application/invalid_input',
			);
			return;
		}

		const found =
			this.#identities.get(lookup) ??
			Array.from(this.#identities.values()).find((entry) => entry.externalId === lookup);
		if (!found) {
			this.#sendProblem(
				res,
				404,
				requestId,
				'Not Found',
				`Identity ${lookup} not found`,
				'https://unkey.com/docs/errors/unkey/resource/not_found',
			);
			return;
		}

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: found,
		});
	}

	#handleListIdentities(
		res: ServerResponse,
		requestId: string,
		body: Record<string, unknown>,
	): void {
		const limit = typeof body.limit === 'number' ? body.limit : 100;
		const search =
			typeof body.search === 'string' && body.search.length > 0
				? body.search.toLowerCase()
				: undefined;
		const cursorOffset =
			typeof body.cursor === 'string' && body.cursor.startsWith('offset:')
				? Number(body.cursor.slice('offset:'.length))
				: 0;

		const matching = Array.from(this.#identities.values()).filter(
			(entry) =>
				search === undefined ||
				entry.id.toLowerCase().includes(search) ||
				entry.externalId.toLowerCase().includes(search),
		);

		const slice = matching.slice(cursorOffset, cursorOffset + limit);
		const nextOffset = cursorOffset + slice.length;
		const hasMore = nextOffset < matching.length;

		this.#sendJson(res, 200, {
			meta: { requestId },
			data: slice,
			pagination: {
				hasMore,
				...(hasMore ? { cursor: `offset:${nextOffset}` } : {}),
			},
		});
	}
}
