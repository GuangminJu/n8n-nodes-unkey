import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class UnkeyApi implements ICredentialType {
	name = 'unkeyApi';

	displayName = 'Unkey API';

	documentationUrl = 'https://unkey.com/docs/api-reference';

	properties: INodeProperties[] = [
		{
			displayName: 'Root Key',
			name: 'rootKey',
			type: 'string',
			typeOptions: {
				password: true,
			},
			default: '',
			required: true,
			placeholder: 'unkey_...',
			description: 'Unkey root key with permissions required for your workflow operations',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.unkey.com',
			required: false,
			description: 'Base URL for the Unkey API (change only for self-hosted or proxy deployments)',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.rootKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl || "https://api.unkey.com"}}',
			url: '/v2/identities.listIdentities',
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Accept: 'application/json',
			},
			body: {
				limit: 1,
			},
		},
	};
}
