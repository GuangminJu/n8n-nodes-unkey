import type { INodeProperties } from 'n8n-workflow';

export const ratelimitOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['ratelimit'],
			},
		},
		options: [
			{
				name: 'Limit',
				value: 'limit',
				description: 'Check and enforce a rate limit for an identifier',
				action: 'Check a rate limit',
			},
		],
		default: 'limit',
	},
];

export const ratelimitFields: INodeProperties[] = [
	{
		displayName: 'Namespace',
		name: 'namespace',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'api.requests',
		description: 'The ID or name of the rate limit namespace',
		displayOptions: {
			show: {
				resource: ['ratelimit'],
				operation: ['limit'],
			},
		},
	},
	{
		displayName: 'Identifier',
		name: 'identifier',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'user_12345',
		description: 'Entity identifier being rate limited (user ID, IP address, tenant ID, etc.)',
		displayOptions: {
			show: {
				resource: ['ratelimit'],
				operation: ['limit'],
			},
		},
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: {
			minValue: 1,
			numberPrecision: 0,
		},
		required: true,
		default: 100,
		description: 'Maximum cost allowed within the duration before requests are rejected',
		displayOptions: {
			show: {
				resource: ['ratelimit'],
				operation: ['limit'],
			},
		},
	},
	{
		displayName: 'Duration (ms)',
		name: 'duration',
		type: 'number',
		typeOptions: {
			minValue: 10000,
			maxValue: 86400000,
			numberPrecision: 0,
		},
		required: true,
		default: 60000,
		description: 'Rate limit duration in milliseconds (10000 ms to 86400000 ms)',
		displayOptions: {
			show: {
				resource: ['ratelimit'],
				operation: ['limit'],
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
				resource: ['ratelimit'],
				operation: ['limit'],
			},
		},
		options: [
			{
				displayName: 'Cost',
				name: 'cost',
				type: 'number',
				typeOptions: {
					minValue: 0,
					numberPrecision: 0,
				},
				default: 1,
				description: 'Quota cost consumed by this request (0 to check without consuming)',
			},
			{
				displayName: 'Record Mode',
				name: 'record',
				type: 'options',
				options: [
					{
						name: 'If Allowed',
						value: 'IF_ALLOWED',
						description: 'Count cost only if it fits within the limit',
					},
					{
						name: 'Always',
						value: 'ALWAYS',
						description: 'Count cost even if it exceeds the limit',
					},
					{
						name: 'Never',
						value: 'NEVER',
						description: 'Dry-run check without counting cost',
					},
				],
				default: 'IF_ALLOWED',
				description: 'Controls when this check persists its cost',
			},
		],
	},
];
