# mess-harness

[English](README.md) | Русский

mess-harness: форк [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`), открытого agent harness от DeepSeek AI, адаптированный под [mess.systems](https://mess.systems): фирменный стиль mess.systems и телеметрия, которая выключена, пока вы сами её не включите.

Это форк, а не переписанный проект. Агентный рантайм, плагинная архитектура ([Cordis](https://github.com/cordiverse/cordis)) и почти весь код принадлежат upstream. Форк нужен, чтобы держать небольшой проверяемый набор изменений (см. [чем отличается от upstream](#чем-отличается-от-upstream)) поверх закреплённого коммита upstream.

mess-harness не связан с DeepSeek, не одобрен и не спонсируется ею. «DeepSeek Harness» является зарегистрированным товарным знаком DeepSeek. Название здесь используется только затем, чтобы сказать, на чём основан проект, как это разрешают [правила использования бренда](BRAND_GUIDELINES.md) upstream.

## Статус

Превью для разработчиков, как и линия upstream, за которой он следует (`dsh-v0.2.3-alpha.3`, коммит `841f76d3c51966375ebed9b25512ebce4ac02079`). Возможны несовместимые изменения. Перед запуском агента прочитайте [SAFETY.md](SAFETY.md): он выполняет код и команды, сгенерированные моделью.

## Запуск

Нужны Node.js `^24.22.3 || >=26.13.1` и pnpm.

### Запуск из исходников

```sh
git clone https://github.com/mess-systems/mess-harness.git
cd mess-harness
pnpm install
pnpm run build
pnpm dsh web
```

Внутренние имена сохранены как в upstream, чтобы изменения upstream сливались без массового переименования: команда `dsh`, переменные окружения `DSH_*`, пакеты `@deepseek-ai/dsh-*`. Команда `npx @deepseek-ai/dsh` запускает не mess-harness, а пакет upstream.

## Чем отличается от upstream

| Область | Upstream | mess-harness |
|---|---|---|
| Телеметрия сессий (`session-telemetry-otel`) | Подключена по умолчанию, встроенный коллектор на хосте DeepSeek. Отправляет начало сессии после явного отзыва пользователя | Строка выключена, пока `DSH_TELEMETRY_OTLP_URL` не указывает на ваш коллектор. Встроенного адреса нет |
| Продуктовая аналитика Desktop | Включена по умолчанию в Desktop, встроенный коллектор, без пользовательского переключателя | Нужны профиль Desktop и явный `DSH_PRODUCT_ANALYTICS_OTLP_URL`. У экспортёра нет адреса по умолчанию |
| Внешний вид | Цвета DeepSeek, логотип-кит, Montserrat | Палитра mess.systems, знак «m.», IBM Plex Sans и Mono (встроены, запросов за шрифтами нет) |
| Видимые названия | «DSH Local Build», иконки и манифест DeepSeek | «mess-harness», иконки и манифест mess.systems |
| Уведомление при первом запуске | Текст upstream | Сообщает, что это форк, что телеметрия выключена и что DeepSeek проект не одобряла |

Полный список с файлами: [docs/mess-harness/CHANGES.md](docs/mess-harness/CHANGES.md). Аудит телеметрии и исходящих вызовов: [docs/mess-harness/TELEMETRY-AUDIT.md](docs/mess-harness/TELEMETRY-AUDIT.md). Как забирать обновления upstream: [docs/mess-harness/UPSTREAM-SYNC.md](docs/mess-harness/UPSTREAM-SYNC.md).

Что не менялось: среди провайдеров моделей остаётся DeepSeek (ваш API-ключ, прямые вызовы выбранного провайдера), вход через аккаунт DeepSeek доступен и используется, только если вы его запустите, канал автообновления Desktop upstream не тронут (сборки Desktop mess-harness не поставляет).

## Телеметрия

По умолчанию ничего не отправляется ни в DeepSeek, ни в mess.systems. Если у вас есть собственный OTLP/HTTP-коллектор и нужна отправка отзывов, задайте `DSH_TELEMETRY_OTLP_URL` с его адресом логов. Тогда действуют правила upstream: за пределы машины уходит только начало сессии после явного отзыва, а `DSH_TELEMETRY_DISABLED` по-прежнему выключает отправку. Все найденные исходящие вызовы описаны в [аудите](docs/mess-harness/TELEMETRY-AUDIT.md).

## Лицензия и атрибуция

- Код: [MIT](LICENSE). Уведомление upstream «Copyright (c) 2026 DeepSeek» сохранено; изменения mess-harness: Copyright (c) 2026 Pavel Evdokimov, та же лицензия.
- Лицензии сторонних зависимостей: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) (из upstream).
- Шрифты, токены бренда и знаки, добавленные форком: [NOTICE.md](NOTICE.md). Знак «m.» и имя «mess.systems» не подпадают под MIT, см. [репозиторий бренда](https://github.com/mess-systems/brand/blob/main/TRADEMARK.md).
- README upstream сохранён в истории git (закреплённый коммит указан в [UPSTREAM-SYNC.md](docs/mess-harness/UPSTREAM-SYNC.md)). Upstream не принимает внешние pull request; у форка свой [CONTRIBUTING.md](CONTRIBUTING.md).
