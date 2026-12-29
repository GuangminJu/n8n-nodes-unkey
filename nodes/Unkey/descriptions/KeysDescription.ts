import type { INodeProperties } from 'n8n-workflow';

export const keysOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['keys'],
			},
		},
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new API key in an API namespace',
				action: 'Create an API key',
			},
			{
				name: 'Verify',
				value: 'verify',
				description: 'Verify an API key and optional permissions, credits, or rate limits',
				action: 'Verify an API key',
			},
			{
				name: 'Update',
				value: 'update',
				description: 'Update an existing API key configuration',
				action: 'Update an API key',
			},
			{
				name: 'Revoke',
				value: 'revoke',
				description: 'Revoke (delete) an API key by keyId',
				action: 'Revoke an API key',
			},
			{
				name: 'List',
				value: 'list',
				description: 'List API keys belonging to an API',
				action: 'List API keys',
			},
		],
		default: 'verify',
	},
];

export const keysFields: INodeProperties[] = [
	// ----------------------------------
	//         keys:create
	// ----------------------------------
	{
		displayName: 'API ID',
		name: 'apiId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'api_1234abcd',
		description: 'The API namespace this key belongs to',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['create', 'list'],
			},
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['create'],
			},
		},
		options: [
			{
				displayName: 'Byte Length',
				name: 'byteLength',
				type: 'number',
				typeOptions: {
					minValue: 16,
					maxValue: 255,
					numberPrecision: 0,
				},
				default: 16,
				description: 'Cryptographic byte length of the generated key (16 to 255)',
			},
			{
				displayName: 'Credits (JSON)',
				name: 'credits',
				type: 'json',
				default: '{"remaining": 1000}',
				description: 'Credit configuration JSON object, e.g. {"remaining": 1000, "refill": {"interval": "monthly", "amount": 1000, "refillDay": 1}}',
			},
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description: 'Whether the key is enabled immediately upon creation',
			},
			{
				displayName: 'Expires',
				name: 'expires',
				type: 'string',
				default: '',
				placeholder: '1735689600000 or 2027-01-01T00:00:00Z',
				description: 'Expiration timestamp in Unix milliseconds or ISO-8601 date string',
			},
			{
				displayName: 'External ID',
				name: 'externalId',
				type: 'string',
				default: '',
				placeholder: 'user_1234abcd',
				description: 'Your system identifier linking this key to a user, tenant, or identity',
			},
			{
				displayName: 'Metadata (JSON)',
				name: 'meta',
				type: 'json',
				default: '{}',
				description: 'Custom JSON object metadata returned during key verification',
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				placeholder: 'Production API Key',
				description: 'Human-readable internal name for the key',
			},
			{
				displayName: 'Permissions',
				name: 'permissions',
				type: 'string',
				default: '',
				placeholder: 'documents.read, documents.write',
				description: 'Comma-separated list of permission IDs or slugs',
			},
			{
				displayName: 'Prefix',
				name: 'prefix',
				type: 'string',
				default: '',
				placeholder: 'prod',
				description: 'Visual prefix prepended to the generated key (1 to 16 alphanumeric/underscore chars)',
			},
			{
				displayName: 'Rate Limits (JSON)',
				name: 'ratelimits',
				type: 'json',
				default: '[]',
				description: 'JSON array of rate limit rules: [{"name": "requests", "limit": 100, "duration": 60000, "autoApply": true}]',
			},
			{
				displayName: 'Recoverable',
				name: 'recoverable',
				type: 'boolean',
				default: false,
				description: 'Whether the plaintext key is stored encrypted for later decryption',
			},
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				placeholder: 'api_admin, billing_reader',
				description: 'Comma-separated list of workspace role names to assign',
			},
		],
	},

	// ----------------------------------
	//         keys:verify
	// ----------------------------------
	{
		displayName: 'API Key',
		name: 'key',
		type: 'string',
		typeOptions: {
			password: true,
		},
		required: true,
		default: '',
		placeholder: 'sk_live_...',
		description: 'The API key string to verify',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['verify'],
			},
		},
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['verify'],
			},
		},
		options: [
			{
				displayName: 'Credits Cost',
				name: 'creditsCost',
				type: 'number',
				typeOptions: {
					minValue: 0,
					numberPrecision: 0,
				},
				default: 1,
				description: 'Number of credits to deduct if verification succeeds (0 for read-only check)',
			},
			{
				displayName: 'Keyspaces',
				name: 'keyspaces',
				type: 'string',
				default: '',
				placeholder: 'ks_1234abcd',
				description: 'Comma-separated list of up to 5 keyspace IDs to restrict verification to',
			},
			{
				displayName: 'Migration ID',
				name: 'migrationId',
				type: 'string',
				default: '',
				placeholder: 'm_1234abcd',
				description: 'Optional migration ID for on-demand key migration',
			},
			{
				displayName: 'Permissions Query',
				name: 'permissions',
				type: 'string',
				default: '',
				placeholder: 'documents.read AND users.view',
				description: 'Permission query expression using AND, OR, and parentheses',
			},
			{
				displayName: 'Rate Limits (JSON)',
				name: 'ratelimits',
				type: 'json',
				default: '[]',
				description: 'JSON array of rate limit checks: [{"name": "requests", "cost": 1}]',
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'string',
				default: '',
				placeholder: 'endpoint=/users, region=us-east-1',
				description: 'Comma-separated analytics tags (up to 20 tags)',
			},
		],
	},

	// ----------------------------------
	//         keys:update & keys:revoke
	// ----------------------------------
	{
		displayName: 'Key ID',
		name: 'keyId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'key_2cGKbMxRyIzhCxo1Idjz8q',
		description: 'The database keyId returned by Create Key (not the secret key string)',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['update', 'revoke'],
			},
		},
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['update'],
			},
		},
		options: [
			{
				displayName: 'Clear Credits',
				name: 'clearCredits',
				type: 'boolean',
				default: false,
				description: 'Whether to remove credit limits from the key (sends credits: null)',
			},
			{
				displayName: 'Clear Expiration',
				name: 'clearExpires',
				type: 'boolean',
				default: false,
				description: 'Whether to remove key expiration so it never expires (sends expires: null)',
			},
			{
				displayName: 'Clear External ID',
				name: 'clearExternalId',
				type: 'boolean',
				default: false,
				description: 'Whether to disconnect the key from its identity (sends externalId: null)',
			},
			{
				displayName: 'Clear Metadata',
				name: 'clearMeta',
				type: 'boolean',
				default: false,
				description: 'Whether to clear all custom metadata (sends meta: null)',
			},
			{
				displayName: 'Clear Name',
				name: 'clearName',
				type: 'boolean',
				default: false,
				description: 'Whether to clear the key name (sends name: null)',
			},
			{
				displayName: 'Clear Rate Limits',
				name: 'clearRatelimits',
				type: 'boolean',
				default: false,
				description: 'Whether to remove all key rate limits (sends ratelimits: null)',
			},
			{
				displayName: 'Credits (JSON)',
				name: 'credits',
				type: 'json',
				default: '{"remaining": 1000}',
				description: 'Updated credit configuration JSON object or null',
			},
			{
				displayName: 'Enabled',
				name: 'enabled',
				type: 'boolean',
				default: true,
				description: 'Whether the key is enabled for verification',
			},
			{
				displayName: 'Expires',
				name: 'expires',
				type: 'string',
				default: '',
				placeholder: '1735689600000 or 2027-01-01T00:00:00Z',
				description: 'Updated expiration timestamp in Unix milliseconds or ISO-8601 date string',
			},
			{
				displayName: 'External ID',
				name: 'externalId',
				type: 'string',
				default: '',
				description: 'Updated external owner/identity identifier',
			},
			{
				displayName: 'Metadata (JSON)',
				name: 'meta',
				type: 'json',
				default: '{}',
				description: 'Updated custom metadata JSON object',
			},
			{
				displayName: 'Name',
				name: 'name',
				type: 'string',
				default: '',
				description: 'Updated human-readable name',
			},
			{
				displayName: 'Permissions',
				name: 'permissions',
				type: 'string',
				default: '',
				placeholder: 'documents.read, documents.write',
				description: 'Comma-separated list of permission IDs or slugs replacing current direct permissions',
			},
			{
				displayName: 'Rate Limits (JSON)',
				name: 'ratelimits',
				type: 'json',
				default: '[]',
				description: 'JSON array of rate limit rules replacing existing limits',
			},
			{
				displayName: 'Roles',
				name: 'roles',
				type: 'string',
				default: '',
				placeholder: 'api_admin, billing_reader',
				description: 'Comma-separated list of role names replacing current roles',
			},
		],
	},
	{
		displayName: 'Permanent',
		name: 'permanent',
		type: 'boolean',
		default: false,
		description: 'Whether to permanently erase the key instead of recoverable soft-deletion',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['revoke'],
			},
		},
	},

	// ----------------------------------
	//         keys:list
	// ----------------------------------
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to follow pagination cursors and return all keys',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['list'],
			},
		},
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: {
			minValue: 1,
			maxValue: 100,
			numberPrecision: 0,
		},
		default: 50,
		description: 'Maximum number of keys to return per page (1 to 100)',
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['list'],
				returnAll: [false],
			},
		},
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: {
			show: {
				resource: ['keys'],
				operation: ['list'],
			},
		},
		options: [
			{
				displayName: 'Cursor',
				name: 'cursor',
				type: 'string',
				default: '',
				description: 'Pagination cursor from a previous list response',
			},
			{
				displayName: 'Decrypt',
				name: 'decrypt',
				type: 'boolean',
				default: false,
				description: 'Whether to include plaintext values for recoverable keys (requires decrypt_key permission)',
			},
			{
				displayName: 'External ID',
				name: 'externalId',
				type: 'string',
				default: '',
				description: 'Filter keys by exact externalId',
			},
			{
				displayName: 'Revalidate Keys Cache',
				name: 'revalidateKeysCache',
				type: 'boolean',
				default: false,
				description: 'Whether to read from the primary database to avoid replica lag',
			},
		],
	},
];
