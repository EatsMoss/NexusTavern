# H5 — измеренная производительность и локальная приёмка

Дата: **27.12.2026**. Приложение **0.6.0-beta**, Node.js **24.24.0**.
Это отчёт конкретного Windows ПК, не обещание скорости всех устройств. Исторический
`OPTIMIZATION.md` не подтверждает текущие FPS, энергопотребление или внешний доступ.

## Условия и воспроизведение

- Windows 11 Pro `10.0.26300`, **AMD Ryzen 9 9900X**, 12 ядер / 24 потока.
- Production Vite/React build и headless Chromium; без снимков/видео/trace.
- Build: статический import closure начального JS, его дедуплицированный CSS;
  gzip/Brotli отдельно на каждый ресурс. Реальный standalone gzip проверен HTTP;
  Brotli — только offline-сравнение, сервер не заявляет Brotli.
- Browser: **800 synthetic JSON карточек, 0 чатов**. Desktop `1600×1000`, loopback;
  mobile emulation `390×844`, 4× CPU throttle, 200 000 байт/с и 80 мс latency.
  Reduced motion, внешние Google fonts заблокированы. По 3 cold/reload пары в каждом
  профиле; fresh context затем reload. Ready — настоящий shell и исчезновение splash.
- Backend: **800 карточек, 3 001 чат**, включая JSONL **10 000 сообщений, около 41,8 МБ**.
  По 3 новых процесса before/after в чередующемся порядке; по 5 cold/warm parser и
  chat-window samples на процесс. `--expose-gc`, GC перед sample вне timed section;
  event loop sampling 10 мс. Cold = application cache, **OS file cache не сбрасывается**.
- При timed-профилях другие H5 CPU-intensive проверки не выполнялись параллельно.
  Фоновая работа самого ПК и браузера не полностью детерминирована. Все таблицы —
  медианы; один короткий idle sample не означает универсального «0 CPU».
- `npm run profile:build`, `npm run profile:backend`, `npm run profile:browser`;
  подробнее [инструкции инструментов](../tools/workspace-benchmark/README.md).
  Synthetic `mkdtemp` очищаются только по собственному PID marker. Owner library,
  секреты, AI provider и внешний туннель не используются. Reports — в игнорируемом
  `test-results/`; подробные H5 baseline/logs сохраняются приватно вне проекта.

## Стартовые ресурсы: одинаковая production сборка

Размеры в байтах; округлённые проценты для сравнения.

| Ресурс | До H5 | После H5 | Изменение |
| --- | ---: | ---: | ---: |
| JS raw | 1 932 813 | 1 703 367 | −11,9% |
| JS gzip | 617 173 | 542 621 | −12,1% |
| JS Brotli offline | 523 656 | 444 920 | −15,0% |
| CSS raw | 549 428 | 454 060 | −17,4% |
| CSS gzip | 80 399 | 64 012 | −20,4% |
| CSS Brotli offline | 65 168 | 48 306 | −25,9% |
| Реальный browser transfer JS+CSS, cold | 702 406 | 609 137 | −13,3% |

Удалены общие принудительные chunks по каталогам `ui-atoms`, `ui-molecules`,
`feature-characters`, `feature-chat` и общий `vendor-utils`; React остаётся отдельным
переиспользуемым vendor chunk. Rollup сохраняет фактические dynamic boundaries;
автоматического дробления всех файлов/чанков и массовой замены barrel imports нет.
Закрытые YAML/gradient/prompt/intro/advanced editors, emoji catalog и sandbox больше
не входят в initial closure. Remote-access/crop overlays загружаются при первом
использовании и затем остаются mounted для прежнего состояния и exit animation.
Постоянный тест выполняет настоящую production bundle generation, проверяя, что
эти модули **есть** в отложенных чанках, но **нет** в initial JS/CSS.

Остаётся предупреждение Vite о крупном initial chunk >500 КБ: это не ошибка и не
скрыто повышенным лимитом. Дальнейшее дробление требует нового профиля, а не
искусственного разбиения ради отсутствия предупреждения.

## Browser: ready, memory и idle

| Профиль | Cold ready до → после | Warm ready до → после |
| --- | ---: | ---: |
| Desktop | 522 → 546 мс | 512 → 462 мс |
| Mobile emulation | 5 144 → 4 690 мс | 1 284 → 1 249 мс |

Подтверждённый выигрыш mobile cold около **8,8%**. Desktop cold не улучшился
(+24 мс, около 4,6%); тёплые timings шумные. Не утверждается ускорение каждого старта.
Warm JS/CSS transfer = 0 в обеих сериях благодаря browser cache.

| Профиль/sample | JS heap до → после | Task time за 1 с idle до → после |
| --- | ---: | ---: |
| Desktop cold | 11,87 → 12,00 МБ | 78,6 → 77,9 мс |
| Desktop warm | 17,20 → 16,10 МБ | 55,7 → 57,3 мс |
| Mobile cold | 11,70 → 11,08 МБ | 151,3 → 147,9 мс |
| Mobile warm | 18,78 → 18,04 МБ | 149,0 → 132,4 мс |

Не добавлены фоновые observers/pollers; небольшая desktop idle разница не является
доказанным ростом постоянной нагрузки. Мобильный throttle увеличивает task time;
это не измерение ватт или FPS. Сохранены реальные gallery/settings/sandbox и два
open/close remote-access цикла, без provider/tunnel действий и chunk errors.

## Backend hot path

| Метрика | До | После |
| --- | ---: | ---: |
| Explicit server startup после imports | 660,5 мс | 671,9 мс |
| Cold library index, 800 карточек | 21,8 мс | 20,5 мс |
| Warm library index | 20,9 мс | 21,1 мс |
| Cold JSONL read, 10 000 сообщений | 87,0 мс | 71,5 мс |
| Warm JSONL read, detached snapshot | 30,5 мс | 30,0 мс |
| Cold read sampled event-loop max | 91,7 мс | 73,6 мс |
| Real 20-message chat window | 78,4 мс | 78,4 мс |
| Idle server CPU за 1 с | 0 мс | 0 мс |
| Idle server heap после GC | 61,54 МБ | 61,55 МБ |
| Idle server RSS после GC | 301,52 МБ | 302,29 МБ |

Cold reader улучшился примерно на **17,8%**, sampled event-loop max — на **19,7%**.
Убрано повторное `JSON.parse` каждой строки между validation и reader. Generator
не удерживает второй массив разобранных сообщений; validator по-прежнему проверяет
все объекты без их накопления. Ошибки `409/STORED_DATA_INVALID`, физическая line,
BOM/CRLF/пустые строки, header semantics, неизвестные поля и detached cache остаются.

Синхронное чтение и structuredClone полного JSONL остаются: здесь не заявляется
неблокирующий streaming reader или ускорение всего `getChatWindow`. Индекс уже
быстрый, поэтому его ownership/кэши, workers, виртуализация и observers не переписаны.
Startup и warm index не показывают подтверждённого выигрыша; память и idle стабильны
в этих условиях, но не являются абсолютным пределом RAM приложения.

## Проверки и границы приёмки

- Чистая disposable copy: `npm ci --no-audit --no-fund`, **262 пакета**, exit 0;
  Node **1358/1358**, 56 suites, fail/cancelled/skipped/todo = 0;
  **12/12 Chromium**, lint errors/warnings = 0 и production build.
- Production profile: **12 cold/warm navigation samples**, gallery/settings/sandbox
  и remote-access open/close/reopen. Production standalone smoke: shell/JS/CSS,
  actual gzip decode, version/status/no-referrer, `404`, parser `400`, card facade,
  подтверждённая запись сообщения/неизвестные поля, shutdown и port reuse.
- Новые regressions: single-pass parsing, safe corruption diagnostics, cache/header
  semantics, версия и production lazy import graph. Форматы/публичные workspace
  контракты H4 не меняются. Lockfile меняет только версию корневого приложения.
- Передача в owner проверяется отдельными lint/test/build/browser/smoke и SHA-256
  source/dist/data manifest. Рабочие данные не восстанавливаются из старого baseline;
  runtime изменения до остановки сохраняются. Приватные rollback/evidence не публикуются.
- **Ручная проверка владельца после H5, 27.12.2026:** на Windows приложение
  запускается и работает, ответы приходят. Это подтверждение базового рабочего
  сценария на ПК, не проверка каждого UI-сценария или измерение производительности.
- **Не проверено:** физический телефон, LAN через другое устройство, внешний туннель,
  hosted Windows/Ubuntu CI, Linux/macOS runtime, полная визуальная матрица UI, GPU/power/FPS.
  Mobile emulation и успешные Windows tests не закрывают эти проверки H1/приёмки.
  Linux/macOS, телефон, FPS и энергопотребление пока недоступны владельцу для проверки;
  это ограничения приёмки, а не обнаруженные неисправности.

H5 закрывает локально доступные implementation/measurement/documentation работы,
а не объявляет все недоступные устройства принятыми. Запуск остаётся прежним:
`start.bat` или `npm run build` → `npm start` на одном писателе и выбранном data root.