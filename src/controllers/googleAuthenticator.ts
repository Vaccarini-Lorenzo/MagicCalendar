import {requestUrl} from "obsidian";
import * as http from "http";
import {Misc} from "../misc/misc";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleOAuthTokens {
	access_token: string;
	refresh_token?: string;
	expires_in?: number;
	token_type?: string;
	scope?: string;
}

export interface GoogleOAuthCredentials {
	clientId: string;
	clientSecret: string;
	tokens: GoogleOAuthTokens;
}

export async function refreshGoogleAccessToken(
	clientId: string,
	clientSecret: string,
	refreshToken: string
): Promise<GoogleOAuthTokens> {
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
	});

	return response.json as GoogleOAuthTokens;
}

export class GoogleAuthenticator {
	private scopes: string[];

	constructor(scopes: string[]) {
		this.scopes = scopes;
	}

	async authenticate(): Promise<GoogleOAuthCredentials> {
		const credentials = Misc.credentials;
		if (!credentials) {
			throw new Error("Google OAuth credentials are not configured.");
		}

		const clientId = credentials.client_id;
		const clientSecret = credentials.client_secret;
		const freePort = await Misc.getPortFree();
		const redirectUri = `http://localhost:${freePort}`;

		return new Promise((resolve, reject) => {
			const server = http.createServer(async (req, res) => {
				try {
					const url = new URL(req.url ?? "/", redirectUri);
					const searchParams = url.searchParams;
					if (searchParams.has("error")) {
						res.end("Authorization rejected.");
						reject(new Error(searchParams.get("error") ?? "OAuth authorization rejected"));
						return;
					}
					const code = searchParams.get("code");
					if (!code) {
						res.end("No authentication code provided.");
						reject(new Error("Cannot read authentication code."));
						return;
					}

					const tokenBody = new URLSearchParams({
						code,
						client_id: clientId,
						client_secret: clientSecret,
						redirect_uri: redirectUri,
						grant_type: "authorization_code",
					});

					const tokenResponse = await requestUrl({
						url: GOOGLE_TOKEN_URL,
						method: "POST",
						contentType: "application/x-www-form-urlencoded",
						body: tokenBody.toString(),
					});

					const tokens = tokenResponse.json as GoogleOAuthTokens;
					resolve({clientId, clientSecret, tokens});
					res.end("Authentication successful! Please return to Obsidian.");
				} catch (e) {
					reject(e);
				} finally {
					server.close();
				}
			});

			const timeout = setTimeout(() => {
				server.close();
				console.warn("Timeout [30s]: closing oauth server");
			}, 30000);

			server.on("close", () => clearTimeout(timeout));

			server.on("error", (err: NodeJS.ErrnoException) => {
				if (err.code === "EADDRINUSE") {
					console.warn("Address in use, the server connection will be closed soon...");
				} else {
					console.warn("OAuth server error: ", err);
				}
				reject(err);
			});

			server.listen(freePort, () => {
				const params = new URLSearchParams({
					client_id: clientId,
					redirect_uri: redirectUri,
					response_type: "code",
					access_type: "offline",
					scope: this.scopes.join(" "),
				});
				window.open(`${GOOGLE_AUTH_URL}?${params.toString()}`);
			});
		});
	}
}
