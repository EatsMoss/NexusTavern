import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFileSync } from 'node:child_process';
import { NEXUSTAVERN_BIN_DIR } from '../utils/paths.js';

const MIN_VALID_BINARY_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 90_000;

let inFlightDownloadPromise = null;

function resolveCloudflaredAssetMeta() {
  const platform = process.platform;
  const arch = process.arch;

  if (platform === 'win32') {
    const asset =
      arch === 'ia32'
        ? 'cloudflared-windows-386.exe'
        : 'cloudflared-windows-amd64.exe';
    return {
      binaryName: 'cloudflared.exe',
      downloadUrl: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
      isTarGz: false,
    };
  }

  if (platform === 'linux') {
    const asset =
      arch === 'arm64'
        ? 'cloudflared-linux-arm64'
        : arch === 'arm'
          ? 'cloudflared-linux-arm'
          : 'cloudflared-linux-amd64';
    return {
      binaryName: 'cloudflared',
      downloadUrl: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
      isTarGz: false,
    };
  }

  if (platform === 'darwin') {
    const asset =
      arch === 'arm64'
        ? 'cloudflared-darwin-arm64.tgz'
        : 'cloudflared-darwin-amd64.tgz';
    return {
      binaryName: 'cloudflared',
      downloadUrl: `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`,
      isTarGz: true,
    };
  }

  return null;
}

function isRunnableCloudflared(binPath) {
  try {
    execFileSync(binPath, ['--version'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

export function findInstalledCloudflaredPath() {
  if (isRunnableCloudflared('cloudflared')) {
    return 'cloudflared';
  }
  const meta = resolveCloudflaredAssetMeta();
  if (!meta) return null;
  const localBin = path.join(NEXUSTAVERN_BIN_DIR, meta.binaryName);
  try {
    if (
      fs.existsSync(localBin) &&
      fs.statSync(localBin).size >= MIN_VALID_BINARY_BYTES &&
      isRunnableCloudflared(localBin)
    ) {
      return localBin;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Resolves a working `cloudflared` executable path:
 * 1. Uses system `cloudflared` from PATH if present.
 * 2. Uses cached binary in `data/default-user/.nexustavern/bin/`.
 * 3. Otherwise downloads the official standalone binary once from GitHub Releases.
 */
export async function ensureCloudflaredBinary({ onProgressStatus } = {}) {
  const existing = findInstalledCloudflaredPath();
  if (existing) return existing;

  const meta = resolveCloudflaredAssetMeta();
  if (!meta) return null;

  if (inFlightDownloadPromise) {
    return inFlightDownloadPromise;
  }

  inFlightDownloadPromise = (async () => {
    const targetBin = path.join(NEXUSTAVERN_BIN_DIR, meta.binaryName);
    const tmpPath = `${targetBin}.${process.pid}.part`;

    try {
      if (!fs.existsSync(NEXUSTAVERN_BIN_DIR)) {
        fs.mkdirSync(NEXUSTAVERN_BIN_DIR, { recursive: true });
      }

      onProgressStatus?.('Downloading Cloudflare tunnel engine (one-time setup)...');

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);

      try {
        const res = await fetch(meta.downloadUrl, {
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent': 'NexusTavern-Tunnel-Helper',
          },
        });
        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status} downloading cloudflared`);
        }

        if (meta.isTarGz) {
          const tgzTmp = `${tmpPath}.tgz`;
          await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tgzTmp));
          execFileSync('tar', ['-xzf', tgzTmp, '-C', NEXUSTAVERN_BIN_DIR], {
            windowsHide: true,
            timeout: 15_000,
          });
          fs.rmSync(tgzTmp, { force: true });
        } else {
          await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmpPath));
          if (fs.existsSync(targetBin)) {
            fs.rmSync(targetBin, { force: true });
          }
          fs.renameSync(tmpPath, targetBin);
        }
      } finally {
        clearTimeout(timeoutId);
      }

      if (process.platform !== 'win32' && fs.existsSync(targetBin)) {
        fs.chmodSync(targetBin, 0o755);
      }

      if (
        fs.existsSync(targetBin) &&
        fs.statSync(targetBin).size >= MIN_VALID_BINARY_BYTES &&
        isRunnableCloudflared(targetBin)
      ) {
        return targetBin;
      }
      return null;
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
      } catch {
        // ignore cleanup errors
      }
      return null;
    } finally {
      inFlightDownloadPromise = null;
    }
  })();

  return inFlightDownloadPromise;
}
