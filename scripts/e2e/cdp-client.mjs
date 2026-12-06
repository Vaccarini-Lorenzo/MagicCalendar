export class CdpSession {
	constructor(wsUrl) {
		this.wsUrl = wsUrl;
		this.ws = null;
		this.nextId = 1;
		this.pending = new Map();
		this.consoleErrors = [];
		this.pageExceptions = [];
	}

	async connect() {
		this.ws = new WebSocket(this.wsUrl);
		await new Promise((resolve, reject) => {
			this.ws.addEventListener("open", () => resolve(), {once: true});
			this.ws.addEventListener("error", err => reject(err), {once: true});
		});

		this.ws.addEventListener("message", event => {
			const msg = JSON.parse(String(event.data));
			if (msg.id && this.pending.has(msg.id)) {
				const {resolve, reject} = this.pending.get(msg.id);
				this.pending.delete(msg.id);
				if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
				else resolve(msg.result);
				return;
			}
			if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
				const text = (msg.params.args || []).map(a => a.value ?? a.description ?? "").join(" ");
				this.consoleErrors.push(text);
			}
			if (msg.method === "Runtime.exceptionThrown") {
				const d = msg.params?.exceptionDetails;
				const text = d?.exception?.description || d?.text || "Unknown exception";
				this.pageExceptions.push(text);
			}
		});

		await this.send("Runtime.enable");
	}

	send(method, params = {}) {
		const id = this.nextId++;
		return new Promise((resolve, reject) => {
			this.pending.set(id, {resolve, reject});
			this.ws.send(JSON.stringify({id, method, params}));
		});
	}

	async eval(expression) {
		const res = await this.send("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
		});
		if (res.exceptionDetails) {
			const detail =
				res.exceptionDetails.exception?.description ||
				res.exceptionDetails.text ||
				"Evaluation exception";
			throw new Error(`CDP eval error: ${detail}`);
		}
		return res.result?.value;
	}

	close() {
		if (this.ws) {
			this.ws.close();
			this.ws = null;
		}
	}
}
