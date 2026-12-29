import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import util from 'node:util';
import {
	parseCreateIdentityInput,
	parseGetIdentityInput,
	parseListIdentitiesInput,
} from '../src/contracts/IdentitiesContracts';
import {
	parseCreateKeyInput,
	parseListKeysInput,
	parseRevokeKeyInput,
	parseUpdateKeyInput,
	parseVerifyKeyInput,
} from '../src/contracts/KeysContracts';
import { parseRatelimitLimitInput } from '../src/contracts/RatelimitContracts';
import { BaseUrl, DEFAULT_UNKEY_BASE_URL, parseUnkeyConfig } from '../src/domain/Primitives';
import { ApiKeySecret, redactText, RootKey } from '../src/domain/Secrets';

describe('Boundary parsing & opaque secrets', () => {
	it('BaseUrl defaults to https://api.unkey.com and strips trailing slashes', () => {
		const def = BaseUrl.parse(undefined);
		assert.equal(def.ok, true);
		if (def.ok) {
			assert.equal(def.value.value, DEFAULT_UNKEY_BASE_URL);
			assert.equal(def.value.resolve('/v2/keys.createKey'), 'https://api.unkey.com/v2/keys.createKey');
		}

		const custom = BaseUrl.parse('http://127.0.0.1:8787/proxy///');
		assert.equal(custom.ok, true);
		if (custom.ok) {
			assert.equal(custom.value.value, 'http://127.0.0.1:8787/proxy');
			assert.equal(
				custom.value.resolve('v2/keys.verifyKey'),
				'http://127.0.0.1:8787/proxy/v2/keys.verifyKey',
			);
		}
	});

	it('BaseUrl rejects non-http protocols, embedded credentials, query strings, and malformed URLs', () => {
		for (const bad of [
			'ftp://api.unkey.com',
			'javascript:alert(1)',
			'https://user:pass@api.unkey.com',
			'https://api.unkey.com?token=secret',
			'https://api.unkey.com#frag',
			'not-a-url',
		]) {
			const parsed = BaseUrl.parse(bad);
			assert.equal(parsed.ok, false, `Expected ${bad} to be rejected`);
		}
	});

	it('RootKey and ApiKeySecret have no text/JSON/inspect form that exposes secret material', () => {
		const rawRoot = 'unkey_super_secret_root_987654321';
		const rawApiKey = 'sk_live_customer_secret_123456789';

		const rootRes = RootKey.parse(rawRoot);
		const apiRes = ApiKeySecret.parse(rawApiKey);
		assert.equal(rootRes.ok, true);
		assert.equal(apiRes.ok, true);
		if (!rootRes.ok || !apiRes.ok) return;

		const root = rootRes.value;
		const apiKey = apiRes.value;

		const leakedRepresentations = [
			String(root),
			`${root}`,
			root.toString(),
			root.valueOf(),
			JSON.stringify({ root }),
			util.inspect(root),
			Object.keys(root).join(','),
			String(apiKey),
			`${apiKey}`,
			apiKey.toString(),
			apiKey.valueOf(),
			JSON.stringify({ apiKey }),
			util.inspect(apiKey),
			Object.keys(apiKey).join(','),
		];

		for (const repr of leakedRepresentations) {
			assert.equal(repr.includes(rawRoot), false, `RootKey leaked in: ${repr}`);
			assert.equal(repr.includes(rawApiKey), false, `ApiKeySecret leaked in: ${repr}`);
		}

		assert.equal(root.toAuthorizationHeader(), `Bearer ${rawRoot}`);
		assert.equal(apiKey.toWireValue(), rawApiKey);

		const scrubbed = redactText(
			`Failed Authorization: Bearer ${rawRoot} while verifying ${rawApiKey} and unkey_extra1234`,
			[root, apiKey],
		);
		assert.equal(scrubbed.includes(rawRoot), false);
		assert.equal(scrubbed.includes(rawApiKey), false);
		assert.equal(scrubbed.includes('unkey_extra1234'), false);
	});

	it('RootKey rejects empty strings, whitespace, and CRLF header injection without echoing input', () => {
		const injection = 'unkey_secret_abc\r\nX-Evil: 1';
		const parsed = parseUnkeyConfig({ rootKey: injection });
		assert.equal(parsed.ok, false);
		if (!parsed.ok) {
			assert.equal(parsed.error.field, 'rootKey');
			assert.equal(parsed.error.message.includes('unkey_secret_abc'), false);
		}

		const withSpace = RootKey.parse('unkey_a b');
		assert.equal(withSpace.ok, false);
		const empty = RootKey.parse('   ');
		assert.equal(empty.ok, false);
	});

	it('Keys boundary parsers enforce OpenAPI v2.0.0 constraints and support ISO-8601 expires', () => {
		const validCreate = parseCreateKeyInput({
			apiId: 'api_prod_123',
			prefix: 'prod',
			name: 'Billing Worker',
			byteLength: 24,
			externalId: 'org.user-42',
			meta: '{"plan":"pro"}',
			roles: 'admin, reader',
			permissions: 'docs.read, docs.write',
			expires: '2027-01-01T00:00:00.000Z',
			credits: '{"remaining":500,"refill":{"interval":"monthly","amount":500,"refillDay":1}}',
			ratelimits: '[{"name":"requests","limit":100,"duration":60000,"autoApply":true}]',
			enabled: true,
			recoverable: false,
		});
		assert.equal(validCreate.ok, true);
		if (validCreate.ok) {
			assert.equal(validCreate.value.expires, Date.parse('2027-01-01T00:00:00.000Z'));
			assert.deepEqual(validCreate.value.roles, ['admin', 'reader']);
			assert.deepEqual(validCreate.value.permissions, ['docs.read', 'docs.write']);
			assert.deepEqual(validCreate.value.meta, { plan: 'pro' });
		}

		assert.equal(parseCreateKeyInput({ apiId: 'bad-id!' }).ok, false);
		assert.equal(parseCreateKeyInput({ apiId: 'api_123', byteLength: 8 }).ok, false);
		assert.equal(
			parseCreateKeyInput({
				apiId: 'api_123',
				credits: { remaining: 10, refill: { interval: 'daily', amount: 10, refillDay: 5 } },
			}).ok,
			false,
		);
		assert.equal(parseCreateKeyInput({ apiId: 'api_123', meta: '[1,2,3]' }).ok, false);

		const verify = parseVerifyKeyInput({
			key: 'sk_live_abc123',
			permissions: 'docs.read AND users.view',
			creditsCost: 2,
			tags: 'env=prod, region=us-east',
			keyspaces: 'ks_123',
		});
		assert.equal(verify.ok, true);

		const updateNulls = parseUpdateKeyInput({
			keyId: 'key_abc123',
			name: null,
			meta: null,
			expires: null,
			credits: null,
			ratelimits: null,
		});
		assert.equal(updateNulls.ok, true);
		if (updateNulls.ok) {
			assert.equal(updateNulls.value.name, null);
			assert.equal(updateNulls.value.meta, null);
			assert.equal(updateNulls.value.expires, null);
		}

		assert.equal(parseRevokeKeyInput({ keyId: 'k!' }).ok, false);
		assert.equal(parseListKeysInput({ apiId: 'api_123', limit: 101 }).ok, false);
		assert.equal(parseListKeysInput({ apiId: 'api_123', limit: 0 }).ok, false);
	});

	it('Ratelimit and Identities boundary parsers enforce duration, record mode, and ID bounds', () => {
		const rlOk = parseRatelimitLimitInput({
			namespace: 'api.requests',
			identifier: 'user_42',
			limit: 100,
			duration: 60_000,
			cost: 2,
			record: 'IF_ALLOWED',
		});
		assert.equal(rlOk.ok, true);

		// v3/ratelimit.limit requires duration >= 10000ms and <= 86400000ms
		assert.equal(
			parseRatelimitLimitInput({
				namespace: 'api.requests',
				identifier: 'user_42',
				limit: 100,
				duration: 9_999,
			}).ok,
			false,
		);
		assert.equal(
			parseRatelimitLimitInput({
				namespace: 'api.requests',
				identifier: 'user_42',
				limit: 100,
				duration: 86_400_001,
			}).ok,
			false,
		);
		assert.equal(
			parseRatelimitLimitInput({
				namespace: 'api.requests',
				identifier: 'user_42',
				limit: 100,
				duration: 60_000,
				record: 'INVALID_MODE',
			}).ok,
			false,
		);

		assert.equal(parseCreateIdentityInput({ externalId: 'user_123', meta: '{"tier":"pro"}' }).ok, true);
		assert.equal(parseCreateIdentityInput({ externalId: 'invalid id with spaces' }).ok, false);
		assert.equal(parseGetIdentityInput({ identity: '' }).ok, false);
		assert.equal(parseListIdentitiesInput({ limit: 50, search: 'user' }).ok, true);
		assert.equal(parseListIdentitiesInput({ limit: 200 }).ok, false);
	});
});
