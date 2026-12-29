import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INode,
	INodeExecutionData,
} from 'n8n-workflow';
import { UnkeyApi } from '../credentials/UnkeyApi.credentials';
import { Unkey } from '../nodes/Unkey/Unkey.node';
import { MockUnkeyServer } from './mockUnkeyServer';

const NODE_ROOT_KEY = 'unkey_node_integration_secret_4242';

interface HarnessOptions {
	readonly items?: INodeExecutionData[];
	readonly paramsByItem: ReadonlyArray<Record<string, unknown>>;
	readonly credentials: Record<string, unknown>;
	readonly continueOnFail?: boolean;
	readonly customHttpRequest?: (options: IHttpRequestOptions) => Promise<unknown>;
}

function createExecuteHarness(options: HarnessOptions): IExecuteFunctions {
	const items =
		options.items ?? options.paramsByItem.map((_, i) => ({ json: { row: i } }));

	const node: INode = {
		id: 'node_unkey_test',
		name: 'Unkey',
		type: 'n8n-nodes-unkey.unkey',
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};

	const defaultHttpRequest = async (reqOpts: IHttpRequestOptions): Promise<unknown> => {
		const res = await fetch(String(reqOpts.url), {
			method: reqOpts.method ?? 'POST',
			headers: (reqOpts.headers ?? {}) as Record<string, string>,
			body: reqOpts.body !== undefined ? JSON.stringify(reqOpts.body) : null,
		});
		const text = await res.text();
		let parsed: unknown = text;
		if (text.trim() !== '') {
			try {
				parsed = JSON.parse(text) as unknown;
			} catch {
				parsed = text;
			}
		}
		if (reqOpts.returnFullResponse) {
			return { statusCode: res.status, body: parsed };
		}
		return parsed;
	};

	const harness = {
		getNode: () => node,
		getInputData: () => items,
		getCredentials: async (name: string) => {
			assert.equal(name, 'unkeyApi');
			return options.credentials as IDataObject;
		},
		getNodeParameter: (
			paramName: string,
			itemIndex: number,
			fallbackValue?: unknown,
		) => {
			const itemParams = options.paramsByItem[itemIndex] ?? {};
			if (paramName in itemParams) {
				return itemParams[paramName];
			}
			return fallbackValue;
		},
		continueOnFail: () => options.continueOnFail ?? false,
		helpers: {
			httpRequest: options.customHttpRequest ?? defaultHttpRequest,
		},
	};

	return harness as unknown as IExecuteFunctions;
}

describe('UnkeyApi credentials & Unkey n8n node integration against local mock server', () => {
	let server: MockUnkeyServer;
	const node = new Unkey();
	const creds = new UnkeyApi();

	before(async () => {
		server = new MockUnkeyServer(NODE_ROOT_KEY);
		await server.start();
	});

	after(async () => {
		await server.stop();
	});

	it('defines valid UnkeyApi credential metadata, password masking, Bearer auth, and authenticated test request', async () => {
		assert.equal(creds.name, 'unkeyApi');
		const rootKeyProp = creds.properties.find((p) => p.name === 'rootKey');
		const baseUrlProp = creds.properties.find((p) => p.name === 'baseUrl');
		assert.ok(rootKeyProp);
		assert.equal(rootKeyProp.required, true);
		assert.equal(rootKeyProp.typeOptions?.password, true);
		assert.ok(baseUrlProp);
		assert.equal(baseUrlProp.default, 'https://api.unkey.com');
		assert.equal(creds.authenticate.type, 'generic');
		assert.equal(
			creds.authenticate.properties.headers?.Authorization,
			'=Bearer {{$credentials.rootKey}}',
		);
		assert.equal(creds.test.request.method, 'POST');
		assert.equal(creds.test.request.url, '/v2/identities.listIdentities');

		// Execute the credential test endpoint against local mock server (valid + invalid token)
		const okRes = await fetch(`${server.baseUrl}${creds.test.request.url}`, {
			method: creds.test.request.method ?? 'POST',
			headers: {
				Authorization: `Bearer ${NODE_ROOT_KEY}`,
				'Content-Type': 'application/json',
				Accept: 'application/json',
			},
			body: JSON.stringify(creds.test.request.body),
		});
		assert.equal(okRes.status, 200);

		const badRes = await fetch(`${server.baseUrl}${creds.test.request.url}`, {
			method: creds.test.request.method ?? 'POST',
			headers: {
				Authorization: 'Bearer invalid_token',
				'Content-Type': 'application/json',
				Accept: 'application/json',
			},
			body: JSON.stringify(creds.test.request.body),
		});
		assert.equal(badRes.status, 401);
	});

	it('executes all 9 node operations end-to-end (Keys, Ratelimit, Identities) with real HTTP & pagination', async () => {
		const credentials = { baseUrl: server.baseUrl, rootKey: NODE_ROOT_KEY };

		// 1. Identities: Create (2 items in one batch)
		const createIdOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'identities',
						operation: 'create',
						externalId: 'n8n_user_1',
						additionalFields: { meta: '{"tier":"pro"}' },
					},
					{
						resource: 'identities',
						operation: 'create',
						externalId: 'n8n_user_2',
						additionalFields: {},
					},
				],
			}),
		);
		assert.equal(createIdOut[0]?.length, 2);
		const identityId1 = createIdOut[0]?.[0]?.json.identityId as string;
		assert.match(identityId1, /^id_mock_/);
		assert.deepEqual(createIdOut[0]?.[1]?.pairedItem, { item: 1 });

		// 2. Identities: Get
		const getIdOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'identities',
						operation: 'get',
						identity: 'n8n_user_1',
					},
				],
			}),
		);
		assert.equal(getIdOut[0]?.[0]?.json.id, identityId1);
		assert.deepEqual(getIdOut[0]?.[0]?.json.meta, { tier: 'pro' });

		// 3. Identities: List (returnAll across pages)
		const listIdOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'identities',
						operation: 'list',
						returnAll: true,
						filters: { search: 'n8n_user_' },
					},
				],
			}),
		);
		assert.equal(listIdOut[0]?.length, 2);

		// 4. Keys: Create (2 keys)
		const createKeyOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'create',
						apiId: 'api_n8n_01',
						additionalFields: {
							prefix: 'n8n',
							name: 'Workflow Key 1',
							externalId: 'n8n_user_1',
							permissions: 'jobs.run, jobs.read',
							meta: '{"source":"workflow"}',
						},
					},
					{
						resource: 'keys',
						operation: 'create',
						apiId: 'api_n8n_01',
						additionalFields: {
							name: 'Workflow Key 2',
						},
					},
				],
			}),
		);
		assert.equal(createKeyOut[0]?.length, 2);
		const keyId1 = createKeyOut[0]?.[0]?.json.keyId as string;
		const plaintextKey1 = createKeyOut[0]?.[0]?.json.key as string;
		assert.ok(keyId1 && plaintextKey1);

		// 5. Keys: Verify
		const verifyKeyOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'verify',
						key: plaintextKey1,
						additionalFields: { permissions: 'jobs.run' },
					},
				],
			}),
		);
		assert.equal(verifyKeyOut[0]?.[0]?.json.valid, true);
		assert.equal(verifyKeyOut[0]?.[0]?.json.code, 'VALID');

		// 6. Keys: Update (clearMeta + rename)
		const updateKeyOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'update',
						keyId: keyId1,
						updateFields: {
							name: 'Renamed Workflow Key',
							clearMeta: true,
						},
					},
				],
			}),
		);
		assert.equal(updateKeyOut[0]?.[0]?.json.updated, true);
		assert.equal(updateKeyOut[0]?.[0]?.json.keyId, keyId1);

		// 7. Keys: List (single page limit=1, then returnAll=true)
		const listKeysSingle = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'list',
						apiId: 'api_n8n_01',
						returnAll: false,
						limit: 1,
						filters: {},
					},
				],
			}),
		);
		assert.equal(listKeysSingle[0]?.length, 1);

		const listKeysAll = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'list',
						apiId: 'api_n8n_01',
						returnAll: true,
						filters: {},
					},
				],
			}),
		);
		assert.equal(listKeysAll[0]?.length, 2);

		// 8. Keys: Revoke
		const revokeKeyOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'revoke',
						keyId: keyId1,
						permanent: true,
					},
				],
			}),
		);
		assert.equal(revokeKeyOut[0]?.[0]?.json.revoked, true);
		assert.equal(revokeKeyOut[0]?.[0]?.json.permanent, true);

		// 9. Ratelimit: Limit
		const rlOut = await node.execute.call(
			createExecuteHarness({
				credentials,
				paramsByItem: [
					{
						resource: 'ratelimit',
						operation: 'limit',
						namespace: 'n8n.webhooks',
						identifier: 'client_99',
						limit: 10,
						duration: 60_000,
						additionalFields: { cost: 4, record: 'IF_ALLOWED' },
					},
				],
			}),
		);
		assert.equal(rlOut[0]?.[0]?.json.allowed, true);
		assert.equal(rlOut[0]?.[0]?.json.remaining, 6);
	});

	it('never leaks rootKey or verified API key in thrown errors or continueOnFail output', async () => {
		const credentials = { baseUrl: server.baseUrl, rootKey: NODE_ROOT_KEY };
		const customerKey = 'sk_live_secret_customer_key_5555';

		// Case A: Upstream echoes both rootKey and customerKey; continueOnFail = false
		server.injectNextFault({ status: 500, echoSecrets: true });
		await assert.rejects(
			async () => {
				await node.execute.call(
					createExecuteHarness({
						credentials,
						continueOnFail: false,
						paramsByItem: [
							{
								resource: 'keys',
								operation: 'verify',
								key: customerKey,
								additionalFields: {},
							},
						],
					}),
				);
			},
			(error: unknown) => {
				assert.ok(error instanceof Error);
				const serialized = JSON.stringify(error, Object.getOwnPropertyNames(error));
				assert.equal(
					serialized.includes(NODE_ROOT_KEY),
					false,
					`rootKey leaked in NodeApiError: ${serialized}`,
				);
				assert.equal(
					serialized.includes(customerKey),
					false,
					`customerKey leaked in NodeApiError: ${serialized}`,
				);
				return true;
			},
		);

		// Case B: Transport throws raw secret text; continueOnFail = true
		const out = await node.execute.call(
			createExecuteHarness({
				credentials,
				continueOnFail: true,
				customHttpRequest: async (reqOpts) => {
					throw new Error(
						`Socket hang up header=${String(reqOpts.headers?.Authorization)} body=${JSON.stringify(reqOpts.body)}`,
					);
				},
				paramsByItem: [
					{
						resource: 'keys',
						operation: 'verify',
						key: customerKey,
						additionalFields: {},
					},
				],
			}),
		);
		const serializedOut = JSON.stringify(out[0]?.[0]?.json ?? {});
		const errorText = String(out[0]?.[0]?.json.error ?? '');
		assert.ok(errorText.length > 0);
		assert.equal(serializedOut.includes(NODE_ROOT_KEY), false, `rootKey leaked: ${serializedOut}`);
		assert.equal(serializedOut.includes(customerKey), false, `customerKey leaked: ${serializedOut}`);
		assert.ok(serializedOut.includes('[REDACTED]'));
	});

	it('emits valid CommonJS n8n entrypoints declared in package.json', () => {
		const repoRoot = path.resolve(__dirname, '../..');
		const pkg = JSON.parse(
			fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
		) as {
			n8n: { credentials: string[]; nodes: string[] };
		};

		for (const rel of [...pkg.n8n.credentials, ...pkg.n8n.nodes]) {
			const abs = path.join(repoRoot, rel);
			assert.equal(fs.existsSync(abs), true, `Missing built entrypoint: ${rel}`);
		}
		assert.equal(
			fs.existsSync(path.join(repoRoot, 'dist/nodes/Unkey/unkey.svg')),
			true,
			'Missing copied node SVG icon in dist/',
		);
		assert.equal(
			fs.existsSync(path.join(repoRoot, 'README.md')),
			false,
			'README.md must remain absent in repo/ for external-comms to author',
		);
	});
});
