import { config } from "./config.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timeoutSignal(ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}

export class SolHarvestClient {
  constructor(options = {}) {
    this.apiBase = options.apiBase || config.apiBase;
    this.origin = options.origin || config.origin;
    this.token = options.token || config.token;
    this.timeoutMs = options.timeoutMs || config.apiTimeoutMs;
    this.maxRetries = options.maxRetries ?? config.apiMaxRetries;
    this.userAgent = options.userAgent || config.userAgent;
    // Optional async hook () => Promise<token>; invoked once on a 401 to refresh auth.
    this.onUnauthorized = options.onUnauthorized || null;
  }

  setToken(token) {
    this.token = token || "";
  }

  headers(hasBody = false) {
    const headers = {
      accept: "*/*",
      "accept-language": "en-US,en;q=0.9",
      origin: this.origin,
      referer: `${this.origin}/`,
      "user-agent": this.userAgent,
      "cache-control": "no-cache"
    };
    if (hasBody) headers["content-type"] = "application/json";
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    return headers;
  }

  async request(method, path, body) {
    const url = `${this.apiBase}${path}`;
    let lastError;
    let authRetried = false;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const { signal, cancel } = timeoutSignal(this.timeoutMs);
      try {
        const response = await fetch(url, {
          method,
          headers: this.headers(body !== undefined),
          body: body === undefined ? undefined : JSON.stringify(body),
          signal
        });

        const text = await response.text();
        const data = text ? safeJson(text) : {};

        if (response.status === 429 && attempt < this.maxRetries) {
          const retryAfter = Number(response.headers.get("retry-after"));
          const waitMs = Number.isFinite(retryAfter) ? retryAfter * 1000 : 1500 * (attempt + 1);
          await sleep(waitMs);
          continue;
        }

        // Durability: token expired mid-run -> refresh once and retry without
        // consuming the retry budget. Falls through to throw if refresh fails.
        if (response.status === 401 && this.onUnauthorized && !authRetried) {
          authRetried = true;
          let refreshed = false;
          try {
            const newToken = await this.onUnauthorized();
            if (newToken) { this.setToken(newToken); refreshed = true; }
          } catch { /* refresh failed; fall through to error */ }
          if (refreshed) { attempt -= 1; continue; }
        }

        if (!response.ok) {
          const reason = data?.error || data?.message || response.statusText;
          throw new Error(`${response.status} ${reason}`);
        }

        return data;
      } catch (error) {
        lastError = error;
        if (attempt >= this.maxRetries) break;
        await sleep(800 * (attempt + 1));
      } finally {
        cancel();
      }
    }

    throw lastError;
  }

  authMe() {
    return this.request("GET", "/api/auth/me");
  }

  nonce() {
    return this.request("GET", "/api/auth/nonce");
  }

  nonceForWallet(wallet) {
    return this.request("GET", `/api/auth/nonce?wallet=${encodeURIComponent(wallet)}`);
  }

  connect(body) {
    return this.request("POST", "/api/auth/connect", body);
  }

  stats() {
    return this.request("GET", "/api/game/stats");
  }

  state() {
    return this.request("GET", "/api/game/state");
  }

  notifications() {
    return this.request("GET", "/api/game/notifications");
  }

  dashboard() {
    return this.request("GET", "/api/game/dashboard");
  }

  alerts() {
    return this.request("GET", "/api/game/alerts");
  }

  world() {
    return this.request("GET", "/api/game/world");
  }

  markNotificationsRead() {
    return this.request("POST", "/api/game/notifications/read");
  }

  announcements() {
    return this.request("GET", "/api/game/announcements");
  }

  referral() {
    return this.request("GET", "/api/game/referral");
  }

  history() {
    return this.request("GET", "/api/bank/history");
  }

  notifyDeposit(signature) {
    return this.request("POST", "/api/bank/notify-deposit", { signature });
  }

  withdraw(amount) {
    return this.request("POST", "/api/bank/withdraw", { amount });
  }

  inventory() {
    return this.request("GET", "/api/inventory");
  }

  shopItems() {
    return this.request("GET", "/api/shop/items");
  }

  harvestAll() {
    return this.request("POST", "/api/farm/harvest-all");
  }

  scarecrow() {
    return this.request("POST", "/api/farm/scarecrow");
  }

  buy(item, quantity = 1) {
    return this.request("POST", "/api/shop/buy", { item, quantity });
  }

  plant(plotIndex) {
    return this.request("POST", "/api/farm/plant", { plotIndex });
  }

  water(plotIndex) {
    return this.request("POST", "/api/farm/water", { plotIndex });
  }

  waterAll() {
    return this.request("POST", "/api/farm/water-all");
  }

  fertilize(plotIndex) {
    return this.request("POST", "/api/farm/fertilize", { plotIndex });
  }

  hatch(penIndex) {
    return this.request("POST", "/api/ranch/hatch", { penIndex });
  }

  feed(penIndex) {
    return this.request("POST", "/api/ranch/feed", { penIndex });
  }

  feedAll() {
    return this.request("POST", "/api/ranch/feed-all");
  }

  heal(penIndex) {
    return this.request("POST", "/api/ranch/heal", { penIndex });
  }

  removePlant(plotIndex) {
    return this.request("POST", "/api/farm/remove", { plotIndex });
  }

  removeAnimal(penIndex) {
    return this.request("POST", "/api/ranch/remove", { penIndex });
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}
