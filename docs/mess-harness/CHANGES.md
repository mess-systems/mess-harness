# Changes against upstream

Original base: `841f76d3c51966375ebed9b25512ebce4ac02079` (`dsh-v0.2.3-alpha.3`). Each group is its own commit, so `git log --oneline 841f76d3c5..main` is the full list.

## 1. Telemetry is opt-in

| File | Change |
|---|---|
| `packages/bundle/base/cordis.patch.yml` | `session-telemetry-otel`: added `disabled: !!js "!process.env.DSH_TELEMETRY_OTLP_URL"`; `exporter.url` no longer falls back to the DeepSeek collector; comment explains the fork rule |
| `packages/bundle/web-app/cordis.patch.yml` | `desktop-product-telemetry` and `product-analytics`: `disabled` also when `DSH_PRODUCT_ANALYTICS_OTLP_URL` is unset; `product-analytics.enabled` follows that variable instead of a fixed `true` |
| `packages/host/product-telemetry-otel/src/index.ts` | `endpoint` is `z.string().required()`, the default collector URL is removed |
| `packages/bundle/base/tests/base.spec.ts` | asserts the opt-in expression and that the patch file contains no upstream collector host |

## 2. Theme: palette and type

| File | Change |
|---|---|
| `packages/client/ui-theme/src/styles/mess-theme.css` (new) | re-maps `--dsw-static-neutral-bluish-*` to paper and ink, `--dsw-static-deepseek-*` to the link blue ramp, font stacks to IBM Plex |
| `packages/client/ui-theme/src/styles/mess-fonts.css` (new), `src/client/assets/ibm-plex/` (new) | IBM Plex Sans 400/500/600 and Mono 400/500, latin and cyrillic subsets, woff2, OFL text |
| `packages/client/ui-theme/src/client/styles.ts`, `package.json` | import the two new sheets; export and publish `lib/assets` |

Upstream's `design-platform.css` is untouched, so its updates merge cleanly.

## 3. Logo

| File | Change |
|---|---|
| `packages/client/ui-primitives/src/client/MessMark.tsx` (new), `index.ts` | the mess.systems "m." mark |
| `packages/client/ui-primitives/src/client/FishLogo.tsx` | `FishLogo` renders `MessMark`; upstream path exports stay |
| `packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx` | hero mark is `MessMark`; whale swim morph removed |
| `packages/bundle/web-app/cordis.patch.yml` | `ui-brand-official` row `disabled: true` (home-page whale, DeepSeek sidebar wordmark) |
| tests | `icons.client.spec.tsx`, sidebar snapshot, `assembly-test-client.client.spec.ts` (overrides the `ui-secret-mask` row, because `ui-brand-official` is now disabled) |

## 4. Names and web assets

`brand.localBuild` is `mess-harness` in all eight locales (`packages/client/locale/src/locales/*.ts`); `apps/web/index.html`, `apps/web/vite.config.ts` (title projection), `apps/web/public/` (favicons, apple-touch icon, app icons, manifest); tests `built-boot.expected.e2e.ts`, `sidebar-root.client.spec.tsx`.

## 5. First-run notice

`packages/client/ui-settings-models/src/client/locales.ts` (`welcomeBody`, English text in seven locales, Russian text in `ru`) and its test.

## 6. Documents

New `README.md` and `README.ru.md`, `NOTICE.md`, `CONTRIBUTING.md`, one added copyright line in `LICENSE`, `docs/mess-harness/*`. Removed upstream's Chinese copies of README and CONTRIBUTING and their pairing records. The five fork-only documents are listed in `scripts/translation-pairing.manifest.json` as excluded from pairing.

The five upstream pairs that linked to the removed `README.zh.md` (`docs/user/guide/index`, `docs/user/guide/providers`, `docs/user/develop/basic/index`, `docs/user/develop/basic/publish`, and one agent note) now point at `README.md`. `pnpm run verify-translation-pairing` passes (1494 pairs). `README.zh.md` is not restored.

## 7. Hero headline

Was: "Into the Unknown" (and the eight locale translations). Is: `mess-harness` in all eight locales. The headline span has `data-testid="hero-headline"`. End-to-end tests wait on that node and still assert the text is `mess-harness` (or, in the HMR test, the updated string). Aria snapshots under `snapshots/web/` were updated to `mess-harness Preview`.

## 8. Sign-in dialog

Was: title "Get started", description leading with a DeepSeek account, primary button "Sign in", secondary "Add API Key".

Is: title `mess-harness` (no DeepSeek mark in the window title), description leads with adding a provider API key, primary button "Add API Key", secondary "Sign in with a DeepSeek account" (the account sign-in stays as a provider option). Timeout, waiting, and error states still use Cancel / Retry as before. The dialog is 480px wide so the longer secondary label stays on one line. The Desktop welcome screen also presents the API key action first.

## 9. Linux desktop and upstream 0.4

Merged [upstream master at e018ed8b99](https://github.com/deepseek-ai/deepseek-harness/commit/e018ed8b99eca2bef24dcd5299146e4e9ab002c4) (0.4.0-alpha.1). The merge preserves the provider-first dialog, eight locales, headline slot, opt-in telemetry and the new tool registry checks.

On Linux x86_64, `pnpm run package:desktop:linux` builds the unsigned Electron AppImage and `linux-unpacked` in `apps/desktop/.desktop-build/targets/linux-x64/unsigned-artifacts/`. The native shell selects Wayland when available and X11 otherwise. An explicit `--ozone-platform` takes precedence. The welcome screen, window, menus, CLI launcher and desktop entry use Mess Harness branding. The icon comes from [mess.systems brand assets](https://github.com/mess-systems/brand).

For a local installation without FUSE, run `apps/desktop/scripts/install-linux-local.sh` after packaging. It links the unpacked application into `~/.local/bin` and installs a per-user desktop entry. It leaves the existing dsh command alone. Sessions and settings use the CLI home. Use the bundled CLI for the desktop plugin profile.

## Left as upstream on purpose

- Package scope `@deepseek-ai/*`, command `dsh`, variables `DSH_*`, build profile names. Renaming them would touch thousands of files and make every sync a conflict.
- `README.md` and docs inside `packages/*` that describe upstream telemetry defaults (they carry translation-pairing records).
- DeepSeek as a model provider, including the account sign-in itself (it is a secondary action in the dialog, not the window title).
- `.github/workflows` (GitHub Actions stay disabled until we have our own CI) and Desktop auto-update.
- First-run welcome body is English in the seven non-Russian locales, Russian in `ru`.
- External pull requests: open an issue first (`CONTRIBUTING.md`).

## Linux, custom gateways and optional Langfuse traces

The Linux launcher fills unset NODE_EXTRA_CA_CERTS and SSL_CERT_FILE from the system trust bundle.
New workspaces use ~/Documents/mess-harness/default-workspace. Registered paths stay in place.
Custom Chat Completions endpoints omit the OpenAI store field. An explicit base URL gets
x-session-id when a session is available. A configured x-user-id wins over MESS_HARNESS_USER_ID,
which wins over LANGFUSE_USER_ID. Attribution works independently of tracing.

Fully quit the desktop app first. Inject LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY into
the environment from your local secret manager. Replace the example origin with your trusted
Langfuse HTTPS origin and choose a pseudonymous user ID.

```sh
export LANGFUSE_BASE_URL=https://example.com
export LANGFUSE_USER_ID=local-user
export MESS_HARNESS_TRACING=1
mess-harness
```

The app posts OTLP Protobuf to /api/public/otel/v1/traces. A nonempty DSH_TELEMETRY_DISABLED
disables export. Spans include model usage and up to 2,048 characters per preview of visible
messages, tool arguments and results. Filtering cannot detect every secret. Enable only for
sessions whose content may be sent to this project. Overload, shutdown or transport errors
can drop spans. Unset MESS_HARNESS_TRACING and restart to stop exporting.
