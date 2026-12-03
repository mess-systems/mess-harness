# Syncing with upstream

Upstream: https://github.com/deepseek-ai/deepseek-harness, default branch `master`.
Base of this fork: `841f76d3c51966375ebed9b25512ebce4ac02079` (tag `dsh-v0.2.3-alpha.3`, merge of upstream PR #9462, 2026-11-28).

## Branch model

| Branch | Content |
|---|---|
| `master` | Exact mirror of `upstream/master`. Never commit here. Fast-forward only |
| `main` | Default branch of the fork: upstream plus the mess-harness commits listed in [CHANGES.md](CHANGES.md) |

Git remotes in a working clone: `origin` is this repository, `upstream` is DeepSeek's.

## Take an upstream update

```sh
git fetch upstream --tags
git checkout master && git merge --ff-only upstream/master && git push origin master --tags
git checkout main
git checkout -b sync/upstream-$(date +%Y%m%d)
git merge upstream/master          # merge, not rebase: keeps upstream history and our commit ids stable
```

Resolve conflicts, then run, with Node.js as required by `engines` in `package.json`:

```sh
pnpm install
pnpm run build:native-system && pnpm vitest run      # unit tests
pnpm exec tsx scripts/build.ts --scope artifacts   # bundles and web build
```

Open a pull request from the `sync/...` branch into `main` and merge it with a merge commit.

## Where conflicts are expected

The fork touches few upstream files on purpose. These are the ones to watch:

| File | Why it conflicts | How to resolve |
|---|---|---|
| `packages/bundle/base/cordis.patch.yml` | `session-telemetry-otel` row | Keep `disabled: !!js "!process.env.DSH_TELEMETRY_OTLP_URL"` and no default URL |
| `packages/bundle/web-app/cordis.patch.yml` | analytics rows, `ui-brand-official` | Keep the `disabled` expressions |
| `packages/host/product-telemetry-otel/src/index.ts` | endpoint default | Keep `endpoint: z.string().required()` |
| `packages/client/locale/src/locales/*.ts`, `packages/client/ui-settings-models/src/client/locales.ts` | brand strings, first-run notice | Keep our strings, take other upstream changes |
| `packages/client/ui-primitives/src/client/FishLogo.tsx`, `packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx` | logo | Keep the `MessMark` rendering |
| `apps/web/index.html`, `apps/web/vite.config.ts`, `apps/web/public/*` | title, icons, manifest | Keep ours |
| `README.md`, `CONTRIBUTING.md`, `NOTICE.md`, `LICENSE` | replaced or extended | Keep ours, read upstream's change and port what matters |

After every sync, re-run the checks in [TELEMETRY-AUDIT.md](TELEMETRY-AUDIT.md#how-to-re-check-after-a-sync): upstream can add a new outbound call at any time, and the audit is the only guard.

## Security and licence checks on each sync

- `git diff <previous-base>..upstream/master -- LICENSE THIRD_PARTY_NOTICES.md BRAND_GUIDELINES.md`: a licence or trademark policy change is a stop sign. Do not merge until Pavel has read it.
- Run `gitleaks detect` over the merge result.
