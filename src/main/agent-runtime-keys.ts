/**
 * Trusted Ed25519 release public keys for offline Agent runtime packs.
 *
 * Shared via `@dsh-desktop-pro/protocol` so both the desktop client and the
 * management server cryptographically verify official runtime manifests.
 *
 * To generate a release key pair offline:
 *   node scripts/sign-agent-runtime.mjs generate <dir>
 * @module dsh-desktop-pro/agent-runtime-keys
 */

export { AGENT_RUNTIME_PUBLIC_KEYS } from '@dsh-desktop-pro/protocol'
