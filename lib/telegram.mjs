/* TeleCloud — by @kizakixd (github.com/KiZakiXD · instagram @iamkizakixd · telegram @kizakixd) */
// Minimal Telegram Bot API client.
//
// Honest limits of the Bot API: uploads up to 50 MB per document,
// downloads up to 20 MB per file. TeleCloud chunks big files into
// parts under the download limit and stitches them back together
// on the way out, so the ceiling is your patience, not 20 MB.

export class TelegramDriver {
  constructor({ token, chatId, fetchImpl = fetch, apiBase = 'https://api.telegram.org' }) {
    if (!token || !chatId) throw new Error('telegram driver needs token and chatId');
    this.token = token;
    this.chatId = chatId;
    this.fetch = fetchImpl;
    this.apiBase = apiBase;
    this.kind = 'telegram';
  }

  async call(method, payload) {
    const res = await this.fetch(`${this.apiBase}/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      throw new Error(`telegram ${method} failed: ${data.description ?? res.status}`);
    }
    return data.result;
  }

  /** Upload one chunk. Returns {fileId, messageId, size}. */
  async putChunk(bytes, filename) {
    const form = new FormData();
    form.append('chat_id', String(this.chatId));
    form.append('document', new Blob([bytes]), filename);
    form.append('disable_notification', 'true');
    const res = await this.fetch(`${this.apiBase}/bot${this.token}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      throw new Error(`telegram sendDocument failed: ${data.description ?? res.status}`);
    }
    const doc = data.result.document;
    return { fileId: doc.file_id, messageId: data.result.message_id, size: doc.file_size };
  }

  /** Resolve a file_id to a downloadable URL (valid ~1 hour). */
  async fileUrl(fileId) {
    const file = await this.call('getFile', { file_id: fileId });
    return `${this.apiBase}/file/bot${this.token}/${file.file_path}`;
  }

  async getChunk(fileId) {
    const url = await this.fileUrl(fileId);
    const res = await this.fetch(url);
    if (!res.ok) throw new Error(`telegram download failed: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async removeChunk(messageId) {
    if (!messageId) return;
    await this.call('deleteMessage',
      { chat_id: this.chatId, message_id: messageId }).catch(() => {});
  }

  async me() {
    return this.call('getMe', {});
  }
}
