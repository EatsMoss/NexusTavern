import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const DEFAULT_DIRECTORY = path.join(ROOT, 'data/default-user/.nexustavern/discord-integration');
export const DEFAULT_CONFIG = {
  channels: [],
  reportChannels: [],
  adminGuilds: [],
  startAt: null,
  maxPages: 100,
  stateDirectory: DEFAULT_DIRECTORY,
};

export class IntegrationError extends Error {}

export function snowflake(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) > (1n << 64n) - 1n) {
    throw new IntegrationError('Expected a Discord snowflake ID encoded as a string.');
  }
  return value;
}

export function isoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new IntegrationError('Expected an ISO 8601 date with timezone.');
  }
  return new Date(value).toISOString();
}

export function dateBoundary(value) {
  const milliseconds = BigInt(Date.parse(isoDate(value))) - 1420070400000n;
  if (milliseconds < 0n || milliseconds >= (1n << 42n)) throw new IntegrationError('Date is outside the Discord snowflake range.');
  // Subtract one to include every message created at the selected millisecond.
  return ((milliseconds << 22n) - 1n).toString();
}

export function validateConfig(input, baseDirectory = ROOT) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new IntegrationError('Configuration must be an object.');
  const allowed = Object.keys(DEFAULT_CONFIG);
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new IntegrationError('Unknown configuration key; keep secrets in environment variables.');
  const config = { ...DEFAULT_CONFIG, ...input };
  if (!Array.isArray(config.adminGuilds) || config.adminGuilds.length > 10) throw new IntegrationError('adminGuilds must be an array of at most 10 guild IDs.');
  config.adminGuilds.forEach(snowflake);
  for (const key of ['channels', 'reportChannels']) {
    if (!Array.isArray(config[key]) || config[key].length > 100) throw new IntegrationError(`${key} must contain at most 100 channel entries.`);
    const seen = new Set();
    config[key] = config[key].map((entry) => {
      if (!entry || Object.keys(entry).some((name) => !['guildId', 'channelId', 'label'].includes(name))) throw new IntegrationError('Invalid channel entry.');
      snowflake(entry.guildId);
      snowflake(entry.channelId);
      if (seen.has(entry.channelId)) throw new IntegrationError('Duplicate channel ID.');
      seen.add(entry.channelId);
      if (entry.label !== undefined && (typeof entry.label !== 'string' || entry.label.length > 100)) throw new IntegrationError('Channel label must be at most 100 characters.');
      return { ...entry };
    });
  }
  if (config.startAt !== null && config.startAt !== 'now') config.startAt = isoDate(config.startAt);
  if (!Number.isInteger(config.maxPages) || config.maxPages < 1 || config.maxPages > 1000) throw new IntegrationError('maxPages must be between 1 and 1000.');
  if (typeof config.stateDirectory !== 'string' || !config.stateDirectory.trim()) throw new IntegrationError('stateDirectory must be a non-empty path.');
  config.stateDirectory = path.resolve(baseDirectory, config.stateDirectory);
  return config;
}

export async function loadConfig(environment = process.env) {
  const filename = path.resolve(environment.DISCORD_CONFIG_PATH || path.join(DEFAULT_DIRECTORY, 'config.json'));
  try {
    return validateConfig(JSON.parse(await readFile(filename, 'utf8')), path.dirname(filename));
  } catch (error) {
    if (error.code === 'ENOENT' && !environment.DISCORD_CONFIG_PATH) return validateConfig({});
    if (error instanceof IntegrationError) throw error;
    throw new IntegrationError('Cannot load Discord configuration. Check the path and JSON syntax.');
  }
}