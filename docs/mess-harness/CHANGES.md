# Changes against upstream

Base: `841f76d3c51966375ebed9b25512ebce4ac02079` (`dsh-v0.2.3-alpha.3`). Each group is its own commit, so `git log --oneline 841f76d3c5..main` is the full list.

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

Known deviation: `pnpm run verify-translation-pairing` fails in this fork on five upstream pairs (`docs/user/guide/index`, `docs/user/guide/providers`, `docs/user/develop/basic/index`, `docs/user/develop/basic/publish`, one agent note), because their Chinese copies link to the removed `README.zh.md`. The check passes on pristine upstream. Fix options: restore `README.zh.md` or re-point those links.

## Left as upstream on purpose

- Package scope `@deepseek-ai/*`, command `dsh`, variables `DSH_*`, build profile names. Renaming them would touch thousands of files and make every sync a conflict.
- The hero headline "Into the Unknown" (about ten upstream end-to-end tests assert it).
- `README.md` and docs inside `packages/*` that describe upstream telemetry defaults (they carry translation-pairing records).
- DeepSeek as a model provider, the DeepSeek sign-in and the "Get started" dialog.
- `.github/workflows`, Desktop app and Desktop auto-update.
