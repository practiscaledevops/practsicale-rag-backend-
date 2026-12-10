import {criticalDatabaseCall} from '@/lib/critical-database';
import {configurationRead,ConfigurationUnavailableError} from '@/lib/configuration-read';
import {inFlightRead} from '@/lib/connectors/inflight-read';
// Provider API-key store — lets a super-admin set/rotate OpenAI, Anthropic,
// Cohere and Exa (link capture, see ingest-adapters/exa.ts) keys from the
// dashboard instead of via env + redeploy.
//
// - Keys are stored ENCRYPTED (AES-256-GCM, key derived from APP_SECRET) in the
//   global `provider_secrets` table, read only through the service-role client.
// - getProviderKey(provider) resolves: in-process cache → DB (decrypted) → env.
//   So the app works with either source, and the DB value overrides env once set.
// - The plaintext secret NEVER leaves the server; the API surface returns only a
//   masked status (configured?, last4, source).
//
// Server-only.

import { createHash, createCipheriv, createDecipheriv, randomBytes, scryptSync } from "crypto";
import { supabaseAdmin } from "@/lib/supabase";
import { isDemo } from "@/lib/demo/mode";

export type Provider = "openai" | "anthropic" | "cohere" | "exa";
export const PROVIDERS: Provider[] = ["openai", "anthropic", "cohere", "exa"];

const ENV_VAR: Record<Provider, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  cohere: "COHERE_API_KEY",
  exa: "EXA_API_KEY",
};

// ---- encryption -----------------------------------------------------------

let cachedKey: Buffer | null = null;

function encKey(): Buffer {
  if (cachedKey) return cachedKey;
  const secret = process.env.APP_SECRET;
  // Provider keys are only as safe as APP_SECRET: a known fallback would let
  // anyone with a DB dump decrypt them, so production refuses to run without it.
  if (!secret) {
    if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET is required to encrypt provider keys");
    console.warn("[secrets] APP_SECRET is not set — using an insecure development key");
  }
  // Derive a 32-byte key deterministically from APP_SECRET (scrypt is ~50-100ms,
  // so the derived key is memoised for the life of the process).
  cachedKey = scryptSync(secret || "insecure-dev-secret-change-me", "provider-secrets-v1", 32);
  return cachedKey;
}

function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encKey(), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${data.toString("base64")}`;
}

function decrypt(blob: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = blob.split(":");
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv("aes-256-gcm", encKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const out = Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]);
    return out.toString("utf8");
  } catch {
    return null; // wrong APP_SECRET / corrupt blob → treat as unset
  }
}

// ---- resolution (cache → DB → env) ----------------------------------------

interface CacheEntry {
  value: string | null;
  at: number;
}
const cache = new Map<Provider, CacheEntry>();
const epochs=new Map<Provider,number>();
const TTL_MS = 30_000; // short TTL so a UI key change takes effect promptly

/** Resolve a provider's key: in-process cache → DB (decrypted) → env var. */
export async function getProviderKey(provider: Provider): Promise<string | undefined> {
 const epoch=epochs.get(provider)??0;
 return inFlightRead('provider-key:'+provider+':'+epoch,new AbortController().signal,()=>readProviderKey(provider,epoch));
}
async function readProviderKey(provider:Provider,epoch:number):Promise<string|undefined>{
  const now = Date.now();
  const hit = cache.get(provider);
  if (hit && now - hit.at < TTL_MS) return hit.value ?? envKey(provider);

  let value: string | null = null;let authoritative=isDemo();
  if (!isDemo()) {
    try {
      const { data,error } = await configurationRead(4500,signal=>criticalDatabaseCall<{ciphertext?:string}>('provider_secret',{p_provider:provider},signal,()=>supabaseAdmin()
        .from("provider_secrets")
        .select("ciphertext")
        .eq("provider", provider)
        .abortSignal(signal).maybeSingle()));
      if(error)throw error;authoritative=true;
      const ct = (data as { ciphertext?: string } | null)?.ciphertext;
      if (ct) value = decrypt(ct);
    } catch {
      /* fall through to env */
    }
  }
  if(authoritative&&(epochs.get(provider)??0)===epoch)cache.set(provider, { value, at: now });
  if(!authoritative&&!envKey(provider))throw new ConfigurationUnavailableError();
  return value ?? envKey(provider);
}

function envKey(provider: Provider): string | undefined {
  const v = process.env[ENV_VAR[provider]];
  return v && v.trim() ? v : undefined;
}

/** Invalidate the in-process cache for a provider (after a write). */
export function bustProviderCache(provider?: Provider): void {
  for(const item of provider?[provider]:PROVIDERS){cache.delete(item);epochs.set(item,(epochs.get(item)??0)+1);}
}

// ---- admin operations -----------------------------------------------------

export interface ProviderStatus {
  provider: Provider;
  configured: boolean;
  /** where the active value comes from */
  source: "db" | "env" | "none";
  last4: string | null;
  updatedAt: string | null;
}

/** Masked status for every provider (never returns the secret itself). */
export async function listProviderStatus(): Promise<ProviderStatus[]> {
  let rows: Record<string, { last4: string | null; updated_at: string | null }> = {};
  if (!isDemo()) {
    try {
      const { data } = await supabaseAdmin()
        .from("provider_secrets")
        .select("provider, last4, updated_at");
      for (const r of (data ?? []) as { provider: string; last4: string | null; updated_at: string | null }[]) {
        rows[r.provider] = { last4: r.last4, updated_at: r.updated_at };
      }
    } catch {
      rows = {};
    }
  }
  return PROVIDERS.map((provider) => {
    const db = rows[provider];
    if (db) {
      return { provider, configured: true, source: "db", last4: db.last4, updatedAt: db.updated_at };
    }
    if (envKey(provider)) {
      const v = envKey(provider)!;
      return { provider, configured: true, source: "env", last4: v.slice(-4), updatedAt: null };
    }
    return { provider, configured: false, source: "none", last4: null, updatedAt: null };
  });
}

/** Set/rotate a provider key (encrypted at rest). */
export async function setProviderKey(
  provider: Provider,
  secret: string,
  updatedBy: string | null
): Promise<void> {
  const clean = secret.trim();
  if (!clean) throw new Error("secret is empty");
  const { error } = await supabaseAdmin()
    .from("provider_secrets")
    .upsert(
      {
        provider,
        ciphertext: encrypt(clean),
        last4: clean.slice(-4),
        updated_at: new Date().toISOString(),
        updated_by: updatedBy,
      },
      { onConflict: "provider" }
    );
  // A silent write failure would leave the old key (or env) active while the
  // caller reports success.
  if (error) throw new Error(`could not store the ${provider} key: ${error.message}`);
  bustProviderCache(provider);
}

/** Remove a provider key from the DB (falls back to env afterwards). */
export async function deleteProviderKey(provider: Provider): Promise<void> {
  await supabaseAdmin().from("provider_secrets").delete().eq("provider", provider);
  bustProviderCache(provider);
}

/** Stable fingerprint of the resolved key set — handy for cache-busting elsewhere. */
export async function providerKeyFingerprint(): Promise<string> {
  const keys = await Promise.all(PROVIDERS.map((p) => getProviderKey(p)));
  return createHash("sha256").update(keys.map((k) => k ?? "").join("|")).digest("hex").slice(0, 12);
}

/** Server-only: ciphertext from the current service-role setup snapshot. */
export function resolveSnapshotProviderKey(provider:Provider,ciphertext:string|null|undefined):string|undefined{return (ciphertext?decrypt(ciphertext):null)??envKey(provider);}
