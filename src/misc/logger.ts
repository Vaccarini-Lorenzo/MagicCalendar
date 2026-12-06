const LOG_PREFIX = "[MagicCalendar]";

class Logger {
	private enabled = false;

	setDebugMode(enabled: boolean): void {
		this.enabled = enabled;
	}

	isDebugEnabled(): boolean {
		return this.enabled;
	}

	debug(message: string, ...args: unknown[]): void {
		if (!this.enabled) return;
		console.debug(LOG_PREFIX, message, ...args);
	}

	warn(message: string, ...args: unknown[]): void {
		console.warn(LOG_PREFIX, message, ...args);
	}

	error(message: string, ...args: unknown[]): void {
		console.error(LOG_PREFIX, message, ...args);
	}
}

export const logger = new Logger();
