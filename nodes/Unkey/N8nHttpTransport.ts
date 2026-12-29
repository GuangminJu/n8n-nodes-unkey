import type { IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import {
	type HttpRequest,
	type HttpResponse,
	type HttpTransport,
	TransportError,
} from '../../src/client/HttpTransport';

interface FullHttpResponse {
	readonly statusCode?: number;
	readonly status?: number;
	readonly body?: unknown;
}

export class N8nHttpTransport implements HttpTransport {
	readonly #context: IExecuteFunctions;

	constructor(context: IExecuteFunctions) {
		this.#context = context;
	}

	async send(request: HttpRequest): Promise<HttpResponse> {
		const options: IHttpRequestOptions = {
			method: request.method,
			url: request.url,
			headers: { ...request.headers },
			body: { ...request.body },
			json: true,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		};

		let rawResponse: unknown;
		try {
			rawResponse = await this.#context.helpers.httpRequest(options);
		} catch (cause) {
			const message = cause instanceof Error ? cause.message : 'Network request failed';
			throw new TransportError(`n8n HTTP request to Unkey failed: ${message}`);
		}

		if (rawResponse !== null && typeof rawResponse === 'object') {
			const full = rawResponse as FullHttpResponse;
			const status = full.statusCode ?? full.status;
			if (typeof status === 'number') {
				let parsedBody: unknown = full.body;
				if (typeof parsedBody === 'string' && parsedBody.trim() !== '') {
					try {
						parsedBody = JSON.parse(parsedBody) as unknown;
					} catch {
						// Keep raw text for error parser redaction
					}
				}
				return { status, body: parsedBody };
			}
		}

		return { status: 200, body: rawResponse };
	}
}
