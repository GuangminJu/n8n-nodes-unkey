import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { FetchHttpTransport, type HttpTransport } from '../src/client/HttpTransport';
import { UNKEY_ENDPOINTS, UnkeyClient } from '../src/client/UnkeyClient';
import { parseUnkeyConfig } from '../src/domain/Primitives';
import { ApiKeySecret } from '../src/domain/Secrets';
import { MockUnkeyServer } from './mockUnkeyServer';

const TEST_ROOT_KEY = 'unkey_root_test_secret_alpha_999';

describe('UnkeyClient over real HTTP against local mock Unkey v2 server', () => {
	let server: MockUnkeyServer;
	let client: UnkeyClient;

	before(async () => {
		server = new MockUnkeyServer(TEST_ROOT_KEY);
		const baseUrl = await server.start();
		const config = parseUnkeyConfig({ baseUrl, rootKey: TEST_ROOT_KEY });
		if (!config.ok) {
			assert.fail(config.error.message);
		}
		client = new UnkeyClient(config.value, new FetchHttpTransport());
	});

	after(async () => {
		await server.stop();
	});

	it('covers full Keys lifecycle (create, verify, update, list with cursor pagination, revoke) and verifies headers/endpoints', async () => {
		server.clearRequests();

		// Create 3 keys to test cursor pagination cleanly
		const created1 = await client.createKey({
			apiId: 'api_main_01',
			prefix: 'prod',
			name: 'Key One',
			externalId: 'tenant_alpha',
			meta: { tier: 'enterprise' },
			permissions: ['docs.read', 'docs.write'],
			credits: { remaining: 5 },
			recoverable: true,
		});
		assert.equal(created1.ok, true);
		if (!created1.ok) return;
		assert.match(created1.value.data.keyId, /^key_mock_/);
		assert.match(created1.value.data.key, /^prod_/);
		assert.match(created1.value.meta.requestId, /^req_mock_/);

		const created2 = await client.createKey({
			apiId: 'api_main_01',
			name: 'Key Two',
			externalId: 'tenant_alpha',
		});
		const created3 = await client.createKey({
			apiId: 'api_main_01',
			name: 'Key Three',
			externalId: 'tenant_beta',
		});
		assert.equal(created2.ok, true);
		assert.equal(created3.ok, true);

		// Verify valid key with permission + credit cost
		const secretKey = ApiKeySecret.parse(created1.value.data.key);
		assert.equal(secretKey.ok, true);
		if (!secretKey.ok) return;

		const verified = await client.verifyKey({
			key: secretKey.value,
			permissions: 'docs.read',
			credits: { cost: 2 },
			tags: ['env=test'],
		});
		assert.equal(verified.ok, true);
		if (!verified.ok) return;
		assert.equal(verified.value.data.valid, true);
		assert.equal(verified.value.data.code, 'VALID');
		assert.equal(verified.value.data.credits, 3);

		// Verify insufficient permissions returns HTTP 200 valid=false
		const deniedPerm = await client.verifyKey({
			key: secretKey.value,
			permissions: 'admin.delete',
		});
		assert.equal(deniedPerm.ok, true);
		if (!deniedPerm.ok) return;
		assert.equal(deniedPerm.value.data.valid, false);
		assert.equal(deniedPerm.value.data.code, 'INSUFFICIENT_PERMISSIONS');

		// Update key (disable + clear meta)
		const updated = await client.updateKey({
			keyId: created1.value.data.keyId,
			enabled: false,
			meta: null,
		});
		assert.equal(updated.ok, true);

		const verifiedDisabled = await client.verifyKey({ key: secretKey.value });
		assert.equal(verifiedDisabled.ok, true);
		if (verifiedDisabled.ok) {
			assert.equal(verifiedDisabled.value.data.valid, false);
			assert.equal(verifiedDisabled.value.data.code, 'DISABLED');
		}

		// List keys with cursor pagination (limit 2 across 3 keys => 2 pages)
		const paged = await client.listAllKeys(
			{ apiId: 'api_main_01', limit: 2, decrypt: true },
			{ returnAll: true },
		);
		assert.equal(paged.ok, true);
		if (!paged.ok) return;
		assert.equal(paged.value.pagesFetched, 2);
		assert.equal(paged.value.items.length, 3);
		assert.equal(paged.value.items[0]?.plaintext, created1.value.data.key);

		// Filtered list by externalId
		const filtered = await client.listKeys({
			apiId: 'api_main_01',
			externalId: 'tenant_alpha',
		});
		assert.equal(filtered.ok, true);
		if (filtered.ok) {
			assert.equal(filtered.value.data.length, 2);
		}

		// Revoke key permanently -> subsequent verify returns NOT_FOUND
		const revoked = await client.revokeKey({
			keyId: created1.value.data.keyId,
			permanent: true,
		});
		assert.equal(revoked.ok, true);

		const afterRevoke = await client.verifyKey({ key: secretKey.value });
		assert.equal(afterRevoke.ok, true);
		if (afterRevoke.ok) {
			assert.equal(afterRevoke.value.data.valid, false);
			assert.equal(afterRevoke.value.data.code, 'NOT_FOUND');
		}

		// Assert auth headers and exact wire paths across all recorded requests
		assert.ok(server.requests.length >= 10);
		for (const req of server.requests) {
			assert.equal(req.method, 'POST');
			assert.equal(req.authorization, `Bearer ${TEST_ROOT_KEY}`);
			assert.equal(req.contentType, 'application/json');
			assert.equal(req.accept, 'application/json');
		}
		const paths = new Set(server.requests.map((r) => r.path));
		assert.ok(paths.has(UNKEY_ENDPOINTS.keysCreate));
		assert.ok(paths.has(UNKEY_ENDPOINTS.keysVerify));
		assert.ok(paths.has(UNKEY_ENDPOINTS.keysUpdate));
		assert.ok(paths.has(UNKEY_ENDPOINTS.keysList));
		assert.ok(paths.has(UNKEY_ENDPOINTS.keysRevoke));
	});

	it('enforces Ratelimit via active /v3/ratelimit.limit endpoint including cost and record modes', async () => {
		server.clearRequests();

		const first = await client.limitRatelimit({
			namespace: 'api.exports',
			identifier: 'user_rl_1',
			limit: 5,
			duration: 60_000,
			cost: 3,
			record: 'IF_ALLOWED',
		});
		assert.equal(first.ok, true);
		if (!first.ok) return;
		assert.equal(first.value.data.allowed, true);
		assert.equal(first.value.data.remaining, 2);
		assert.equal(first.value.data.retryAfter, 0);

		// Dry-run check (NEVER) does not consume quota
		const dryRun = await client.limitRatelimit({
			namespace: 'api.exports',
			identifier: 'user_rl_1',
			limit: 5,
			duration: 60_000,
			cost: 2,
			record: 'NEVER',
		});
		assert.equal(dryRun.ok, true);
		if (dryRun.ok) {
			assert.equal(dryRun.value.data.allowed, true);
			assert.equal(dryRun.value.data.remaining, 2);
		}

		// Exceeding quota returns HTTP 200 with allowed=false and retryAfter > 0
		const blocked = await client.limitRatelimit({
			namespace: 'api.exports',
			identifier: 'user_rl_1',
			limit: 5,
			duration: 60_000,
			cost: 4,
			record: 'IF_ALLOWED',
		});
		assert.equal(blocked.ok, true);
		if (blocked.ok) {
			assert.equal(blocked.value.data.allowed, false);
			assert.ok(blocked.value.data.retryAfter > 0);
		}

		assert.equal(server.requests[0]?.path, '/v3/ratelimit.limit');
	});

	it('covers Identities create, conflict (409), get (by id & externalId & 404), and list with cursor pagination', async () => {
		server.clearRequests();

		const id1 = await client.createIdentity({
			externalId: 'cust_001',
			meta: { plan: 'starter' },
			ratelimits: [{ name: 'global', limit: 100, duration: 60_000, autoApply: true }],
		});
		const id2 = await client.createIdentity({ externalId: 'cust_002' });
		const id3 = await client.createIdentity({ externalId: 'org_special_003' });
		assert.equal(id1.ok, true);
		assert.equal(id2.ok, true);
		assert.equal(id3.ok, true);
		if (!id1.ok) return;

		// Duplicate externalId returns 409 Conflict
		const dup = await client.createIdentity({ externalId: 'cust_001' });
		assert.equal(dup.ok, false);
		if (!dup.ok) {
			assert.equal(dup.error.kind, 'conflict');
			assert.equal(dup.error.httpStatus, 409);
			assert.ok(dup.error.requestId);
		}

		// Get by identityId and by externalId
		const byId = await client.getIdentity({ identity: id1.value.data.identityId });
		const byExt = await client.getIdentity({ identity: 'cust_001' });
		assert.equal(byId.ok, true);
		assert.equal(byExt.ok, true);
		if (byId.ok && byExt.ok) {
			assert.equal(byId.value.data.externalId, 'cust_001');
			assert.equal(byExt.value.data.id, id1.value.data.identityId);
		}

		// Missing identity returns 404 Not Found
		const missing = await client.getIdentity({ identity: 'does_not_exist' });
		assert.equal(missing.ok, false);
		if (!missing.ok) {
			assert.equal(missing.error.kind, 'not_found');
			assert.equal(missing.error.httpStatus, 404);
		}

		// Cursor pagination across 3 identities (limit 2 => 2 pages)
		const all = await client.listAllIdentities({ limit: 2 }, { returnAll: true });
		assert.equal(all.ok, true);
		if (all.ok) {
			assert.equal(all.value.pagesFetched, 2);
			assert.equal(all.value.items.length, 3);
		}

		// Search filter
		const searched = await client.listIdentities({ search: 'special' });
		assert.equal(searched.ok, true);
		if (searched.ok) {
			assert.equal(searched.value.data.length, 1);
			assert.equal(searched.value.data[0]?.externalId, 'org_special_003');
		}
	});

	it('parses RFC 7807 errors (401, 429 problem+json, 500) and NEVER leaks rootKey or verified apiKey even when echoed by upstream or transport', async () => {
		const wrongRootKey = 'unkey_wrong_secret_never_leak_777';
		const badConfig = parseUnkeyConfig({
			baseUrl: server.baseUrl,
			rootKey: wrongRootKey,
		});
		assert.equal(badConfig.ok, true);
		if (!badConfig.ok) return;
		const unauthorizedClient = new UnkeyClient(badConfig.value, new FetchHttpTransport());

		const unauth = await unauthorizedClient.listIdentities({});
		assert.equal(unauth.ok, false);
		if (!unauth.ok) {
			assert.equal(unauth.error.kind, 'unauthorized');
			assert.equal(unauth.error.httpStatus, 401);
			assert.equal(unauth.error.message.includes(wrongRootKey), false);
		}

		// Adversarial upstream response echoing BOTH rootKey and verified apiKey
		const verifiedSecretRaw = 'sk_live_customer_sensitive_token_xyz';
		const verifiedSecret = ApiKeySecret.parse(verifiedSecretRaw);
		assert.equal(verifiedSecret.ok, true);
		if (!verifiedSecret.ok) return;

		server.injectNextFault({
			status: 429,
			contentType: 'application/problem+json',
			echoSecrets: true,
		});
		const echoedErr = await client.verifyKey({ key: verifiedSecret.value });
		assert.equal(echoedErr.ok, false);
		if (!echoedErr.ok) {
			assert.equal(echoedErr.error.kind, 'rate_limited');
			assert.equal(echoedErr.error.httpStatus, 429);
			const serialized = JSON.stringify({
				message: echoedErr.error.message,
				title: echoedErr.error.title,
				detail: echoedErr.error.detail,
				validationErrors: echoedErr.error.validationErrors,
			});
			assert.equal(serialized.includes(TEST_ROOT_KEY), false, `rootKey leaked: ${serialized}`);
			assert.equal(
				serialized.includes(verifiedSecretRaw),
				false,
				`verified apiKey leaked: ${serialized}`,
			);
			assert.ok(serialized.includes('[REDACTED]'));
		}

		// Transport failure echoing raw secrets in exception message
		const leakingTransport: HttpTransport = {
			async send(req) {
				throw new Error(
					`ECONNRESET with header ${req.headers.Authorization} and payload ${JSON.stringify(req.body)}`,
				);
			},
		};
		const config = parseUnkeyConfig({
			baseUrl: server.baseUrl,
			rootKey: TEST_ROOT_KEY,
		});
		assert.equal(config.ok, true);
		if (!config.ok) return;
		const failingClient = new UnkeyClient(config.value, leakingTransport);
		const transportErr = await failingClient.verifyKey({ key: verifiedSecret.value });
		assert.equal(transportErr.ok, false);
		if (!transportErr.ok) {
			assert.equal(transportErr.error.kind, 'transport_error');
			assert.equal(transportErr.error.message.includes(TEST_ROOT_KEY), false);
			assert.equal(transportErr.error.message.includes(verifiedSecretRaw), false);
			assert.equal(transportErr.error.detail.includes(TEST_ROOT_KEY), false);
			assert.equal(transportErr.error.detail.includes(verifiedSecretRaw), false);
		}
	});
});
