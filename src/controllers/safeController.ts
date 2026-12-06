import {CalendarProvider} from "../model/cloudCalendar/calendarProvider";
import {logger} from "../misc/logger";

export interface SecretStoreBackend {
	getSecret(id: string): string | null;
	setSecret(id: string, secret: string): void;
}

const SECRET_KEY_TO_ID: Record<string, string> = {
	caldavServerUrl: "magic-calendar-caldav-server-url",
	caldavUsername: "magic-calendar-caldav-username",
	caldavPassword: "magic-calendar-caldav-password",
	accessToken: "magic-calendar-google-access-token",
	refreshToken: "magic-calendar-google-refresh-token",
	expiresAt: "magic-calendar-google-expires-at",
	clientId: "magic-calendar-google-client-id",
	clientSecret: "magic-calendar-google-client-secret",
	tokenType: "magic-calendar-google-token-type",
	// Legacy keys kept so clearAllCredentials scrubs any old entries
	magicCalendarSyncUsername: "magic-calendar-icloud-username",
	magicCalendarSyncPassword: "magic-calendar-icloud-password",
	trustToken: "magic-calendar-icloud-trust-token",
};

const CALDAV_KEYS = ["caldavServerUrl", "caldavUsername", "caldavPassword"] as const;
const GOOGLE_REQUIRED_KEYS = ["refreshToken", "clientId", "clientSecret", "tokenType"] as const;
const GOOGLE_OPTIONAL_KEYS = ["accessToken", "expiresAt"] as const;

export const LEGACY_LOCAL_STORAGE_KEYS = [
	"magicCalendarSyncUsername",
	"magicCalendarSyncPassword",
	"trustToken",
	"clientId",
	"clientSecret",
	"refreshToken",
	"tokenType",
	"accessToken",
] as const;

export function toSecretId(key: string): string {
	const mapped = SECRET_KEY_TO_ID[key];
	if (mapped) return mapped;
	const slug = key.replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase().replace(/^-|-$/g, "");
	return `magic-calendar-${slug}`;
}

export class SafeController {
	private backend: SecretStoreBackend | null = null;
	private calendarProvider: CalendarProvider = CalendarProvider.NOT_SELECTED;
	private cachedCredentials = new Map<string, string>();

	injectSecretStorage(backend: SecretStoreBackend): void {
		this.backend = backend;
	}

	injectCalendarProvider(calendarProvider: CalendarProvider): void {
		this.calendarProvider = calendarProvider;
	}

	private requireBackend(): SecretStoreBackend {
		if (!this.backend) {
			throw new Error("SecretStorage backend has not been initialized.");
		}
		return this.backend;
	}

	getSecret(key: string): string | null {
		const value = this.requireBackend().getSecret(toSecretId(key));
		if (!value) return null;
		return value;
	}

	setSecret(key: string, value: string): void {
		this.requireBackend().setSecret(toSecretId(key), value);
	}

	deleteSecret(key: string): void {
		this.requireBackend().setSecret(toSecretId(key), "");
	}

	checkSafe(): boolean {
		this.cachedCredentials.clear();
		if (this.calendarProvider === CalendarProvider.NOT_SELECTED || !this.backend) {
			return false;
		}

		if (
			this.calendarProvider === CalendarProvider.APPLE ||
			this.calendarProvider === CalendarProvider.CALDAV
		) {
			for (const key of CALDAV_KEYS) {
				const value = this.getSecret(key);
				if (!value) {
					this.cachedCredentials.clear();
					return false;
				}
				this.cachedCredentials.set(key, value);
			}
			return true;
		}

		if (this.calendarProvider === CalendarProvider.GOOGLE) {
			for (const key of GOOGLE_REQUIRED_KEYS) {
				const value = this.getSecret(key);
				if (!value) {
					this.cachedCredentials.clear();
					return false;
				}
				this.cachedCredentials.set(key, value);
			}
			for (const key of GOOGLE_OPTIONAL_KEYS) {
				const value = this.getSecret(key);
				if (value) this.cachedCredentials.set(key, value);
			}
			return true;
		}

		return false;
	}

	getCredentials(): Map<string, string> {
		return new Map(this.cachedCredentials);
	}

	storeCredentials(credentials: Map<string, string>): void {
		for (const [key, value] of credentials.entries()) {
			this.cachedCredentials.set(key, value);
			this.setSecret(key, value);
		}
	}

	clearAllCredentials(): void {
		this.cachedCredentials.clear();
		if (this.backend) {
			for (const key of Object.keys(SECRET_KEY_TO_ID)) {
				this.deleteSecret(key);
			}
		}
		this.clearLegacyLocalStorage();
	}

	clearLegacyLocalStorage(): void {
		if (typeof localStorage === "undefined") return;
		for (const key of LEGACY_LOCAL_STORAGE_KEYS) {
			try {
				if (localStorage.getItem(key) !== null) {
					localStorage.removeItem(key);
				}
			} catch (e) {
				logger.warn(`Failed clearing legacy localStorage key '${key}'`, e);
			}
		}
	}
}

const safeController = new SafeController();
export default safeController;
