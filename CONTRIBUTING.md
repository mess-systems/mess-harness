# Contributing

English | [Русский](#русский)

mess-harness is a fork of DeepSeek Harness. Upstream does not accept external pull requests and asks for feedback in its [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).

- A bug or idea about code that is the same as upstream (agent loop, plugins, tools): report it to upstream. Mention the commit you saw it on.
- A bug or idea about what this fork changes (telemetry defaults, mess.systems look, docs in `docs/mess-harness/`): open an issue in this repository.
- Before you send a pull request, open an issue and describe the change. Keep fork changes small and in separate commits, so that [syncing with upstream](docs/mess-harness/UPSTREAM-SYNC.md) stays cheap.
- Never add a collector URL, hostname, address or credential of a private environment to this repository. Use placeholders such as `https://collector.example/v1/logs`.

## Русский

mess-harness: форк DeepSeek Harness. Upstream не принимает внешние pull request и просит писать в [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).

- Ошибка или идея в коде, который совпадает с upstream (цикл агента, плагины, инструменты): сообщайте upstream, укажите коммит.
- Ошибка или идея в том, что меняет форк (умолчания телеметрии, оформление mess.systems, документы в `docs/mess-harness/`): откройте issue в этом репозитории.
- Перед pull request откройте issue и опишите изменение. Изменения форка держите небольшими и в отдельных коммитах, чтобы [синхронизация с upstream](docs/mess-harness/UPSTREAM-SYNC.md) оставалась дешёвой.
- Не добавляйте в репозиторий адреса коллекторов, имена хостов, IP и учётные данные приватных сред. Используйте заглушки вроде `https://collector.example/v1/logs`.
