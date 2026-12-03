# mess-harness

English | [Русский](README.ru.md)

mess-harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`), an open-source agent harness by DeepSeek AI, customised for [mess.systems](https://mess.systems): the mess.systems look, and telemetry that is off unless you switch it on.

It is a fork, not a rewrite. The agent runtime, the plugin architecture ([Cordis](https://github.com/cordiverse/cordis)) and almost all code are upstream's. The fork exists to carry a small, reviewable set of changes (see [what is different](#what-is-different-from-upstream)) on top of a pinned upstream commit.

mess-harness is not affiliated with, endorsed by or sponsored by DeepSeek. "DeepSeek Harness" is a registered trademark of DeepSeek. This README uses the name only to say what the project is based on, as the upstream [brand guidelines](BRAND_GUIDELINES.md) allow.

## Status

Developer preview, like the upstream line it follows (`dsh-v0.2.3-alpha.3`, commit `841f76d3c51966375ebed9b25512ebce4ac02079`). Expect breaking changes. Read [SAFETY.md](SAFETY.md) before you let an agent run commands: it executes model-generated code and commands.

## Run

Requires Node.js `^24.22.3 || >=26.13.1` and pnpm.

### Run from source

```sh
git clone https://github.com/mess-systems/mess-harness.git
cd mess-harness
pnpm install
pnpm run build
pnpm dsh web
```

Internal names are upstream's on purpose, so that upstream changes merge without a rename storm: the command is `dsh`, environment variables are `DSH_*`, packages are `@deepseek-ai/dsh-*`. Do not expect `npx @deepseek-ai/dsh` to give you mess-harness: that package is upstream's.

## What is different from upstream

| Area | Upstream | mess-harness |
|---|---|---|
| Session telemetry (`session-telemetry-otel`) | Mounted by default, built-in collector at a DeepSeek host. Uploads a session prefix after explicit user feedback | Row is disabled unless `DSH_TELEMETRY_OTLP_URL` names a collector you run. No built-in URL |
| Desktop product analytics | On by default for Desktop, built-in collector, no user control | Needs the Desktop profile and an explicit `DSH_PRODUCT_ANALYTICS_OTLP_URL`. Exporter has no default endpoint |
| Look | DeepSeek colours, whale logo, Montserrat | mess.systems palette, "m." mark, IBM Plex Sans and Mono (bundled, no font requests) |
| Visible names | "DSH Local Build", DeepSeek icons and manifest | "mess-harness", mess.systems icons and manifest |
| First-run notice | Upstream text | States that this is a fork, that telemetry is off, and that it is not endorsed by DeepSeek |

Full list with files: [docs/mess-harness/CHANGES.md](docs/mess-harness/CHANGES.md). Telemetry and outbound-call audit: [docs/mess-harness/TELEMETRY-AUDIT.md](docs/mess-harness/TELEMETRY-AUDIT.md). How to take upstream updates: [docs/mess-harness/UPSTREAM-SYNC.md](docs/mess-harness/UPSTREAM-SYNC.md).

What is not changed: model providers still include DeepSeek (an API key you supply, direct calls to the provider you pick), the DeepSeek account sign-in remains available but is used only if you start it, and the Desktop auto-update channel of upstream is untouched (mess-harness does not ship Desktop builds).

## Telemetry

Nothing is sent to DeepSeek or to mess.systems by default. If you run your own OTLP/HTTP collector and want feedback uploads, set `DSH_TELEMETRY_OTLP_URL` to its logs URL. Upstream's rules then apply: only the session prefix after explicit feedback leaves the machine, and `DSH_TELEMETRY_DISABLED` still switches it off. See the [audit](docs/mess-harness/TELEMETRY-AUDIT.md) for every outbound call we found.

## Licence and attribution

- Code: [MIT](LICENSE). The upstream notice "Copyright (c) 2026 DeepSeek" is kept; mess-harness changes are Copyright (c) 2026 Pavel Evdokimov under the same licence.
- Third-party licences of dependencies: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (upstream's).
- Fonts, brand tokens and marks added by this fork: [NOTICE.md](NOTICE.md). The "m." mark and the name "mess.systems" are not under the MIT licence, see the [brand repository](https://github.com/mess-systems/brand/blob/main/TRADEMARK.md).
- Upstream's own README is in the git history (see [UPSTREAM-SYNC.md](docs/mess-harness/UPSTREAM-SYNC.md) for the pinned commit). Upstream does not accept external pull requests; this fork has its own [CONTRIBUTING.md](CONTRIBUTING.md).
