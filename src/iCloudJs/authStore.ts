import path from "path";
import {iCloudServiceSetupOptions} from "./index";
import {AUTH_HEADERS, DEFAULT_HEADERS} from "./consts";
import safeController from "../controllers/safeController";
import {SimpleResponse} from "./iCloudMisc";

interface SimpleCookie {
	name: string;
	value: string;
	cookieString(): string;
}

function parseCookiePair(raw: string): SimpleCookie | null {
	const pair = raw.split(";")[0]?.trim();
	if (!pair) return null;
	const eqIndex = pair.indexOf("=");
	if (eqIndex <= 0) return null;
	const name = pair.slice(0, eqIndex).trim();
	const value = pair.slice(eqIndex + 1).trim();
	return {
		name,
		value,
		cookieString: () => `${name}=${value}`,
	};
}

export class iCloudAuthenticationStore {
	options: iCloudServiceSetupOptions;
	tknFile: string;

	trustToken?: string;
	pushToken?: string;
	pushTokenTTL?: number;
	APSNClientID?: string;
	sessionId?: string;
	sessionToken?: string;
	scnt?: string;
	aasp?: string;
	icloudCookies: SimpleCookie[];

	constructor(options: iCloudServiceSetupOptions) {
		this.options = options;
		this.tknFile = path.format({dir: options.dataDirectory, base: ".trust-token"});
		this.icloudCookies = [];

		Object.defineProperty(this, "trustToken", {enumerable: false, writable: true});
		Object.defineProperty(this, "sessionId", {enumerable: false, writable: true});
		Object.defineProperty(this, "sessionToken", {enumerable: false, writable: true});
		Object.defineProperty(this, "scnt", {enumerable: false, writable: true});
		Object.defineProperty(this, "aasp", {enumerable: false, writable: true});
		Object.defineProperty(this, "icloudCookies", {enumerable: false, writable: true});
	}

	loadTrustToken(_account: string) {
		try {
			this.trustToken = safeController.getSecret("trustToken") ?? undefined;
		} catch (e) {
			console.debug("[icloud] Unable to load trust token:", String(e));
		}
	}

	writeTrustToken(_account: string) {
		try {
			if (this.trustToken) {
				safeController.setSecret("trustToken", this.trustToken);
			}
		} catch (e) {
			console.warn("[icloud] Unable to write trust token:", String(e));
		}
	}

	processAuthSecrets(authResponse: SimpleResponse) {
		try {
			this.sessionId = authResponse.headers.get("X-Apple-Session-Token") ?? undefined;
			this.sessionToken = this.sessionId;
			this.scnt = authResponse.headers.get("scnt") ?? undefined;

			const headers = Array.from(authResponse.headers.values());
			const aaspCookie = headers.find(v => v.includes("aasp="));
			this.aasp = aaspCookie?.split("aasp=")[1].split(";")[0].replace(",", "");
			return this.validateAuthSecrets();
		} catch (e) {
			console.warn("[icloud] Unable to process auth secrets:", String(e));
			return false;
		}
	}

	processCloudSetupResponse(cloudSetupResponse: SimpleResponse) {
		this.icloudCookies = Array.from(cloudSetupResponse.headers.entries())
			.filter(v => v[0].toLowerCase() == "forward-cookie")
			.map(v => v[1].split(", "))
			.reduce((a, b) => a.concat(b), [])
			.map(v => parseCookiePair(v))
			.filter((v): v is SimpleCookie => v !== null);
		return !!this.icloudCookies.length;
	}

	processAccountTokens(account: string, trustResponse: SimpleResponse) {
		this.sessionToken = trustResponse.headers.get("x-apple-session-token") ?? undefined;
		this.trustToken = trustResponse.headers.get("x-apple-twosv-trust-token") ?? undefined;
		this.writeTrustToken(account);
		return this.validateAccountTokens();
	}

	getMfaHeaders() {
		return {
			...AUTH_HEADERS,
			scnt: this.scnt ?? "",
			"X-Apple-ID-Session-Id": this.sessionId ?? "",
			Cookie: "aasp=" + (this.aasp ?? ""),
		};
	}

	getHeaders() {
		return {
			...DEFAULT_HEADERS,
			Cookie: this.icloudCookies.filter(a => a.value).map(cookie => cookie.cookieString()).join("; "),
		};
	}

	validateAccountTokens() {
		return Boolean(this.sessionToken && this.trustToken);
	}

	validateAuthSecrets() {
		return Boolean(this.aasp && this.scnt && this.sessionId);
	}
}
