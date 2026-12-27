import fs from 'node:fs/promises';
import path from 'node:path';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { DEFAULT_COMFY_SWIPE_OPTIONS } from '../../src/core/comfyui/swipes.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';

export function createComfyStore(directory = NEXUSTAVERN_DIR) {
  const filename = path.join(directory, 'comfyui.json');
  async function read() {
    try {
      const saved = readStoredJson(filename, { ...DEFAULT_COMFY_SWIPE_OPTIONS, generationAspectRatio: 'auto', aspectRatioControl: null, version: 1, enabled: false, useFunctionTool: false, promptInstruction: '', reviewPromptBeforeGeneration: false, address: 'http://127.0.0.1:8188', imported: null });
      if (Number(saved.version) > 1) throw new StoredDataError('unsupported ComfyUI configuration version');
      delete saved.regeneratePromptOnSwipe;
      return { ...DEFAULT_COMFY_SWIPE_OPTIONS, generationAspectRatio: 'auto', aspectRatioControl: null, useFunctionTool: false, promptInstruction: '', reviewPromptBeforeGeneration: false, ...saved };
    }
    catch (error) {
      if (error.code === 'STORED_DATA_INVALID') throw error;
      if (error.code === 'ENOENT') return { ...DEFAULT_COMFY_SWIPE_OPTIONS, generationAspectRatio: 'auto', aspectRatioControl: null, version: 1, enabled: false, useFunctionTool: false, promptInstruction: '', reviewPromptBeforeGeneration: false, address: 'http://127.0.0.1:8188', imported: null };
      throw new Error('Failed to read ComfyUI configuration.', { cause: error });
    }
  }
  function update(patch, expectedImport) {
    return withFileMutation(filename, async () => {
      const current = await read();
      if (expectedImport !== undefined && current.imported?.importedAt !== expectedImport) throw new Error('The workflow changed. Reconnect before editing.');
      const next = { ...current, ...patch, version: 1 };
      delete next.regeneratePromptOnSwipe;
      await fs.mkdir(directory, { recursive: true });
      await safeWriteFileAtomic(filename, JSON.stringify(next), 'utf8');
      return next;
    });
  }
  return { read, update, updateWorkflow: (importedAt, workflowSettings, aspectRatioControl) => update({ workflowSettings,
    ...(aspectRatioControl !== undefined ? { aspectRatioControl } : {}) }, importedAt) };
}