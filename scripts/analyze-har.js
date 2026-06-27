import fs from "node:fs";

const harPath = process.argv[2] || "/root/.openclaw/media/inbound/www.solharvest.xyz---0d41be4d-6f99-4db6-b6ae-79378172d0f7.har";
const har = JSON.parse(fs.readFileSync(harPath, "utf8"));
const entries = har.log?.entries || [];
const grouped = new Map();

for (const entry of entries) {
  const url = new URL(entry.request.url);
  const key = `${entry.request.method} ${url.origin}${url.pathname}`;
  const current = grouped.get(key) || {
    method: entry.request.method,
    url: `${url.origin}${url.pathname}`,
    statuses: new Set(),
    count: 0,
    hasAuthorization: false,
    hasCookie: false
  };

  current.count += 1;
  current.statuses.add(entry.response.status);
  current.hasAuthorization ||= hasHeader(entry.request.headers, "authorization");
  current.hasCookie ||= hasHeader(entry.request.headers, "cookie");
  grouped.set(key, current);
}

const result = [...grouped.values()].map((item) => ({
  ...item,
  statuses: [...item.statuses].sort((a, b) => a - b)
}));

console.log(JSON.stringify(result, null, 2));

function hasHeader(headers, name) {
  return headers.some((header) => header.name.toLowerCase() === name && header.value);
}
