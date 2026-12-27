import fs from 'node:fs';
import path from 'node:path';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';

/** Serialize read-modify-write operations for one chat without blocking other chats. */
export async function withChatMutation(filePath, mutate) {
  return withFileMutation(filePath, mutate);
}

/** Bulk maintenance locks only the existing chat resources in this collection. */
export function withChatFilesMutation(directory, mutate) {
  return withFileMutation(directory, () => {
  const files = fs.existsSync(directory) ? fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl'))
    .map((entry) => path.join(directory, entry.name)) : [];
  return withFileMutations(files, mutate);
  });
}