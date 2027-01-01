import type { ModelConfiguration, ModelProfile, ModelProviderConnection } from "../api/generated/model-configuration-contract";
import { sameValue } from "../presentation/exchangeProof";

type Connections = Pick<ModelConfiguration, "profiles" | "providers" | "options">;
type Provider = ModelProviderConnection;

export function validCredentialReference(value: unknown): value is string {
  return typeof value === "string" && value.length === 41 && /^aak_cred_[a-f0-9]{32}$/.test(value);
}

export function authFor(protocol: Provider["protocol"]): Provider["auth"] {
  switch (protocol) {
    case "openai": case "ollama": return "none";
    case "openai-buffered": case "openai-responses": return "bearer";
    case "anthropic": return "x-api-key";
    case "gemini": return "x-goog-api-key";
  }
}

// Mirror Core's numeric_endpoint before saving. Do not let URL normalization
// turn a DNS name, shorthand IP, embedded credential or path traversal into a LAN route.
export function numericModelEndpoint(endpoint: string, destination: "local" | "self_hosted"): boolean {
  if (endpoint.length > 256) return false;
  const match = /^https?:\/\/(\[[a-fA-F0-9:.]+\]|[0-9.]+):([1-9]\d{0,4})(?:\/[a-zA-Z0-9_-]{1,128})*$/.exec(endpoint);
  if (!match || Number(match[2]) > 65535) return false;
  const host = match[1];
  if (destination === "local") return endpoint.startsWith("http://") && (host === "127.0.0.1" || host === "[::1]");
  if (host.startsWith("[")) {
    try {
      // URL verifies IPv6 syntax including compression. Unique local is fc00::/7.
      return /^\[f[cd][a-f0-9]{2}:/.test(new URL(endpoint).hostname);
    } catch {
      return false;
    }
  }
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every(p => /^(?:0|[1-9]\d{0,2})$/.test(p) && Number(p) <= 255)) return false;
  const [first, second] = parts.map(Number);
  return first === 10 || first === 172 && second >= 16 && second <= 31 || first === 192 && second === 168;
}

function validProviderCredential(provider: Provider) {
  const { destination, protocol, endpoint, auth, credential_ref } = provider;
  const anonymous = auth === "none" && credential_ref === null;
  const authenticated = auth !== "none" && auth === authFor(protocol) &&
    validCredentialReference(credential_ref) && endpoint.startsWith("https://");
  switch (destination) {
    case "local":
      return anonymous && ["openai", "ollama", "openai-responses"].includes(protocol) &&
        numericModelEndpoint(endpoint, destination);
    case "self_hosted":
      return protocol !== "openai" && !!authFor(protocol) && numericModelEndpoint(endpoint, destination) && (anonymous || authenticated);
    case "cloud":
      return authenticated && !!authFor(protocol);
    default:
      return false;
  }
}

export function validLegacyCredential(profile: ModelProfile): boolean {
  if (profile.protocol === "openai-buffered") return validCredentialReference(profile.credential_ref);
  return (profile.protocol === "openai" || profile.protocol === "ollama") &&
    (profile.credential_ref === null || validCredentialReference(profile.credential_ref));
}

// Both directory and manual saves pass this check. Never transmit raw text
// in a reference field, including on other drafts or an unused provider.
export function validConfigurationCredentials({ profiles, options = {}, providers = {} }: Connections,
  previous: Connections["profiles"]): boolean {
  if (!Object.values(providers).every(validProviderCredential) || Object.keys(options).some(id => !Object.hasOwn(profiles, id))) return false;
  return Object.entries(profiles).every(([id, profile]) => {
    if (!Object.hasOwn(options, id)) {
      // Retain an unchanged legacy record so Core can check it authoritatively.
      return validLegacyCredential(profile) || profile.credential_ref === null &&
        Object.hasOwn(previous, id) && sameValue(profile, previous[id]);
    }
    const providerId = options[id].provider_id;
    if (!Object.hasOwn(providers, providerId)) return false;
    const provider = providers[providerId];
    return provider.endpoint === profile.endpoint && provider.protocol === profile.protocol &&
      provider.credential_ref === profile.credential_ref;
  });
}
