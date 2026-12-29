---
description: "Connect named secrets to OpenBao KV v2 with a Keycloak session and collect security events in a SIEM."
kind: "package-reference"
---

# @deepseek-ai/dsh-credentials-openbao

English | [中文](README.zh.md)

## Summary

This plugin is off by default. It uses the signed-in user’s Keycloak session to obtain a short-lived token from a separate OpenBao server and read administrator-mapped fields. Single-user deployments can keep local credentials.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

**Choose a source.** With `source: local` or no source, [tool-secrets](../tool-secrets/README.md) uses its `references` and `ctx.credentials`. To select OpenBao, enable both rows in a trusted host profile. Replace the placeholders below. Omit `auditFile` to leave local export off.

```yaml
- id: credentials-openbao
  disabled: false
  config:
    address: https://openbao.example
    authMount: jwt
    role: mess-harness
    secrets:
      deploy-token:
        engine: kv-v2
        mount: secret
        path: users/{user}/deploy-token
        field: value
- id: tool-secrets
  disabled: false
  config:
    source: openbao
    auditFile: /example/logs/mess-events.jsonl
```

There is no default address. Set an HTTPS origin and optionally point `caFile` to a public PEM CA certificate. Mount and path segments accept letters, digits, underscores, hyphens and non-leading dots. Only a whole `{user}` segment expands to the bound subject. Keep static tokens out of configuration. The plugin ignores `BAO_TOKEN` and `VAULT_TOKEN`.

**Configure identity and policy.** Configure the client audience in [Keycloak](https://www.keycloak.org/securing-apps/oidc-layers) so the access token contains `mess-harness` in `aud` and a stable `sub`. Set discovery and issuer on the [JWT auth mount](https://openbao.org/docs/api/auth/jwt/). Use the following JSON bodies for the two separate requests.

`POST /v1/auth/jwt/config`

```json
{
  "oidc_discovery_url": "https://identity.example/realms/example",
  "bound_issuer": "https://identity.example/realms/example"
}
```

`POST /v1/auth/jwt/role/mess-harness`

```json
{
  "role_type": "jwt",
  "user_claim": "sub",
  "bound_audiences": ["mess-harness"],
  "token_policies": ["mess-harness"],
  "token_ttl": "5m",
  "token_max_ttl": "15m"
}
```

Use this [ACL](https://openbao.org/docs/concepts/policies/) for the `mess-harness` policy. Replace `AUTH_ACCESSOR` with the JWT mount accessor. Grant read access only to the user’s own path. The example includes the two self-service operations typically granted by the default policy.

```hcl
path "secret/data/users/{{identity.entity.aliases.AUTH_ACCESSOR.name}}/deploy-token" {
  capabilities = ["read"]
}
path "sys/capabilities-self" {
  capabilities = ["update"]
}
path "auth/token/renew-self" {
  capabilities = ["update"]
}
```

**Bind a signed-in session.** The trusted host calls this interface after sign-in. Here `signedIn` stands for the deployment’s OIDC adapter. The host verifies the user, authorizes access to the target session and aborts the signal at logout. Rebind on user change or call `ctx.openbao.logout(session.id)` explicitly. With no binding, discovery returns an empty list.

```ts
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-credentials-openbao'

interface SignedInUser {
  subject: string
  logoutSignal: AbortSignal
  currentAccessToken(signal: AbortSignal): Promise<string | undefined>
}

export function bindIdentity(ctx: Context, sessionId: SessionId, signedIn: SignedInUser) {
  ctx.openbao.signIn(sessionId, {
    subject: signedIn.subject,
    loggedOut: signedIn.logoutSignal,
    accessToken: signal => signedIn.currentAccessToken(signal),
  })
}
```

**Enable auditing.** Declare a [file audit device](https://openbao.org/docs/configuration/audit/) in the OpenBao server configuration. Have the Wazuh agent collect this file and the host’s `auditFile` separately. Restrict the directories to the respective services and retain OpenBao’s default sensitive-field protection.

```hcl
audit "file" "security" {
  options = { file_path = "/example/logs/openbao-audit.jsonl" }
}
```

Host export is off by default. Each JSON line contains `product`, `event`, `time`, `user`, `session`, `secret`, `commandHash` and `result`. The user is the subject, `local` or `anonymous`. Absent session, known name or command fields are null. The digest is SHA-256 of the exact command in hexadecimal. The writer omits raw commands, tokens and secret values. Event names are listed below.

```text
secret.listed
secret.approval.requested
secret.approval.granted
secret.approval.denied
secret.used
secret.failed
secret.redacted
```

**Wazuh 4.14 example.** Configure the corresponding `localfile` on each host’s agent. Use the built-in [JSON decoder](https://documentation.wazuh.com/4.14/user-manual/ruleset/decoders/json-decoder.html).

```xml
<ossec_config>
  <localfile>
    <location>/example/logs/mess-events.jsonl</location>
    <log_format>json</log_format>
  </localfile>
  <localfile>
    <location>/example/logs/openbao-audit.jsonl</location>
    <log_format>json</log_format>
  </localfile>
</ossec_config>
```

This illustrates the decoder for raw JSON lines. Skip installing a duplicate when the built-in decoder is active. Add the following [rules](https://documentation.wazuh.com/4.14/user-manual/ruleset/ruleset-xml-syntax/rules.html) on the manager to detect three denials in one session within five minutes.

```xml
<decoder name="json">
  <prematch>^{</prematch>
  <plugin_decoder>JSON_Decoder</plugin_decoder>
</decoder>
```

```xml
<group name="mess_harness,">
  <rule id="100210" level="3">
    <decoded_as>json</decoded_as>
    <field name="product">^mess-harness$</field>
    <field name="event" type="pcre2">^secret\.approval\.denied$</field>
    <description>Named credential use denied</description>
  </rule>
  <rule id="100211" level="10" frequency="3" timeframe="300">
    <if_matched_sid>100210</if_matched_sid>
    <same_field>session</same_field>
    <description>Repeated credential denials in one session</description>
  </rule>
</group>
```

Removing `auditFile` stops new host events and preserves existing records and server auditing. Rotate and delete both files under your retention policy. Wazuh is optional.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details</summary>

The host sends the login JWT and role only to the configured HTTPS origin. Later requests use the session’s own short-lived token. The transport refuses redirects. Tokens live in memory until logout, session disposal, user change or plugin shutdown. With at most 30 seconds remaining, the backend attempts renewal. An expired or unrenewable token requires a fresh JWT. Sign in again if that fails. No started command is retried.

Discovery checks capabilities only for mapped paths. After approval the command reads its selected field and filters against that exact value. Other tool results use fresh reads of permitted KV fields only. Values are discarded after filtering. Failed checks withhold output. There is no fallback to local storage or environment variables.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [OpenBao KV v2](https://openbao.org/docs/api/secret/kv/kv-v2/)
- [OpenBao capabilities](https://openbao.org/docs/api/system/capabilities-self/)
- [OpenBao token API](https://openbao.org/docs/api/auth/token/)

-----

<a id="model-experience"></a>
## Model Experience

### Named access

#### What the model sees

This package adds no tools. The model sees permitted names, filtered results or generic errors through `tool-secrets`.

#### Token effect

Name lists and filtered results add text to the tool history.

#### KV Cache effect

Authentication and rotation leave the request prefix unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **KV v2** — Dynamic leases are outside this backend. Filtering latency and server audit volume grow with the number of readable paths.
- **Identity integration** — The deployment must supply a signed-in Keycloak session. This plugin has no separate browser sign-in UI.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer notes</summary>

The local integration fixture uses `bao server -dev -dev-tls` and an ephemeral signing key.

</details>
