# NOTICE

mess-harness is a fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), commit `841f76d3c51966375ebed9b25512ebce4ac02079` (tag `dsh-v0.2.3-alpha.3`), MIT licence, Copyright (c) 2026 DeepSeek. The upstream licence text is kept unchanged in [LICENSE](LICENSE) with one added line for this fork's changes. Upstream's third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

mess-harness is not affiliated with, endorsed by or sponsored by DeepSeek. "DeepSeek Harness" is a registered trademark of DeepSeek; it is used in this repository only to describe the project this fork is based on (upstream [BRAND_GUIDELINES.md](BRAND_GUIDELINES.md)).

## Added by this fork

| Material | Where | Licence and owner |
|---|---|---|
| IBM Plex Sans and IBM Plex Mono (latin and cyrillic subsets, woff2 from `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono` 5.3.0) | `packages/client/ui-theme/src/client/assets/ibm-plex/` | SIL Open Font License 1.1, Copyright IBM Corp. Text: `IBM-Plex-OFL.txt` in that folder |
| Colour values and type choices of the mess.systems brand tokens | `packages/client/ui-theme/src/styles/mess-theme.css` | [mess-systems/brand](https://github.com/mess-systems/brand) tokens, CC BY 4.0, "mess.systems, Pavel Evdokimov" |
| "m." mark (`MessMark`), favicons, app icons | `packages/client/ui-primitives/src/client/MessMark.tsx`, `apps/web/public/` | Mark and name "mess.systems" belong to Pavel Evdokimov, all rights reserved, not covered by the MIT licence. See [TRADEMARK.md](https://github.com/mess-systems/brand/blob/main/TRADEMARK.md). Forks of this repository must replace them |
| Changes to upstream files | see [docs/mess-harness/CHANGES.md](docs/mess-harness/CHANGES.md) | MIT, Copyright (c) 2026 Pavel Evdokimov |

The upstream whale artwork and animation atlas (`packages/client/ui-brand-official`, `packages/client/ui-chat/src/client/assets/running-whale@2x.png`) remain in the tree because they belong to upstream's `official` build profile. They are DeepSeek brand materials, are not used by default in mess-harness, and are not licensed for use as your own branding.
