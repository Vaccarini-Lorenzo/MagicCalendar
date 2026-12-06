import {requestUrl} from "obsidian";
import * as crypto from "crypto";
import * as http from "http";
import {Misc} from "../misc/misc";
import {logger} from "../misc/logger";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const OAUTH_TIMEOUT_MS = 120_000;

export interface GoogleOAuthTokens {
	access_token: string;
	refresh_token?: string;
	expires_in?: number;
	token_type?: string;
	scope?: string;
}

export interface GoogleOAuthResult {
	clientId: string;
	clientSecret: string;
	tokens: GoogleOAuthTokens;
	expiresAt: number;
}

export interface GoogleOAuthConfig {
	clientId: string;
	clientSecret: string;
}

export function createPkcePair(): {verifier: string; challenge: string} {
	const verifier = crypto.randomBytes(32).toString("base64url");
	const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
	return {verifier, challenge};
}

export function buildGoogleAuthUrl(params: {
	clientId: string;
	redirectUri: string;
	scopes: string[];
	state: string;
	codeChallenge: string;
}): string {
	const search = new URLSearchParams({
		client_id: params.clientId,
		redirect_uri: params.redirectUri,
		response_type: "code",
		access_type: "offline",
		prompt: "consent",
		scope: params.scopes.join(" "),
		state: params.state,
		code_challenge: params.codeChallenge,
		code_challenge_method: "S256",
	});
	return `${GOOGLE_AUTH_URL}?${search.toString()}`;
}

export async function refreshGoogleAccessToken(
	clientId: string,
	clientSecret: string,
	refreshToken: string
): Promise<{tokens: GoogleOAuthTokens; expiresAt: number}> {
	const body = new URLSearchParams({
		client_id: clientId,
		client_secret: clientSecret,
		refresh_token: refreshToken,
		grant_type: "refresh_token",
	});

	const response = await requestUrl({
		url: GOOGLE_TOKEN_URL,
		method: "POST",
		contentType: "application/x-www-form-urlencoded",
		body: body.toString(),
		throw: false,
	});

	if (response.status < 200 || response.status >= 300) {
		throw new Error(`Google token refresh failed (${response.status}): ${response.text}`);
	}

	const tokens = response.json as GoogleOAuthTokens;
	if (!tokens.access_token) {
		throw new Error("Google token refresh did not return an access_token.");
	}
	const expiresInSec = tokens.expires_in ?? 3600;
	const expiresAt = Date.now() + expiresInSec * 1000;
	return {tokens, expiresAt};
}

export class GoogleAuthenticator {
	private readonly scopes: string[];
	private readonly config: GoogleOAuthConfig;

	constructor(scopes: string[], config: GoogleOAuthConfig) {
		this.scopes = scopes;
		this.config = config;
	}

	async authenticate(): Promise<GoogleOAuthResult> {
		const clientId = this.config.clientId.trim();
		const clientSecret = this.config.clientSecret.trim();
		if (!clientId || !clientSecret) {
			throw new Error("Google OAuth Client ID and Client Secret are required.");
		}

		const freePort = await Misc.getPortFree();
		const redirectUri = `http://127.0.0.1:${freePort}`;
		const state = crypto.randomBytes(16).toString("hex");
		const {verifier, challenge} = createPkcePair();

		return new Promise((resolve, reject) => {
			let settled = false;
			const finish = (err?: Error, result?: GoogleOAuthResult) => {
				if (settled) return;
				settled = true;
				clearTimeout(timeout);
				server.close();
				if (err) reject(err);
				else if (result) resolve(result);
			};

			const server = http.createServer(async (req, res) => {
				try {
					const url = new URL(req.url ?? "/", redirectUri);
					if (url.pathname === "/favicon.ico") {
						res.statusCode = 404;
						res.end();
						return;
					}

					const searchParams = url.searchParams;
					if (searchParams.has("error")) {
						const errCode = searchParams.get("error") ?? "access_denied";
						res.setHeader("Content-Type", "text/html; charset=utf-8");
						res.end("<h2>Authorization rejected</h2><p>You can close this window and return to Obsidian.</p>");
						finish(new Error(`Google authorization rejected: ${errCode}`));
						return;
					}

					const returnedState = searchParams.get("state");
					if (returnedState !== state) {
						res.statusCode = 400;
						res.setHeader("Content-Type", "text/html; charset=utf-8");
						res.end("<h2>Invalid OAuth state</h2><p>Please retry login from Obsidian.</p>");
						finish(new Error("OAuth state mismatch."));
						return;
					}

					const code = searchParams.get("code");
					if (!code) {
						res.statusCode = 400;
						res.end("No authentication code provided.");
						finish(new Error("Missing OAuth authorization code."));
						return;
					}

					const tokenBody = new URLSearchParams({
						code,
						client_id: clientId,
						client_secret: clientSecret,
						redirect_uri: redirectUri,
						grant_type: "authorization_code",
						code_verifier: verifier,
					});

					const tokenResponse = await requestUrl({
						url: GOOGLE_TOKEN_URL,
						method: "POST",
						contentType: "application/x-www-form-urlencoded",
						body: tokenBody.toString(),
						throw: false,
					});

					if (tokenResponse.status < 200 || tokenResponse.status >= 300) {
						res.statusCode = 500;
						res.setHeader("Content-Type", "text/html; charset=utf-8");
						res.end("<h2>Token exchange failed</h2><p>Check your Client ID and Client Secret in Obsidian.</p>");
						finish(new Error(`Google token exchange failed (${tokenResponse.status}): ${tokenResponse.text}`));
						return;
					}

					const tokens = tokenResponse.json as GoogleOAuthTokens;
					if (!tokens.access_token) {
						finish(new Error("Google OAuth response did not include an access_token."));
						return;
					}

					const expiresAt = Date.now() + (tokens.expires_in ?? 3600) * 1000;
					res.setHeader("Content-Type", "text/html; charset=utf-8");
					res.end("<h2>MagicCalendar connected!</h2><p>Authentication successful. You can close this window and return to Obsidian.</p>");
					finish(undefined, {clientId, clientSecret, tokens, expiresAt});
				} catch (e) {
					finish(e instanceof Error ? e : new Error(String(e)));
				}
			});

			const timeout = setTimeout(() => {
				logger.warn("Google OAuth login timed out after 120s");
				finish(new Error("Google OAuth login timed out. Please try again."));
			}, OAUTH_TIMEOUT_MS);

			server.on("error", (err: NodeJS.ErrnoException) => {
				logger.error("OAuth loopback server error", err);
				finish(err);
			});

			server.listen(freePort, "127.0.0.1", () => {
				const authorizeUrl = buildGoogleAuthUrl({
					clientId,
					redirectUri,
					scopes: this.scopes,
					state,
					codeChallenge: challenge,
				});
				logger.debug("Opening Google OAuth consent screen", {redirectUri});
				window.open(authorizeUrl);
			});
		});
	}
}
