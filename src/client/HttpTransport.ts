import { type RedactableSecret, redactText } from '../domain/Secrets';

export interface HttpRequest {
	readonly method: 'POST';
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Readonly<Record<string, unknown>>;
}

export interface HttpResponse {
	readonly status: number;
	readonly body: unknown;
}

export interface HttpTransport {
	send(request: HttpRequest): Promise<HttpResponse>;
}

export class TransportError extends Error {
	constructor(message: string, secrets: readonly RedactableSecret[] = []) {
		super(redactText(message, secrets));
		this.name = 'TransportError';
		Object.setPrototypeOf(this, new.target.prototype);
	}
}

export class FetchHttpTransport implements HttpTransport {
	async send(request: HttpRequest): Promise<HttpResponse> {
		let response: Response;
		try {
			response = await fetch(request.url, {
				method: request.method,
				headers: { ...request.headers },
				body: JSON.stringify(request.body),
			});
		} catch (cause) {
			const message = cause instanceof Error ? cause.message : 'Network request failed';
			throw new TransportError(`Network failure calling Unkey API: ${message}`);
		}

		const rawText = await response.text();
		if (rawText.trim() === '') {
			return { status: response.status, body: {} };
		}
		try {
			return { status: response.status, body: JSON.parse(rawText) as unknown };
		} catch {
			return { status: response.status, body: rawText };
		}
	}
}
