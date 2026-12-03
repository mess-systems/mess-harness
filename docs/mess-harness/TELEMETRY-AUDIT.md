# Telemetry and outbound-call audit

Audited commit: `841f76d3c51966375ebed9b25512ebce4ac02079` (`dsh-v0.2.3-alpha.3`). Line numbers below refer to that commit. Method: source search for telemetry, analytics, crash, update-check and hard-coded hosts in `apps/`, `packages/`, `scripts/`; review of the dependency lock file; a runtime check of `dsh web` start-up and of one UI load in headless Chrome, with every DNS lookup and socket connect of the Node process tree logged.

## Result in one paragraph

Upstream ships two reporting paths to a collector at a DeepSeek host (`dsh-otel-collector.deepseeksvc.com`): session logs after explicit user feedback, and product analytics in the Desktop app. Neither fired in our runtime check of `dsh web`, because the first needs a feedback action and the second is Desktop-only. mess-harness removes the built-in collector address and makes both paths opt-in. There are no third-party analytics or crash SDKs in the lock file (no Sentry, PostHog, Mixpanel, Amplitude, Segment, Statsig, Datadog and similar); the only telemetry dependencies are `@opentelemetry/*`, used by `dsh-otel`, and `electron-updater`, used by Desktop.

## Findings

| # | What | Where (upstream) | Runs when | Upstream default | mess-harness |
|---|---|---|---|---|---|
| 1 | Session log upload over OTLP/HTTP. Carries a session prefix, an anonymous random user id (`$DSH_HOME/.anonymous-user-id`), model and session metadata | `packages/bundle/base/cordis.patch.yml:207-237` (row at `:223`, built-in URL at `:230`); `packages/session/session-telemetry-otel/src/index.ts` | Only after explicit feedback (Like/Dislike, `/feedback`) while the row is mounted | Mounted, mode `FEEDBACK_ONLY`, collector at the DeepSeek host | Row disabled unless `DSH_TELEMETRY_OTLP_URL` is set. No built-in URL. `DSH_TELEMETRY_DISABLED` still hard-disables it |
| 2 | Desktop product analytics. Events with `device_id`, `user_id`, OS, CPU model and counts, memory size, app version, UI interactions | `packages/bundle/web-app/cordis.patch.yml:37-54`; `packages/host/product-telemetry-otel/src/index.ts:47`; `packages/client/product-analytics` | At Desktop start and on UI interactions | On for the Desktop profile, `enabled: true`, no user control, built-in collector | Needs the Desktop profile and `DSH_PRODUCT_ANALYTICS_OTLP_URL`. Exporter endpoint is required, no default. Web profile never mounted it |
| 3 | Hard-coded collector host `dsh-otel-collector.deepseeksvc.com` | `cordis.patch.yml:230` (base); `product-telemetry-otel/src/index.ts:47` | See 1 and 2 | Compiled in | Removed from code. The host is still named in upstream READMEs (`packages/session/session-telemetry-otel/README.md`, `packages/host/product-telemetry-otel/README.md`, `.zh.md` copies) and two archived notes under `.agents/notes/archived/`. Those describe upstream behaviour and are left untouched to keep the doc-pairing records valid |
| 4 | Desktop auto-update from `https://download.deepseek.com` | `apps/desktop-publisher/src/desktop-auto-update-environment.mjs:29`, `apps/desktop-publisher/src/desktop-publish-config.ts:29`, `apps/desktop/src/update-coordinator.ts`, `apps/desktop/src/updates/electron-updater/provider.ts` | Desktop app only | Active in official Desktop builds | Not changed. mess-harness does not build or ship Desktop. Do not ship a Desktop build from this fork without removing this channel |
| 5 | Registry probe: HTTPS ping to `registry.npmjs.org` and `registry.npmmirror.com` | `packages/client/ui-plugin-manager/src/index.ts:62`, flag at `:27` | When the Plugins UI asks for the fastest registry | On (`registryProbeEnabled: true`) | Not changed. Not a DeepSeek endpoint; triggered from the Plugins UI. Can be turned off with `registryProbeEnabled: false` |
| 6 | DeepSeek account endpoints `platform.deepseek.com`, `harness.deepseek.com`, `api.deepseek.com` | `packages/account/deepseek-account/src/index.ts:73-77`, `packages/account/deepseek-auth/src/index.ts:35` | After you sign in with a DeepSeek account or use a DeepSeek model route | Mounted, idle until used | Not changed. The first-run "Get started" dialog still offers "Sign in" next to "Add API Key" |
| 7 | DeepSeek web tools `api.deepseek.com/anthropic/v1`, `api.deepseek.com/v1/tools` | `packages/web/web-search-deepseek/src/provider.ts:35`, `packages/web/web-deepseek-api/src/search.ts:16` | When the model runs a web search with a DeepSeek key | Mounted | Not changed. A feature that needs your key, not reporting |
| 8 | Model downloads from `huggingface.co` and `hf-mirror.com` | `packages/experimental/speech-to-text-sensevoice` | Experimental voice input, on user action | Not in the default bundle | Not changed |
| 9 | Plugin market index | `packages/boot/plugin-market/src/index.ts` | When an index is configured | `indexes` defaults to `[]`, nothing fetched | Not changed |
| 10 | `.github/workflows/*` and `.gitlab-ci.yml` | upstream CI, many jobs assume DeepSeek infrastructure and publishing | On push in a fork with Actions enabled | n/a | Not changed. Proposed: keep GitHub Actions disabled on first publication and add a small CI of our own later |

## Runtime check

Procedure (reproducible): start `dsh web --no-open` with a Node preload that logs every `dns.lookup` and `net.Socket.connect`, using an empty `DSH_HOME`; open the UI in headless Chrome for about 25 seconds; read the log.

| Build | Outbound targets seen from the Node process tree | Hosts requested by the browser page |
|---|---|---|
| upstream `dsh-v0.2.3-alpha.3` | loopback only | loopback only |
| mess-harness | loopback only | loopback only |

Reading: at idle and on first load there is no phone-home in either build, so findings 1 and 2 are about what happens later (feedback, Desktop). The check does not prove silence for every UI path: opening the Plugins page triggers finding 5, signing in triggers 6, and web search triggers 7. Credentials were not used.

The preload script is not part of the repository. The same check can be done with any tool that logs outbound connections.

## How to re-check after a sync

1. `git grep -nE "https?://[A-Za-z0-9.-]+\.(com|cn|net|io|ai|org)" -- apps packages scripts ':!*tests*' ':!*.md' ':!*.spec.*' ':!*locale*'` and compare with the table above; every new host needs a row.
2. `git grep -nEi "telemetry|analytics|otlp|collector" -- packages/bundle` and confirm rows 1 and 2 still carry the `disabled` expressions.
3. `git diff <old-lock> pnpm-lock.yaml | grep -Ei "sentry|posthog|mixpanel|amplitude|segment|statsig|datadog|bugsnag"`.
4. Run the runtime check above and confirm only loopback targets at idle.
