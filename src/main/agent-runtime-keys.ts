/**
 * Trusted Ed25519 release public keys for offline Agent runtime packs.
 *
 * Multiple keys are supported so key rotation can ship a new public key in a
 * client release before switching the signing private key in GitHub Actions.
 *
 * To generate a release key pair offline:
 *   node scripts/sign-agent-runtime.mjs generate <dir>
 *
 * Paste the generated `{ keyId, publicKey }` object into `AGENT_RUNTIME_PUBLIC_KEYS`
 * below, and store the private key PEM (`agent-runtime-signing-key.pem`) in the
 * protected GitHub Environment `agent-runtime-release` as `AGENT_RUNTIME_SIGNING_KEY`.
 * @module dsh-desktop-pro/agent-runtime-keys
 */

import type { PublicKeyRecord } from '@dsh-desktop-pro/protocol'

export const AGENT_RUNTIME_PUBLIC_KEYS: readonly PublicKeyRecord[] = [
  {
    keyId: 'ed25519:hHZMEwCqFIabQSeU',
    publicKey: 'MCowBQYDK2VwAyEACfltQbbzYArZN6IU2XZmKpNf6JpFcEELxgSDTC+oc9E=',
  },
]
