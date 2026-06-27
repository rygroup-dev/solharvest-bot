import fs from "node:fs";
import path from "node:path";

export class JsonStore {
  constructor(filePath) {
    this.filePath = path.resolve(process.cwd(), filePath);
    this.data = this.load();
  }

  load() {
    if (!fs.existsSync(this.filePath)) {
      return {
        auto: false,
        lastChatId: null,
        lastActionAt: {},
        lastSmartRunAt: null,
        counters: { smartRuns: 0, harvests: 0, scarecrows: 0, buys: 0, errors: 0 }
      };
    }

    try {
      return JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    } catch {
      return {
        auto: false,
        lastChatId: null,
        lastActionAt: {},
        lastSmartRunAt: null,
        counters: { smartRuns: 0, harvests: 0, scarecrows: 0, buys: 0, errors: 0 }
      };
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`);
  }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  incrementCounter(name) {
    this.data.counters ||= {};
    this.data.counters[name] = (this.data.counters[name] || 0) + 1;
    this.save();
  }
}
