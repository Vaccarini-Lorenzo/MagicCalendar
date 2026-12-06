import {describe, expect, it} from "vitest";
import {SafeController, SecretStoreBackend, toSecretId} from "../src/controllers/safeController";
import {CalendarProvider} from "../src/model/cloudCalendar/calendarProvider";

function createMemorySecretBackend(): SecretStoreBackend & {store: Map<string, string>} {
	const store = new Map<string, string>();
	return {
		store,
		getSecret(id: string): string | null {
			return store.get(id) ?? null;
		},
		setSecret(id: string, secret: string): void {
			if (!/^[a-z0-9-]+$/.test(id)) {
				throw new Error(`Invalid secret ID: ${id}`);
			}
			store.set(id, secret);
		},
	};
}

describe("SafeController", () => {
	it("maps keys to valid lowercase-dashed Obsidian SecretStorage IDs", () => {
		expect(toSecretId("accessToken")).toBe("magic-calendar-google-access-token");
		expect(toSecretId("caldavUsername")).toBe("magic-calendar-caldav-username");
		expect(toSecretId("Custom Key!")).toBe("magic-calendar-custom-key");
	});

	it("stores, validates, retrieves, and clears Google credentials via SecretStorage", () => {
		const backend = createMemorySecretBackend();
		const safe = new SafeController();
		safe.injectSecretStorage(backend);
		safe.injectCalendarProvider(CalendarProvider.GOOGLE);

		expect(safe.checkSafe()).toBe(false);

		const creds = new Map<string, string>([
			["accessToken", "acc-123"],
			["refreshToken", "ref-456"],
			["clientId", "cid-789"],
			["clientSecret", "csec-000"],
			["tokenType", "authorized_user"],
			["expiresAt", "1900000000000"],
		]);
		safe.storeCredentials(creds);

		expect(safe.checkSafe()).toBe(true);
		const loaded = safe.getCredentials();
		expect(loaded.get("refreshToken")).toBe("ref-456");
		expect(loaded.get("clientId")).toBe("cid-789");
		expect(loaded.get("expiresAt")).toBe("1900000000000");

		safe.clearAllCredentials();
		expect(safe.checkSafe()).toBe(false);
		expect(safe.getSecret("refreshToken")).toBeNull();
	});

	it("validates Apple iCloud and generic CalDAV credentials", () => {
		const backend = createMemorySecretBackend();
		const safe = new SafeController();
		safe.injectSecretStorage(backend);
		safe.injectCalendarProvider(CalendarProvider.APPLE);

		safe.storeCredentials(new Map([
			["caldavServerUrl", "https://caldav.icloud.com"],
			["caldavUsername", "alice@icloud.com"],
			["caldavPassword", "abcd-efgh-ijkl-mnop"],
		]));

		expect(safe.checkSafe()).toBe(true);
		expect(safe.getCredentials().get("caldavUsername")).toBe("alice@icloud.com");

		safe.injectCalendarProvider(CalendarProvider.CALDAV);
		expect(safe.checkSafe()).toBe(true);

		safe.injectCalendarProvider(CalendarProvider.NOT_SELECTED);
		expect(safe.checkSafe()).toBe(false);
	});
});
