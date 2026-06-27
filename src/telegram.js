export class TelegramBot {
  constructor(token, options = {}) {
    this.token = token;
    this.api = `https://api.telegram.org/bot${token}`;
    this.offset = 0;
    this.pollIntervalMs = options.pollIntervalMs || 1200;
  }

  async call(method, body) {
    const response = await fetch(`${this.api}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });
    const data = await response.json();
    if (!data.ok) throw new Error(data.description || `Telegram ${method} failed`);
    return data.result;
  }

  sendMessage(chatId, text, extra = {}) {
    return this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...extra
    });
  }

  getMe() {
    return this.call("getMe");
  }

  deleteWebhook() {
    return this.call("deleteWebhook", { drop_pending_updates: false });
  }

  setMyCommands(commands) {
    return this.call("setMyCommands", { commands });
  }

  answerCallbackQuery(id, text) {
    return this.call("answerCallbackQuery", { callback_query_id: id, text: text || "" });
  }

  async getUpdates() {
    return this.call("getUpdates", {
      offset: this.offset,
      timeout: 25,
      allowed_updates: ["message", "callback_query"]
    });
  }

  async start(handler) {
    while (true) {
      try {
        const updates = await this.getUpdates();
        for (const update of updates) {
          this.offset = update.update_id + 1;
          await handler(update);
        }
      } catch (error) {
        console.error(`[telegram] ${error.message}`);
        await sleep(this.pollIntervalMs);
      }
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
