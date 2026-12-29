# n8n-nodes-unkey

Community [n8n](https://n8n.io) node for the [Unkey](https://unkey.com) API v2 (and active Ratelimit v3), built in strict TypeScript with zero external runtime dependencies.

Because it ships with no runtime dependencies (only `peerDependencies: { "n8n-workflow": "*" }`), the package meets n8n Cloud's dependency requirement for verified community nodes.

## Operations

| Resource | Operation | Unkey Endpoint | Notes |
| --- | --- | --- | --- |
| **Keys** | Create | `POST /v2/keys.createKey` | Prefix, byte length, metadata, roles, permissions, ratelimits, credits, expiry |
| **Keys** | Verify | `POST /v2/keys.verifyKey` | Optional permissions, credits, ratelimits, tags |
| **Keys** | Update | `POST /v2/keys.updateKey` | Name, enabled, metadata, roles, permissions, ratelimits, credits, expiry |
| **Keys** | Revoke | `POST /v2/keys.deleteKey` | Soft-delete by default; optional `permanent: true` |
| **Keys** | List | `POST /v2/apis.listKeys` | Cursor pagination with `returnAll` or bounded `limit` |
| **Ratelimit** | Limit | `POST /v3/ratelimit.limit` | Targets active v3 endpoint (`/v2/ratelimit.limit` is deprecated in OpenAPI 2.0.0) |
| **Identities** | Create | `POST /v2/identities.createIdentity` | `externalId`, metadata, ratelimits |
| **Identities** | Get | `POST /v2/identities.getIdentity` | Lookup by `identityId` or `externalId` |
| **Identities** | List | `POST /v2/identities.listIdentities` | Cursor pagination with `returnAll` or bounded `limit` |

Supports multi-item input, `continueOnFail`, and typed boundary validation before requests leave n8n.

## Credentials (`UnkeyApi`)

- **Root Key**: Unkey root key sent as `Authorization: Bearer <rootKey>` (password-masked in n8n).
- **Base URL**: Defaults to `https://api.unkey.com` (configurable for self-hosted or staging endpoints).

The credential test calls `POST /v2/identities.listIdentities` with `{ "limit": 1 }` (Unkey's `/v2/liveness` is unauthenticated). A root key scoped strictly to `keys.*` without `identity.*.read_identity` will return `403` on the test button while still working for Keys operations.

## Secret Handling

`RootKey` and verified `ApiKeySecret` values are held in opaque wrappers that serialize to `[REDACTED]` in `toString()`, `toJSON()`, and `util.inspect`. Error paths scrub active secrets, `Bearer` headers, and `unkey_` tokens before surfacing `NodeApiError` or `NodeOperationError`.

## Build & Test

Requires Node.js `>=20.15.0`.

```bash
npm install
npm run typecheck
npm run build
npm test
```

`npm test` compiles the package and runs 14 `node:test` specs against a local mock HTTP server matching Unkey's OpenAPI 2.0.0 / `@unkey/api@3.0.2` contracts (covering all 9 operations, cursor pagination, RFC 7807 error parsing, CJS bundle exports, and negative secret-leak checks).

## Local Install in Self-Hosted n8n

```bash
npm run build
npm pack
# Install the generated tarball into your n8n custom nodes directory (e.g. ~/.n8n/custom)
```

## License

[MIT](./LICENSE)
