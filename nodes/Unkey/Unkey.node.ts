import {
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';
import { UnkeyClient } from '../../src/client/UnkeyClient';
import { UnkeyApiError } from '../../src/contracts/EnvelopeContracts';
import {
	parseCreateIdentityInput,
	parseGetIdentityInput,
	parseListIdentitiesInput,
} from '../../src/contracts/IdentitiesContracts';
import {
	parseCreateKeyInput,
	parseListKeysInput,
	parseRevokeKeyInput,
	parseUpdateKeyInput,
	parseVerifyKeyInput,
} from '../../src/contracts/KeysContracts';
import { parseRatelimitLimitInput } from '../../src/contracts/RatelimitContracts';
import { parseUnkeyConfig } from '../../src/domain/Primitives';
import { assertNever, BoundaryValidationError } from '../../src/domain/Result';
import { type RedactableSecret, redactText } from '../../src/domain/Secrets';
import { identitiesFields, identitiesOperations } from './descriptions/IdentitiesDescription';
import { keysFields, keysOperations } from './descriptions/KeysDescription';
import { ratelimitFields, ratelimitOperations } from './descriptions/RatelimitDescription';
import { N8nHttpTransport } from './N8nHttpTransport';

type UnkeyResource = 'keys' | 'ratelimit' | 'identities';
type KeysOperation = 'create' | 'verify' | 'update' | 'revoke' | 'list';
type RatelimitOperation = 'limit';
type IdentitiesOperation = 'create' | 'get' | 'list';

function toDataObject(value: unknown): IDataObject {
	return value as IDataObject;
}

function toSafeNodeError(
	context: IExecuteFunctions,
	error: unknown,
	itemIndex: number,
	secrets: readonly RedactableSecret[],
): Error {
	if (error instanceof BoundaryValidationError) {
		return new NodeOperationError(
			context.getNode(),
			redactText(error.message, secrets),
			{ itemIndex },
		);
	}
	if (error instanceof UnkeyApiError) {
		const errorPayload: JsonObject = {
			message: redactText(error.message, secrets),
			title: redactText(error.title, secrets),
			detail: redactText(error.detail, secrets),
			kind: error.kind,
			...(error.httpStatus !== undefined ? { statusCode: error.httpStatus } : {}),
			...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
			...(error.errorType !== undefined ? { type: error.errorType } : {}),
		};
		return new NodeApiError(context.getNode(), errorPayload, {
			itemIndex,
			message: redactText(error.message, secrets),
			description: redactText(error.detail, secrets),
			...(error.httpStatus !== undefined ? { httpCode: String(error.httpStatus) } : {}),
		});
	}
	const fallbackMessage = error instanceof Error ? error.message : 'Unexpected Unkey error';
	return new NodeOperationError(
		context.getNode(),
		redactText(fallbackMessage, secrets),
		{ itemIndex },
	);
}

async function executeKeysOperation(
	context: IExecuteFunctions,
	client: UnkeyClient,
	operation: KeysOperation,
	itemIndex: number,
	secrets: RedactableSecret[],
): Promise<IDataObject[]> {
	switch (operation) {
		case 'create': {
			const apiId = context.getNodeParameter('apiId', itemIndex);
			const additional = context.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
			const parsed = parseCreateKeyInput({ ...additional, apiId });
			if (!parsed.ok) throw parsed.error;
			const res = await client.createKey(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					...res.value.data,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'verify': {
			const key = context.getNodeParameter('key', itemIndex);
			const additional = context.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
			const parsed = parseVerifyKeyInput({ ...additional, key });
			if (!parsed.ok) throw parsed.error;
			secrets.push(parsed.value.key);
			const res = await client.verifyKey(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					...res.value.data,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'update': {
			const keyId = context.getNodeParameter('keyId', itemIndex);
			const updateFields = context.getNodeParameter('updateFields', itemIndex, {}) as IDataObject;
			const rawInput: Record<string, unknown> = { keyId };

			if (updateFields.clearName === true) {
				rawInput.name = null;
			} else if (updateFields.name !== undefined && updateFields.name !== '') {
				rawInput.name = updateFields.name;
			}

			if (updateFields.clearExternalId === true) {
				rawInput.externalId = null;
			} else if (updateFields.externalId !== undefined && updateFields.externalId !== '') {
				rawInput.externalId = updateFields.externalId;
			}

			if (updateFields.clearExpires === true) {
				rawInput.expires = null;
			} else if (updateFields.expires !== undefined && updateFields.expires !== '') {
				rawInput.expires = updateFields.expires;
			}

			if (updateFields.clearMeta === true) {
				rawInput.meta = null;
			} else if (updateFields.meta !== undefined && updateFields.meta !== '') {
				rawInput.meta = updateFields.meta;
			}

			if (updateFields.clearCredits === true) {
				rawInput.credits = null;
			} else if (updateFields.credits !== undefined && updateFields.credits !== '') {
				rawInput.credits = updateFields.credits;
			}

			if (updateFields.clearRatelimits === true) {
				rawInput.ratelimits = null;
			} else if (updateFields.ratelimits !== undefined && updateFields.ratelimits !== '') {
				rawInput.ratelimits = updateFields.ratelimits;
			}

			if (updateFields.enabled !== undefined) {
				rawInput.enabled = updateFields.enabled;
			}
			if (updateFields.roles !== undefined && updateFields.roles !== '') {
				rawInput.roles = updateFields.roles;
			}
			if (updateFields.permissions !== undefined && updateFields.permissions !== '') {
				rawInput.permissions = updateFields.permissions;
			}

			const parsed = parseUpdateKeyInput(rawInput);
			if (!parsed.ok) throw parsed.error;
			const res = await client.updateKey(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					updated: true,
					keyId: parsed.value.keyId,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'revoke': {
			const keyId = context.getNodeParameter('keyId', itemIndex);
			const permanent = context.getNodeParameter('permanent', itemIndex, false);
			const parsed = parseRevokeKeyInput({ keyId, permanent });
			if (!parsed.ok) throw parsed.error;
			const res = await client.revokeKey(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					revoked: true,
					keyId: parsed.value.keyId,
					permanent: parsed.value.permanent ?? false,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'list': {
			const apiId = context.getNodeParameter('apiId', itemIndex);
			const returnAll = context.getNodeParameter('returnAll', itemIndex, false) as boolean;
			const limit = returnAll
				? 100
				: (context.getNodeParameter('limit', itemIndex, 50) as number);
			const filters = context.getNodeParameter('filters', itemIndex, {}) as IDataObject;
			const parsed = parseListKeysInput({ ...filters, apiId, limit });
			if (!parsed.ok) throw parsed.error;

			const res = await client.listAllKeys(parsed.value, {
				returnAll,
				...(returnAll ? {} : { maxItems: parsed.value.limit ?? 50 }),
			});
			if (!res.ok) throw res.error;
			return res.value.items.map((item) =>
				toDataObject({
					...item,
					requestId: res.value.lastRequestId,
				}),
			);
		}

		default:
			return assertNever(operation);
	}
}

async function executeRatelimitOperation(
	context: IExecuteFunctions,
	client: UnkeyClient,
	operation: RatelimitOperation,
	itemIndex: number,
): Promise<IDataObject[]> {
	switch (operation) {
		case 'limit': {
			const namespace = context.getNodeParameter('namespace', itemIndex);
			const identifier = context.getNodeParameter('identifier', itemIndex);
			const limit = context.getNodeParameter('limit', itemIndex);
			const duration = context.getNodeParameter('duration', itemIndex);
			const additional = context.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
			const parsed = parseRatelimitLimitInput({
				...additional,
				namespace,
				identifier,
				limit,
				duration,
			});
			if (!parsed.ok) throw parsed.error;
			const res = await client.limitRatelimit(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					...res.value.data,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		default:
			return assertNever(operation);
	}
}

async function executeIdentitiesOperation(
	context: IExecuteFunctions,
	client: UnkeyClient,
	operation: IdentitiesOperation,
	itemIndex: number,
): Promise<IDataObject[]> {
	switch (operation) {
		case 'create': {
			const externalId = context.getNodeParameter('externalId', itemIndex);
			const additional = context.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
			const parsed = parseCreateIdentityInput({ ...additional, externalId });
			if (!parsed.ok) throw parsed.error;
			const res = await client.createIdentity(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					...res.value.data,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'get': {
			const identity = context.getNodeParameter('identity', itemIndex);
			const parsed = parseGetIdentityInput({ identity });
			if (!parsed.ok) throw parsed.error;
			const res = await client.getIdentity(parsed.value);
			if (!res.ok) throw res.error;
			return [
				toDataObject({
					...res.value.data,
					requestId: res.value.meta.requestId,
				}),
			];
		}

		case 'list': {
			const returnAll = context.getNodeParameter('returnAll', itemIndex, false) as boolean;
			const limit = returnAll
				? 100
				: (context.getNodeParameter('limit', itemIndex, 50) as number);
			const filters = context.getNodeParameter('filters', itemIndex, {}) as IDataObject;
			const parsed = parseListIdentitiesInput({ ...filters, limit });
			if (!parsed.ok) throw parsed.error;

			const res = await client.listAllIdentities(parsed.value, {
				returnAll,
				...(returnAll ? {} : { maxItems: parsed.value.limit ?? 50 }),
			});
			if (!res.ok) throw res.error;
			return res.value.items.map((item) =>
				toDataObject({
					...item,
					requestId: res.value.lastRequestId,
				}),
			);
		}

		default:
			return assertNever(operation);
	}
}

export class Unkey implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Unkey',
		name: 'unkey',
		icon: 'file:unkey.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage API keys, rate limits, and identities via Unkey API v2',
		defaults: {
			name: 'Unkey',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'unkeyApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Key',
						value: 'keys',
					},
					{
						name: 'Ratelimit',
						value: 'ratelimit',
					},
					{
						name: 'Identity',
						value: 'identities',
					},
				],
				default: 'keys',
			},
			...keysOperations,
			...keysFields,
			...ratelimitOperations,
			...ratelimitFields,
			...identitiesOperations,
			...identitiesFields,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const credentials = await this.getCredentials('unkeyApi');
		const parsedConfig = parseUnkeyConfig({
			baseUrl: credentials.baseUrl,
			rootKey: credentials.rootKey,
		});
		if (!parsedConfig.ok) {
			throw new NodeOperationError(this.getNode(), parsedConfig.error.message);
		}

		const config = parsedConfig.value;
		const client = new UnkeyClient(config, new N8nHttpTransport(this));
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			const itemSecrets: RedactableSecret[] = [config.rootKey];
			try {
				const resource = this.getNodeParameter('resource', itemIndex) as UnkeyResource;
				const operation = this.getNodeParameter('operation', itemIndex) as string;

				let results: IDataObject[];
				switch (resource) {
					case 'keys':
						results = await executeKeysOperation(
							this,
							client,
							operation as KeysOperation,
							itemIndex,
							itemSecrets,
						);
						break;
					case 'ratelimit':
						results = await executeRatelimitOperation(
							this,
							client,
							operation as RatelimitOperation,
							itemIndex,
						);
						break;
					case 'identities':
						results = await executeIdentitiesOperation(
							this,
							client,
							operation as IdentitiesOperation,
							itemIndex,
						);
						break;
					default:
						return assertNever(resource);
				}

				for (const entry of results) {
					returnData.push({
						json: entry,
						pairedItem: { item: itemIndex },
					});
				}
			} catch (error) {
				const safeError = toSafeNodeError(this, error, itemIndex, itemSecrets);
				if (this.continueOnFail()) {
					const description =
						'description' in safeError && typeof safeError.description === 'string'
							? redactText(safeError.description, itemSecrets)
							: undefined;
					returnData.push({
						json: {
							error: redactText(safeError.message, itemSecrets),
							...(description !== undefined ? { description } : {}),
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}
				throw safeError;
			}
		}

		return [returnData];
	}
}
