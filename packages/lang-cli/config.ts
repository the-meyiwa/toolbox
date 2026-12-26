/**
 * User-level Loom Registry Configuration, Credential Storage, and Local Ed25519 Key Storage.
 *
 * Security Invariants:
 * - Auth tokens and Ed25519 private keys are stored ONLY under `<loomHome>` (`~/.loom` by default,
 *   overridable via `LOOM_HOME` for isolated CI/tests) with `0o600` file permissions.
 * - NEVER writes secrets into project directories, `project.loom`, or `project.lock`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PublisherKeyPair } from '../lang-registry/crypto';

export const DEFAULT_OFFICIAL_REGISTRY_URL = 'https://registry.loom.toolbox.dev';

export interface RegistryEndpointConfig {
  name: string;
  url: string;
  priority?: number;
}

export interface LoomUserConfig {
  defaultRegistry: string;
  registries: Record<string, RegistryEndpointConfig>;
  trustPolicy: 'strict' | 'warn-unsigned';
}

export interface StoredCredential {
  registryUrl: string;
  publisher: string;
  token: string;
  expiresAt: string;
}

export interface StoredCredentialsFile {
  credentials: Record<string, StoredCredential>; // keyed by normalized registryUrl
}

export function getLoomHomeDir(override?: string): string {
  return path.resolve(override || process.env.LOOM_HOME || path.join(os.homedir(), '.loom'));
}

function ensurePrivateDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
}

function writePrivateFile(filePath: string, content: string): void {
  ensurePrivateDir(path.dirname(filePath));
  fs.writeFileSync(filePath, content, { encoding: 'utf-8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows filesystems may ignore POSIX chmod
  }
}

export function loadUserConfig(loomHome?: string): LoomUserConfig {
  const home = getLoomHomeDir(loomHome);
  const cfgPath = path.join(home, 'config.json');
  const defaults: LoomUserConfig = {
    defaultRegistry: DEFAULT_OFFICIAL_REGISTRY_URL,
    registries: {
      official: {
        name: 'official',
        url: DEFAULT_OFFICIAL_REGISTRY_URL,
        priority: 100,
      },
    },
    trustPolicy: 'strict',
  };
  if (!fs.existsSync(cfgPath)) return defaults;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<LoomUserConfig>;
    return {
      defaultRegistry: parsed.defaultRegistry || defaults.defaultRegistry,
      registries: { ...defaults.registries, ...(parsed.registries ?? {}) },
      trustPolicy: parsed.trustPolicy === 'warn-unsigned' ? 'warn-unsigned' : 'strict',
    };
  } catch {
    return defaults;
  }
}

export function saveUserConfig(config: LoomUserConfig, loomHome?: string): void {
  const home = getLoomHomeDir(loomHome);
  ensurePrivateDir(home);
  fs.writeFileSync(path.join(home, 'config.json'), `${JSON.stringify(config, null, 2)}\n`, 'utf-8');
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function loadCredentials(loomHome?: string): StoredCredentialsFile {
  const credPath = path.join(getLoomHomeDir(loomHome), 'credentials.json');
  if (!fs.existsSync(credPath)) return { credentials: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(credPath, 'utf-8')) as StoredCredentialsFile;
    return parsed && typeof parsed.credentials === 'object' ? parsed : { credentials: {} };
  } catch {
    return { credentials: {} };
  }
}

export function saveCredential(cred: StoredCredential, loomHome?: string): void {
  const store = loadCredentials(loomHome);
  const key = normalizeUrl(cred.registryUrl);
  store.credentials[key] = { ...cred, registryUrl: key };
  writePrivateFile(
    path.join(getLoomHomeDir(loomHome), 'credentials.json'),
    `${JSON.stringify(store, null, 2)}\n`,
  );
}

export function getCredential(registryUrl: string, loomHome?: string): StoredCredential | null {
  const store = loadCredentials(loomHome);
  const found = store.credentials[normalizeUrl(registryUrl)];
  if (!found) return null;
  if (found.expiresAt && Date.parse(found.expiresAt) <= Date.now()) {
    return null;
  }
  return found;
}

export function removeCredential(registryUrl: string, loomHome?: string): boolean {
  const store = loadCredentials(loomHome);
  const key = normalizeUrl(registryUrl);
  if (!(key in store.credentials)) return false;
  delete store.credentials[key];
  writePrivateFile(
    path.join(getLoomHomeDir(loomHome), 'credentials.json'),
    `${JSON.stringify(store, null, 2)}\n`,
  );
  return true;
}

function safeKeyFilename(fingerprint: string): string {
  return `${fingerprint.replace(/[^a-zA-Z0-9_-]/g, '_')}.key.json`;
}

export function saveLocalSigningKey(publisher: string, keyPair: PublisherKeyPair, loomHome?: string): string {
  const keysDir = path.join(getLoomHomeDir(loomHome), 'keys', publisher);
  ensurePrivateDir(keysDir);
  const filePath = path.join(keysDir, safeKeyFilename(keyPair.fingerprint));
  writePrivateFile(filePath, `${JSON.stringify({ publisher, ...keyPair }, null, 2)}\n`);
  return filePath;
}

export function listLocalSigningKeys(publisher: string, loomHome?: string): PublisherKeyPair[] {
  const keysDir = path.join(getLoomHomeDir(loomHome), 'keys', publisher);
  if (!fs.existsSync(keysDir)) return [];
  const results: PublisherKeyPair[] = [];
  for (const name of fs.readdirSync(keysDir).sort()) {
    if (!name.endsWith('.key.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(keysDir, name), 'utf-8')) as PublisherKeyPair;
      if (parsed.fingerprint && parsed.publicKeySpkiBase64 && parsed.privateKeyPkcs8Base64) {
        results.push(parsed);
      }
    } catch {
      // skip corrupted key file
    }
  }
  return results;
}

export function loadActiveSigningKey(
  publisher: string,
  fingerprint?: string,
  loomHome?: string,
): PublisherKeyPair | null {
  const keys = listLocalSigningKeys(publisher, loomHome);
  if (keys.length === 0) return null;
  if (fingerprint) {
    return keys.find((k) => k.fingerprint === fingerprint) ?? null;
  }
  // Return most recently created key by default
  return [...keys].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}
