import http from "http";
import {URL} from "url";

export async function startMockCalDavServer(
	username = "testuser",
	password = "test-app-password"
) {
	const expectedAuth = `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
	const events = new Map();
	const requests = [];

	const seedHref = `/calendars/${username}/personal/seed-1.ics`;
	events.set(seedHref, {
		href: seedHref,
		etag: "etag-seed-1",
		ics: [
			"BEGIN:VCALENDAR",
			"VERSION:2.0",
			"PRODID:-//MockCalDAV//EN",
			"BEGIN:VEVENT",
			"UID:seed-1",
			"DTSTAMP:20260501T000000Z",
			"DTSTART:20260512T090000Z",
			"DTEND:20260512T103000Z",
			"SUMMARY:Morning Standup",
			"END:VEVENT",
			"END:VCALENDAR",
			"",
		].join("\r\n"),
	});

	let etagCounter = 2;

	const server = http.createServer((req, res) => {
		const url = new URL(req.url ?? "/", "http://127.0.0.1");
		const method = req.method ?? "GET";
		requests.push({method, path: url.pathname});

		if (req.headers.authorization !== expectedAuth) {
			res.writeHead(401, {"WWW-Authenticate": 'Basic realm="MockCalDAV"'});
			res.end("Unauthorized");
			return;
		}

		let body = "";
		req.on("data", chunk => {
			body += chunk.toString();
		});

		req.on("end", () => {
			if (method === "PROPFIND" && (url.pathname === "/" || url.pathname === "/.well-known/caldav")) {
				res.writeHead(207, {"Content-Type": "application/xml; charset=utf-8"});
				res.end(`<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:">
  <d:response>
    <d:href>/</d:href>
    <d:propstat>
      <d:prop>
        <d:current-user-principal><d:href>/principals/${username}/</d:href></d:current-user-principal>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`);
				return;
			}

			if (method === "PROPFIND" && url.pathname === `/principals/${username}/`) {
				res.writeHead(207, {"Content-Type": "application/xml; charset=utf-8"});
				res.end(`<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:response>
    <d:href>/principals/${username}/</d:href>
    <d:propstat>
      <d:prop>
        <c:calendar-home-set><d:href>/calendars/${username}/</d:href></c:calendar-home-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`);
				return;
			}

			if (method === "PROPFIND" && url.pathname === `/calendars/${username}/`) {
				res.writeHead(207, {"Content-Type": "application/xml; charset=utf-8"});
				res.end(`<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:response>
    <d:href>/calendars/${username}/personal/</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
        <d:displayname>Personal</d:displayname>
        <c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
  <d:response>
    <d:href>/calendars/${username}/work/</d:href>
    <d:propstat>
      <d:prop>
        <d:resourcetype><d:collection/><c:calendar/></d:resourcetype>
        <d:displayname>Work</d:displayname>
        <c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>
</d:multistatus>`);
				return;
			}

			if (method === "REPORT" && url.pathname.startsWith(`/calendars/${username}/`)) {
				const responses = Array.from(events.values())
					.filter(ev => ev.href.startsWith(url.pathname))
					.map(
						ev => `  <d:response>
    <d:href>${ev.href}</d:href>
    <d:propstat>
      <d:prop>
        <d:getetag>"${ev.etag}"</d:getetag>
        <c:calendar-data><![CDATA[${ev.ics}]]></c:calendar-data>
      </d:prop>
      <d:status>HTTP/1.1 200 OK</d:status>
    </d:propstat>
  </d:response>`
					)
					.join("\n");

				res.writeHead(207, {"Content-Type": "application/xml; charset=utf-8"});
				res.end(`<?xml version="1.0" encoding="utf-8"?>
<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
${responses}
</d:multistatus>`);
				return;
			}

			if (method === "PUT" && url.pathname.endsWith(".ics")) {
				const existed = events.has(url.pathname);
				const newEtag = `etag-${etagCounter++}`;
				events.set(url.pathname, {href: url.pathname, etag: newEtag, ics: body});
				res.writeHead(existed ? 204 : 201, {ETag: `"${newEtag}"`});
				res.end();
				return;
			}

			if (method === "DELETE" && url.pathname.endsWith(".ics")) {
				events.delete(url.pathname);
				res.writeHead(204);
				res.end();
				return;
			}

			res.writeHead(404);
			res.end("Not Found");
		});
	});

	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
	const addr = server.address();
	const port = typeof addr === "object" && addr ? addr.port : 0;

	return {
		port,
		url: `http://127.0.0.1:${port}`,
		username,
		password,
		events,
		requests,
		close: () => new Promise(resolve => server.close(() => resolve())),
	};
}
