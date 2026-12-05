import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { IntegrationError, snowflake } from './config.js';

export class DiscordHttpError extends IntegrationError {
  constructor(status) {
    super(`Discord HTTP ${status}. Check permissions, Message Content Intent and credentials; the response body is not logged.`);
    this.status = status;
  }
}

export async function requestJson(url, options = {}, { fetchImpl = fetch, sleep = delay, attempts = 4, retryWrites = false } = {}) {
  const safeToRetry = !options.method || options.method === 'GET' || retryWrites;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30000) });
    } catch {
      if (safeToRetry && attempt + 1 < attempts) { await sleep(250 * 2 ** attempt); continue; }
      throw new IntegrationError('Discord network request failed. For an ambiguous send, inspect the channel before retrying.');
    }
    if (response.status === 429 && attempt + 1 < attempts) {
      let retryAfter;
      try { retryAfter = (await response.json()).retry_after; } catch { retryAfter = 1; }
      await sleep(Math.min(60000, Math.max(250, (Number(retryAfter) || 1) * 1000)));
      continue;
    }
    if (response.status >= 500 && safeToRetry && attempt + 1 < attempts) { await sleep(250 * 2 ** attempt); continue; }
    if (!response.ok) throw new DiscordHttpError(response.status);
    if (response.status === 204) return null;
    try { return await response.json(); } catch { throw new IntegrationError('Discord returned invalid JSON.'); }
  }
  throw new IntegrationError('Discord retry limit reached.');
}

export function splitReport(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 20000) throw new IntegrationError('Report must contain 1–20000 characters.');
  const chunks = [];
  let remaining = text;
  while (remaining.length) {
    let end = Math.min(1900, remaining.length);
    if (end < remaining.length && /[\uD800-\uDBFF]/.test(remaining[end - 1])) end--;
    chunks.push(remaining.slice(0, end));
    remaining = remaining.slice(end);
  }
  return chunks.map((chunk, index) => `${chunks.length > 1 ? `[${index + 1}/${chunks.length}]\n` : ''}${chunk}`);
}

export class DiscordClient {
  constructor(token, dependencies = {}) {
    this.token = token;
    this.dependencies = dependencies;
  }

  request(route, options = {}) {
    if (!this.token || typeof this.token !== 'string' || /\s/.test(this.token)) throw new IntegrationError('Set DISCORD_BOT_TOKEN in the local environment before accessing Discord.');
    return requestJson(`https://discord.com/api/v10${route}`, {
      ...options,
      headers: { Authorization: `Bot ${this.token}`, 'Content-Type': 'application/json', 'User-Agent': 'NexusTavernDiscordIntegration/1.0' },
    }, this.dependencies);
  }

  async verifyChannel(entry) {
    const channel = await this.request(`/channels/${snowflake(entry.channelId)}`);
    if (channel.guild_id !== entry.guildId || ![0, 5, 10, 11, 12].includes(channel.type)) throw new IntegrationError('Channel is not an allowed guild text channel or explicit thread. Forum parents and DMs are not supported.');
    return channel;
  }

  listGuildChannels(guildId) {
    return this.request(`/guilds/${snowflake(guildId)}/channels`);
  }

  createTextChannel(guildId, name) {
    return this.request(`/guilds/${snowflake(guildId)}/channels`, {
      method: 'POST', body: JSON.stringify({ name, type: 0 }),
    });
  }

  deleteChannel(channelId) {
    return this.request(`/channels/${snowflake(channelId)}`, { method: 'DELETE' });
  }

  getCurrentUser() {
    return this.request('/users/@me');
  }

  getChannel(channelId) {
    return this.request(`/channels/${snowflake(channelId)}`);
  }

  modifyChannel(channelId, changes) {
    return this.request(`/channels/${snowflake(channelId)}`, { method: 'PATCH', body: JSON.stringify(changes) });
  }

  setChannelPermission(channelId, targetId, overwrite) {
    return this.request(`/channels/${snowflake(channelId)}/permissions/${snowflake(targetId)}`, {
      method: 'PUT', body: JSON.stringify(overwrite),
    });
  }

  listChannelWebhooks(channelId) {
    return this.request(`/channels/${snowflake(channelId)}/webhooks`);
  }

  createWebhook(channelId, name) {
    return this.request(`/channels/${snowflake(channelId)}/webhooks`, { method: 'POST', body: JSON.stringify({ name }) });
  }

  listMessages(channelId, { before, limit = 100 } = {}) {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set('before', snowflake(before));
    return this.request(`/channels/${snowflake(channelId)}/messages?${params}`);
  }

  getMessage(channelId, messageId) {
    return this.request(`/channels/${snowflake(channelId)}/messages/${snowflake(messageId)}`);
  }

  sendMessage(channelId, content, key) {
    const nonce = createHash('sha256').update(key).digest('hex').slice(0, 24);
    return this.request(`/channels/${snowflake(channelId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content, allowed_mentions: { parse: [] }, nonce, enforce_nonce: true }),
    });
  }
}