import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { CAMPAIGN_REGISTRY_HASH } from '../shared/campaign/constants.ts';
import { buildRagnarokBundleProfile, resolveRagnarokRuntimeConfig } from '../shared/runtimeConfig.ts';

const SENSITIVE_PUBLIC_ENV_RE = /^VITE_.*(?:KEY|SECRET|TOKEN|PASSWORD|PRIVATE|WIF)/i;
const HIVE_PRIVATE_KEY_VALUE_RE = /^(?:PVT_[A-Z0-9]+_[1-9A-HJ-NP-Za-km-z]+|[5KL][1-9A-HJ-NP-Za-km-z]{50,51})$/;
const URL_CREDENTIALS_RE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s:@]+:[^/?#\s@]+@/i;
const URL_SECRET_QUERY_RE = /[?&](?:api_?key|key|secret|token|password|private)=/i;

function normalizeShaToShort(value: string): string {
  const trimmed = value.trim();
  if (/^[0-9a-f]{40}$/i.test(trimmed)) return trimmed.slice(0, 8);
  return trimmed;
}

function resolveBuildHash(projectRoot: string): string {
  const envCandidates = [
    process.env.VITE_BUILD_HASH,
    process.env.SOURCE_COMMIT,
    process.env.GIT_SHA,
  ];
  for (const raw of envCandidates) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const normalized = normalizeShaToShort(raw);
    if (normalized) return normalized;
  }
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return Date.now().toString(36);
  }
}

function computeWasmHash(projectRoot: string): string {
  const wasmPath = path.resolve(projectRoot, "client/public/engine.wasm");
  try {
    return crypto.createHash("sha256").update(fs.readFileSync(wasmPath)).digest("hex");
  } catch {
    return "";
  }
}

export function readViteBuildMetadata(projectRoot: string) {
  const pkg: unknown = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  const version = pkg && typeof pkg === 'object' && 'version' in pkg ? pkg.version : undefined;
  return {
    appVersion: typeof version === 'string' && version.trim() ? version.trim() : '0.0.0',
    buildHash: resolveBuildHash(projectRoot),
    wasmHash: computeWasmHash(projectRoot),
  };
}

export function assertNoSensitivePublicEnv(env: Record<string, string | undefined>): void {
  const blockedNames: string[] = [];

  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('VITE_')) continue;
    if (SENSITIVE_PUBLIC_ENV_RE.test(name)) {
      blockedNames.push(name);
      continue;
    }
    if (!value) continue;
    if (
      HIVE_PRIVATE_KEY_VALUE_RE.test(value)
      || URL_CREDENTIALS_RE.test(value)
      || URL_SECRET_QUERY_RE.test(value)
    ) {
      blockedNames.push(name);
    }
  }

  const uniqueBlockedNames = [...new Set(blockedNames)].sort();
  if (uniqueBlockedNames.length === 0) return;

  throw new Error(
    `Sensitive Vite env var(s) are not allowed in the client bundle: ${uniqueBlockedNames.join(', ')}. ` +
    'Use a server/operator-only env var without the VITE_ prefix.',
  );
}

export function emitVersionManifest(
  metadata: ReturnType<typeof readViteBuildMetadata>,
  publicEnv: Record<string, string | undefined>,
  mode: string,
): Plugin {
  const runtimeProfile = buildRagnarokBundleProfile(resolveRagnarokRuntimeConfig(publicEnv), mode);
  const resetEpoch = publicEnv.VITE_RAGNAROK_RESET_EPOCH?.trim();
  return {
    name: 'ragnarok-version-manifest',
    apply: 'build',
    generateBundle() {
      const payload = {
        buildHash: metadata.buildHash,
        appVersion: metadata.appVersion,
        builtAt: new Date().toISOString(),
        runtimeProfile,
        ...(metadata.wasmHash ? { wasmHash: metadata.wasmHash } : {}),
        campaignRegistryHash: CAMPAIGN_REGISTRY_HASH,
        ...(resetEpoch ? { resetEpoch } : {}),
      };
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(payload, null, 2),
      });
    },
  };
}
