import {requestUrl, RequestUrlParam} from "obsidian";

export interface SimpleResponse {
	status: number;
	statusText: string;
	url: string;
	headers: Headers;
	json(): Promise<any>;
	text(): Promise<string>;
}

export interface SimpleRequestInit {
	method?: string;
	headers?: Record<string, string>;
	body?: string;
}

class ICloudMisc {
	private _refreshCallback: (requestUrlParam: RequestUrlParam) => Promise<void>;

	injectRefreshCallback(refreshCallback: (requestUrlParam: RequestUrlParam) => Promise<void>) {
		this._refreshCallback = refreshCallback;
	}

	private stringifyDateNumber(dateNumber: number): string {
		return dateNumber.toString().length == 1 ? "0" + dateNumber.toString() : dateNumber.toString();
	}

	stringifyDateArray(dateArray: number[]) {
		return `${this.stringifyDateNumber(dateArray[1])}-${this.stringifyDateNumber(dateArray[2])}-${this.stringifyDateNumber(dateArray[3])}`;
	}

	private getDateComponents(date: Date): {[key: string]: number} {
		const year = date.getFullYear();
		const month = date.getMonth() + 1;
		const day = date.getDate();
		const hour = date.getHours();
		const minutes = date.getMinutes();
		return {year, month, day, hour, minutes};
	}

	getArrayDate(date: Date) {
		const dateComponents = this.getDateComponents(date);
		const arbitrary = 240;
		const monthString = dateComponents.month.toString().length == 1
			? "0" + dateComponents.month.toString()
			: dateComponents.month.toString();
		const completeDate = Number(`${dateComponents.year}${monthString}${dateComponents.day}`);
		return [completeDate, dateComponents.year, dateComponents.month, dateComponents.day, dateComponents.hour, dateComponents.minutes, arbitrary];
	}

	getRandomHex(max: number): string {
		return (Math.floor(Math.random() * max)).toString(16).toUpperCase();
	}

	async wrapRequest(url: string, init?: SimpleRequestInit): Promise<SimpleResponse> {
		const requestUrlParam: RequestUrlParam = {
			url: url.toString(),
			method: init?.method ?? "GET",
			headers: init?.headers,
			body: init?.body,
			throw: false,
		};

		let requestUrlResponse;
		try {
			requestUrlResponse = await requestUrl(requestUrlParam);
			const setCookieField = requestUrlResponse.headers["set-cookie"] as unknown as string[] | string | undefined;
			let setCookieString = "";

			if (Array.isArray(setCookieField)) {
				setCookieField.forEach(setCookie => {
					setCookieString += `${setCookie.split(";")[0]}, `;
				});
				requestUrlResponse.headers["forward-cookie"] = setCookieString;
			} else if (typeof setCookieField === "string") {
				requestUrlResponse.headers["forward-cookie"] = `${setCookieField.split(";")[0]}, `;
			}

			if (requestUrlResponse.status != 200) {
				console.warn(url.toString());
				console.warn("requestUrlResponse status: ", requestUrlResponse.status);
			}

			if (requestUrlResponse.status == 421) {
				await this._refreshCallback(requestUrlParam);
				requestUrlResponse = await requestUrl(requestUrlParam);
				console.warn("Refreshing token...");
			}
		} catch (e) {
			if (String(e) == "Error: net::ERR_NAME_NOT_RESOLVED") {
				console.warn("Internet connection error");
			}
			throw e;
		}

		const headers = new Headers();
		for (const [key, value] of Object.entries(requestUrlResponse.headers)) {
			if (Array.isArray(value)) {
				headers.set(key, value.join(", "));
			} else if (value !== undefined) {
				headers.set(key, String(value));
			}
		}

		const status = requestUrlResponse.status === 204 ? 200 : requestUrlResponse.status;
		return {
			status,
			statusText: String(status),
			url: url.toString(),
			headers,
			json: async () => requestUrlResponse.json,
			text: async () => requestUrlResponse.text,
		};
	}
}

const iCloudMisc = new ICloudMisc();
export default iCloudMisc;
