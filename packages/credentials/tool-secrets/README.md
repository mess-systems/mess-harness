---
description: "Configure named credentials for one approved shell command and understand which tool outputs Mess Harness redacts."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-secrets

English | [中文](README.zh.md)

## Summary

Give an agent a name such as `secret://deploy-token` to use for one approved command. The command receives the value in `MESS_SECRET` and the model sees the name in place of recognized echoes. This feature is off by default. Approve only commands and programs you trust with the credential.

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

For local mode (the default or `source: local`), enable `tool-secrets` in a profile with a shell, working directory, tools and a credential provider. The headless profile also needs its `credentials` row enabled. Use the [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-tool-secrets) and map each public alias to an existing credential reference. Keep the value in the provider.

```yaml
- id: tool-secrets
  disabled: false
  config:
    references:
      deploy-token: EXAMPLE_DEPLOY_TOKEN
```

Aliases start with a lowercase letter and can contain lowercase letters, digits and hyphens. `list_secrets` lists only configured aliases. Pass one exact name to `run_with_secret` with a command that reads `MESS_SECRET` directly. Review the name, command and working directory before granting one use. Unknown names, missing values and unavailable approval prevent execution. If the shell reports an unknown outcome, check the command's effects before retrying.

For `source: openbao`, also enable the [OpenBao source](../credentials-openbao/README.md) and bind a Keycloak session in the host. This mode ignores local references, lists names according to the current user’s permissions and returns no names when signed out. Provider failures never fall back to local credentials.

Security event export is off by default. Set `auditFile` to an absolute path to write JSON lines with the user, session, public name, command digest, timestamp and outcome for SIEM collection. Removing the option stops export and preserves existing files. A failed write fails the call, possibly after execution. See the [Wazuh decoder and rules](../credentials-openbao/README.md#use-this-package).

The configured model receives tool names, commands, aliases and filtered results through normal conversation history. The local session log also records approval decisions. Disable the row to remove both tools and the result filter. This leaves credentials and existing session history intact.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[The tools](src/index.ts) use `describe` locally or OpenBao capability checks for discovery and resolve the selected reference after approval. The foreground shell inherits the session file policy, keeps both streams in memory and discards truncated streams. The tool filters both streams using the value the command received, even if the credential changes during execution. The session log and the next model request use that same result.

[The result filter](src/redaction.ts) checks current local mappings. In OpenBao mode the command uses only its execution-time value. For other tools the filter reads only KV fields that the current user can read and discards the values immediately. Before the registry renders a structured value again, the filter replaces complete matches with the public name. It recognizes the original value, reversed text, Base64, Base64url, hexadecimal and common URL encodings.

For values at least 16 UTF-16 code units long, the filter also looks for any remaining 12 consecutive units of the original value. A match withholds the entire tool result. The same rule applies to unsafe diagnostics and metadata. A lookup failure prevents publication of the unchecked result. The action may already have taken effect.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Credential references](../credentials/README.md) and [local storage](../credentials-local/README.md)
- [One-time approval](../../interaction/user-approval/README.md)
- [Shell output and deadlines](../../shell/shell/README.md)

-----

<a id="model-experience"></a>
## Model Experience

### Secret names and commands

#### What the model sees

The [tool catalog](../../../docs/tool-catalog.md#deepseek-aidsh-tool-secrets) defines both schemas. Discovery returns a JSON array of names. A command returns filtered stdout, optional `[stderr]`, status and any timeout or sandbox notice. A truncated stream becomes `[output omitted: capture limit exceeded]`. If the filter withholds the result, the model receives a warning to check the action before retrying.

#### Token effect

Each visible schema adds a fixed declaration. Names and bounded output add text to the call history. A refusal adds an error message.

#### KV Cache effect

Tool results append to the existing prefix. Enabling or disabling the tools changes the tool declarations. Rotating a value leaves previous messages unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Command trust** — The program and its descendants can read the value, transform it, write files or transmit data. A file sandbox does not isolate the credential from the approved process.
- **Matching limits** — Short fragments, unusual encodings and combinations of transformations can evade filtering. An unrelated string that shares a long fragment can trigger a refusal. Filtering does not scrub user input or remove data already written by a program. Keep secrets out of prompts and command arguments.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
