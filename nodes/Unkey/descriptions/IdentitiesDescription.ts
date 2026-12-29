import type { INodeProperties } from 'n8n-workflow';

export const identitiesOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['identities'],
			},
		},
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Create a new identity linked to your external user or tenant ID',
				action: 'Create an identity',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Retrieve an identity by identityId or externalId',
				action: 'Get an identity',
			},
			{
				name: 'List',
				value: 'list',
				description: 'List identities in your workspace',
				action: 'List identities',
			},
		],
		default: 'get',
	},
];

export const identitiesFields: INodeProperties[] = [
	// ----------------------------------
	//         identities:create
	// ----------------------------------
	{
		displayName: 'External ID',
		name: 'externalId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'user_123',
		description: 'Unique identifier for this user, organization, or entity in your system',
		displayOptions: {
			show: {
				resource: ['identities'],
				operation: ['create'],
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
				resource: ['identities'],
				operation: ['create'],
			},
		},
		options: [
			{
				displayName: 'Metadata (JSON)',
				name: 'meta',
				type: 'json',
				default: '{}',
				description: 'Arbitrary JSON metadata object returned during key verification',
			},
			{
				displayName: 'Rate Limits (JSON)',
				name: 'ratelimits',
				type: 'json',
				default: '[]',
				description: 'JSON array of shared rate limits: [{"name": "api", "limit": 1000, "duration": 60000, "autoApply": true}]',
			},
		],
	},

	// ----------------------------------
	//         identities:get
	// ----------------------------------
	{
		displayName: 'Identity',
		name: 'identity',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'user_123 or id_1234abcd',
		description: 'The identityId or externalId of the identity to retrieve',
		displayOptions: {
			show: {
				resource: ['identities'],
				operation: ['get'],
			},
		},
	},

	// ----------------------------------
	//         identities:list
	// ----------------------------------
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to follow pagination cursors and return all identities',
		displayOptions: {
			show: {
				resource: ['identities'],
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
		description: 'Maximum number of identities to return per page (1 to 100)',
		displayOptions: {
			show: {
				resource: ['identities'],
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
				resource: ['identities'],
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
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				placeholder: 'user_123',
				description: 'Case-insensitive substring filter matching ID or externalId',
			},
		],
	},
];
