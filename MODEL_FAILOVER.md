# NexusTavern — Model Failover (перебор дубликатов модели)

Данный документ описывает **проблему**, **принятое решение**, **модель данных**, **правила движка перебора** и **пошаговый план работ** с промежуточными живыми проверками.

Работы выполняются в строгом соответствии с **[PROJECT.md](./PROJECT.md)**: чистый модульный **React 19 + Vite + Node.js**, атомарный UI-Kit (`src/ui/`), Material You (M3), без костылей и без legacy-кода.

---

## 1. Описание проблемы

На одном прокси-подключении часто висит **много «дубликатов» одной и той же модели**: часть из них не работает, работает один. Сейчас приложение выбирает **ровно одну** модель и шлёт запросы только в неё: если воркер-пул лёг, пользователь получает ошибку и вынужден вручную переключать модель.

**Что требуется:**

1. Включить тумблер в подключениях и **по очереди** отправлять запрос на все варианты модели, пока один не ответит или пока не кончатся варианты.
2. Когда какой-то вариант ответил — **запомнить его** и слать запросы именно ему, пока снова не будет ошибки.
3. Перебирать только при ошибках **недоступности**, а не при некорректном запросе пользователя (кривой промпт, отказ модели, остановка пользователем — не повод менять провайдера).

### 1.1. Что реально лежит в пользовательской базе

Замер по `data/default-user/.nexustavern/api-hub.json`:

| Подключение | Режим | Моделей | Как выглядят дубликаты |
|---|---|---|---|
| `pestcore.org` | `direct` | 251 | Воркер-пул зашит в суффикс `id` |
| `vip.jewproxy.tech` | `rp_proxy` | 309 | Одна модель на разных роутах (`anthropic`, `gcp/claude`, `aws/claude`) |

Пример суффиксных дубликатов на `pestcore.org` — `deepseek-v4-flash` в шести вариантах:

```
deepseek-v4-flash-rumble
deepseek-v4-flash-kermis
deepseek-v4-flash-blurred
deepseek-v4-flash-necromantie
deepseek-v4-flash-0731-rumble
deepseek-v4-flash-0731-kermis
```

Распределение пулов по всему каталогу: `gabber` 59, `rumble` 51, `europapa` 36, `energy` 13, `prg` 13, `primary` 11, `kick` 11, `ryzz` 8, `blurred` 8, `hekserij` 8, `salf` 7, `fantasm` 6, `lekker` 6, `kermis` / `necromantie` / `trick` / `rooler` по 2, `szn` 3.

На `vip.jewproxy.tech` та же модель встречается как `antigravity-preview-*` на `google-ai` и как `gcp/claude::<model>` на роуте `gcp/claude`.

**Вывод:** «одинаковость» моделей в этих каталогах **не выводится надёжно из имени**. Суффикс пула и префикс роута — это соглашение конкретного прокси, а не стандарт. Любая эвристика ошибётся на чужом прокси и будет молча слать запросы не туда.

---

## 2. Принятое решение

**Явные группы, которыми управляет пользователь.** Никакой автогруппировки: пользователь сам отмечает, какие модели считать вариантами одной, и это сохраняется в конфигурации.

Почему так:

- предсказуемость: приложение никогда не «додумывает» за пользователя;
- работает на любом прокси с любым соглашением об именах;
- порядок перебора задаёт пользователь (порядок чипов в группе);
- ошибка конфигурации видна сразу в UI, а не проявляется через двадцать сообщений.

**Размещение:** третья панель **Groups** внутри `ConnectionModelPicker` (рядом с `Provider` и `Models`). Группы живут **внутри одного подключения** — модели принадлежат каталогу подключения, и перебирать варианты между разными прокси не требуется.

---

## 3. Модель данных

### 3.1. `api-hub.json` (версия 3)

```json
{
  "version": 3,
  "autoSwitchKeys": true,
  "modelFailover": { "enabled": false },
  "connections": [
    {
      "id": "conn_mx64czy9_mdqi",
      "name": "pestcore.org",
      "modelGroups": [
        {
          "id": "grp_mxfz1q6v_hohk",
          "label": "DeepSeek V4 Flash",
          "members": [
            "deepseek-v4-flash-rumble",
            "deepseek-v4-flash-kermis",
            "deepseek-v4-flash-blurred"
          ],
          "preferredMemberId": "deepseek-v4-flash-rumble"
        }
      ]
    }
  ]
}
```

| Поле | Смысл |
|---|---|
| `modelFailover.enabled` | Глобальный тумблер перебора (рядом с `autoSwitchKeys`) |
| `modelGroups[]` | Явные группы моделей одного подключения |
| `members` | Варианты одной модели; **порядок = порядок перебора**. Один участник — валидная папка |
| `preferredMemberId` | Тот, кто ответил последним; запросы идут сначала ему |
| `connections[].activeModelGroupId` | Выбранная папка. Пусто = выбрана одна модель |

**Тумблера на папке нет.** Группа — это цель генерации, а не настройка: она подключается кликом по папке. Раньше в записи было поле `enabled`, но без переключателя в UI его нельзя было вернуть в `true`, поэтому поле удалено из ядра и стора; легаси-значение `enabled: false` при чтении отбрасывается, и папка остаётся рабочей.

**Почему `activeModelGroupId` лежит в подключении, а не в корне файла:** модель принадлежит каталогу подключения, поэтому и выбор папки живёт рядом с ним. При переключении подключения выбор не «протекает» на чужой прокси.

**Как выбор папки сосуществует с `activeModelId`:** выбор папки не отменяет одиночную модель. Все существующие потребители (синхронизация `settings.json` ST, компиляция промпта, `resolveActiveGenerationTarget`) читают ровно один `activeModelId`, поэтому `selectActiveHubModelGroup` записывает в него **ведущего участника** группы по её же порядку попыток (`preferredMemberId`, иначе первый объявленный). `activeModelGroupId` — это то, что говорит движку перебора обходить всю папку. Состояние дополнительно отдаёт развёрнутый `activeModelGroup` для плашки в сендформе.

**Инварианты выбора:**

- клик по конкретной модели внутри папки = выбрать **только её**: `activeModelGroupId` сбрасывается, перебор выключается до повторного клика по папке;
- удаление выбранной папки сбрасывает указатель (модель остаётся выбранной);
- правка состава выбранной папки, убирающая ведущую модель, переносит ведущего на следующего участника, а не оставляет `activeModelId` вне группы;
- указатель на несуществующую группу при чтении файла отбрасывается (`resolveActiveModelGroupId`).

**Совместимость:** старые файлы (`version: 2`) читаются как раньше — `normalizeStoredConnection` добавляет `modelGroups: []`, `modelFailover` получает `{ enabled: false }`, `activeModelGroupId` — пустую строку. Формат SillyTavern не затрагивается: всё живёт в `.nexustavern/api-hub.json`.

### 3.2. Правила нормализации (`src/core/api-hub/modelGroups.js`)

- В группе **минимум 1 модель**: папка создаётся из одной модели и растёт, когда в неё отправляют следующую.
- **Одна модель — одна группа** (иначе порядок попыток неоднозначен).
- `members` дедуплицируются с сохранением порядка пользователя.
- `preferredMemberId` вне `members` отбрасывается (устаревшее значение не доверяем).
- Порядок попыток: `preferredMemberId` первым, остальные — в порядке объявления.
- Лимиты: 100 групп на подключение, 50 моделей в группе, 80 символов в названии.
- При чтении стора группы **не чистятся** по каталогу (иначе пропавшая на время модель молча ломала бы группу); проверка по живому каталогу выполняется только при создании/изменении группы.

---

## 4. API

| Метод | Путь | Назначение |
|---|---|---|
| `PATCH` | `/api/hub/settings` | `{ autoSwitchKeys }` и/или `{ modelFailover: { enabled } }` |
| `POST` | `/api/hub/select` | `{ connectionId, modelId }` — одна модель; `{ connectionId, groupId }` — вся папка |
| `POST` | `/api/hub/connections/:id/groups` | Создать группу `{ label, members }` |
| `PATCH` | `/api/hub/connections/:id/groups/:groupId` | `{ label }`, `{ members }` |
| `DELETE` | `/api/hub/connections/:id/groups/:groupId` | Удалить группу |

Все мутации возвращают полное санитизированное состояние хаба (`{ ok: true, ...state }`), как остальные ручки модуля.

---

## 5. UI

### 5.1. Тумблер в панели Connections

`IconToggleButton` (`variant="ghost"`, иконка `shuffle`) рядом с существующим `Auto Switch Keys`.

Тултип: `Model Failover: On · Retry the same model on other providers in its group until one responds`.

### 5.2. Группы прямо в списке Models

Отдельного меню групп больше нет: группа — это папка в списке моделей, а назначение модели в группу живёт в строке модели.

- **Секция Groups** вверху панели Models (над ★ Starred). Строка-группа: `layers`, название, `Badge` количества участников, `KebabMenu` → Rename / Delete. **Тумблера на группе нет.**
- **Клик по группе** делает её целью генерации (`POST /api/hub/select { groupId }`) и закрывает список. Никакого отдельного окна для группы не открывается.
- **Клик по участнику** внутри группы выбирает только эту модель (`activeModelGroupId` сбрасывается).
- **Сгруппированная модель показывается один раз** — внутри своей группы. Если она помечена звездой, дополнительно остаётся строкой в ★ Starred (выбор звезды = выбор одной модели).
- **Вкладка `Groups`** между `All` и `Starred` показывает только группы. На вкладке `All` группы идут выше ★ Starred; на вкладках семейства/маршрута/`Starred` их нет — они противоречили бы только что выбранному фильтру.
- **Поиск:** группа остаётся в списке, если совпало её название (тогда видны все её участники) или кто-то из участников (тогда виден только совпавший ряд).
- **Иконка `layers` в строке модели** открывает панель `assign` из двух шагов: «Send to an existing group» (клик по группе — модель улетает туда, панель возвращается к списку) или «Or create a new group» (ввод названия → модель улетает в новую группу).
- **Одна модель — одна группа**: модель, уже состоящая в группе, показывает это вместо выбора.
- **Плашка сендформы** при выбранной группе показывает `proxy | 🗂 {название группы}` вместо имени одной модели.

**Терминология и маркер выбора.** В API hub группа везде называется *group*, иконка — `layers` (папок в этом списке нет). Текст `Click to use · retries until one responds` живёт в `HelpTooltip` (кружок `?`) рядом с заголовком `Groups on {proxy}`. И модель, и группа помечаются общим атомом UI-кита `SelectionIndicator` — кружком с галочкой; слот индикатора стоит в строке всегда, поэтому выбор не сдвигает название. Между секциями списка — `Divider` из кита с боковыми отступами.

Компоненты — переиспользуемые элементы UI-кита: `src/ui/molecules/ModelGroupFolder/`, `src/ui/molecules/ModelGroupAssign/` и `src/ui/atoms/SelectionIndicator/` (зарегистрированы в `src/ui/index.js`), строка-группа построена на существующем `CollapsibleTreeGroup`.

---

## 6. Правила движка перебора

Ключевые ограничения (согласованы до реализации):

1. **Очередь попыток:** `[preferredMemberId, ...остальные члены группы]` для включённой группы при включённом `modelFailover`.
2. **Успех** → сохраняем `preferredMemberId`; событие в консоль и клиенту.
3. **Перебираем только при недоступности:** `proxy_down` (5xx, DNS, таймаут, `httpStatus 0`) и `rate_limit` (429) — через существующий `classifyKeyFailure` в `apiHubProviders.js`.
4. **Никогда не перебираем** при `request_error` (кривой запрос, 400), при отказе модели (`refusalDetected` / Refusal Catcher) и при остановке пользователем (`AbortError`).
5. **Только до первого токена.** Если стрим уже отдал текст и упал — это обычная ошибка, как сейчас; иначе в UI склеятся два разных ответа. Событие `start` в `executeSingleTargetAttempt` отправляется **после** успешного открытия апстрим-стрима, поэтому «до первого токена» — проверяемое условие (`generatedText === ''`).
6. **Один `requestId`** на всю цепочку попыток, чтобы клиент не увидел ложное завершение.
7. **Сброс пузыря клиента** между попытками — по образцу существующего `fallback_reset` из Refusal Catcher (если `start` уже был отправлен, но текста нет).
8. **Промпт компилируется на каждый вариант** (`compileChatPrompt` с `targetModel` варианта), как уже сделано для резервной цели Refusal Catcher: от модели зависят токенизация и бюджет контекста.

---

## 7. Шаги работ

### Шаг 1 — Данные, API и тумблер (выполнено)

- [x] `src/core/api-hub/modelGroups.js` — изоморфное ядро групп и `normalizeModelFailover`.
- [x] `api-hub.json` → `version: 3`, поля `modelFailover` и `connections[].modelGroups`.
- [x] Стор: `createHubModelGroup`, `updateHubModelGroup`, `deleteHubModelGroup`, `rememberModelGroupPreferredMember`; `updateApiHubSettings` принимает `modelFailover`.
- [x] Роуты `/api/hub/connections/:id/groups[/:groupId]`; обёртки в `src/core/api/apiHubApi.js`; обработчики в `useApiHubWorkspace.js`.
- [x] Тумблер **Model Failover** в `ConnectionModelPicker`.
- [x] `tests/modelGroups.test.js` — 8 кейсов (порядок, лимиты, «одна модель — одна группа», устаревший `preferredMemberId`, валидация, дефолты).

**Проверено:** `npm run lint` (0), `npm test` (706 pass), `npm run build` (ok), живой прогон API на реальном `api-hub.json`:

```
CREATED: {"id":"grp_...","label":"DeepSeek V4 Flash","members":[...3],...}
TOGGLED: False
SINGLE-MEMBER REJECTED: "Pick at least 2 models — a group with one member has nothing to fail over to."
AFTER DELETE: 0
```

### Шаг 2 — Панель Groups в пикере (историческая запись, **заменено** в Шаге 2b)

> Панель и `ModelGroupManager` удалены в Шаге 2b.2. Шаг сохранён как история решения: он объясняет, почему CRUD групп и `runGroupAction` появились раньше выбора папки.

- [x] `src/ui/molecules/ModelGroupManager/` (`ModelGroupManager.jsx` + `.css`), экспорт из `src/ui/index.js` — **удалено** в 2b.2.
- [x] Третья панель `groups` в `ConnectionModelPicker`: кнопка в шапке Models, портал, bottom sheet на мобиле — **удалено** в 2b.2.
- [x] Проброс пропсов `modelFailover`, `onCreateModelGroup` / `onUpdateModelGroup` / `onDeleteModelGroup` через `AppShell` → `ChatViewport` → `ChatComposer`.
- [x] Ошибки панели групп не глотаются: отдельный `runGroupAction` (иначе форма создания закрывалась бы как при успехе) — сохранено, теперь им пользуются папка и панель `assign`.
- [x] Поправлен существующий страж-тест порядка кнопок в шапке пикера (между тогглом ключей и `Add` появился второй тоггл); смысл проверки сохранён.

### Шаг 2b — Выбор папки прямо в окне выбора модели (выполнено)

Отдельное меню групп убирается: папка назначается из строки модели, а выбранная папка становится целью наравне с одной моделью.

**Шаг 2b.1 — Данные и API выбора папки (выполнено)**

- [x] `connections[].activeModelGroupId` + `resolveActiveModelGroupId` (изоморфное ядро, указатель на удалённую группу отбрасывается).
- [x] `selectActiveHubModelGroup` в сторе: ведущий участник пишется в `activeModelId`, папка — в `activeModelGroupId`.
- [x] `selectActiveHubModel` сбрасывает `activeModelGroupId` (выбор одной модели отменяет папку).
- [x] `updateHubModelGroup` переносит ведущего при правке состава; `deleteHubModelGroup` снимает указатель.
- [x] `POST /api/hub/select` принимает `groupId`; состояние отдаёт `activeModelGroupId` и развёрнутый `activeModelGroup`.
- [x] Обёртка `selectApiHubModelGroup` в `apiHubApi.js`, обработчик `handleSelectHubModelGroup` в `useApiHubWorkspace.js`.
- [x] `tests/modelGroups.test.js` — +2 кейса (указатель живёт только вместе с группой; чтение файла отбрасывает устаревший указатель).

**Проверено:** `npm run lint` (0), `npm test` (708 pass), живой прогон на реальном `api-hub.json` (все утверждения `true`, файлы восстановлены побайтово):

```
pointerSet, groupLabelResolved, connectionPointerSet, leadIsFirstMember   → true
pointerCleared, groupResolvedToNull, modelIsPicked (клик по модели)      → true
leadIsPreferred (preferredMemberId ведёт папку)                          → true
leadStillInsideGroup, pointerKept (правка состава)                       → true
pointerCleared после удаления, persistedPointerEmpty                     → true
unknownGroupError: "Model group not found"
```

**Шаг 2b.2 — UI-кит и пикер (выполнено)**

- [x] `CollapsibleTreeGroup`: необязательные `selected` / `onSelect` / `selectTooltip` / `titleSlot` / `controlsDisabled`. Без `onSelect` поведение прежнее (шапка только раскрывает) — `JournalHubView` и `LegacyBranchBackups` не затронуты.
- [x] `src/ui/molecules/ModelGroupFolder/` — строка-папка группы на базе `CollapsibleTreeGroup`: chevron, `folder`, `Badge` количества, `Switch`, `KebabMenu` → Rename / Delete, инлайн-переименование.
- [x] `src/ui/molecules/ModelGroupAssign/` — панель `assign`: «Add to an existing group» + «Or create a new group» с уже выбранной моделью.
- [x] Пикер: секция **Groups** вверху списка Models, над ★ Starred. Клик по папке = выбрать всю группу, клик по участнику = выбрать только его.
- [x] Сгруппированные модели убраны из плоского списка; помеченные звездой участники дополнительно остаются в ★ Starred (выбор звезды = выбор одной модели).
- [x] Иконка-действие `layers` в строке модели открывает панель `assign`.
- [x] Локальный `ModelRow` в пикере вместо трёх копий разметки (starred / regular / member).
- [x] Отдельная панель Groups, кнопка **Groups** в шапке Models и `ModelGroupManager` удалены — их логика переехала в новые компоненты.
- [x] `tests/connectionModelPicker.test.js` — +4 кейса (папка как цель, участники только внутри папки, панель `assign`, отсутствие `ModelGroupManager`).

**Проверено:** `npm run lint` (0), `npm test` (712 pass), `npm run build` (ok), прогон стора на реальном `api-hub.json` (файл восстановлен побайтово):

```
groupIdSet, leadIsFirstMember, renamed, deleted, pointerCleared → true
```


### Шаг 2c — Одношаговое создание папки и вкладка Folders (выполнено)

Флоу сокращён до минимума шагов по требованию владельца: `layers` → «в существующую папку» или «создать новую».

- [x] `MIN_MODEL_GROUP_MEMBERS` = **1**: папка создаётся сразу из одной модели и растёт добавлением следующих.
- [x] `ModelGroupAssign` переписан: список существующих папок + одно поле имени для новой. Убраны чипы порядка, поиск кандидатов и выбор участников — второго шага больше нет.
- [x] `ModelGroupFolder` больше не принимает `onToggleEnabled` / `enableTooltip` / `pinnedLabel`; тумблер убран.
- [x] `enabled` удалён из ядра группы и из стора (`createHubModelGroup`, `updateHubModelGroup`); легаси-значение отбрасывается при чтении.
- [x] Пикер: вкладка `Folders` между `All` и `Starred`, секция папок над ★ Starred, поиск по названию папки и по участникам.
- [x] Плашка сендформы: `layers` + название активной папки вместо имени участника.
- [x] `tests/modelGroups.test.js` — кейсы минимума 1, отсутствия `enabled`, валидации пустой папки.
- [x] `tests/connectionModelPicker.test.js` — +3 кейса (вкладка Folders, поиск по папке, плашка с `layers`), обновлён кейс панели `assign`.

**Проверено:** `npm run lint` (0), `npm test` (715 pass), `npm run build` (ok), живой прогон стора на реальном `api-hub.json` (файл восстановлен побайтово, хеш совпал):

```
created single-member folder (no `enabled` field) → true
grown to 2 members                               → true
folder selected, lead model = first member        → true
deleted, pointer cleared                         → true
```

### Шаг 3 — Движок перебора (не начат)

- [ ] `server/services/llmStreamer.js`: цепочка попыток внутри `streamChatGeneration` (сейчас там один `primaryTarget` + ветка Refusal Catcher).
- [ ] `server/services/apiHubStore.js`: выбор группы активной модели и `rememberModelGroupPreferredMember` на успехе.
- [ ] Разделение «перебираемая» / «неперебираемая» ошибка на базе `classifyKeyFailure` (без дублирования правил).
- [ ] Сброс состояния клиента между попытками (`model_failover_reset` по образцу `fallback_reset`).
- [ ] Логи консоли: попытка, причина отказа, закреплённый вариант.
- [ ] Unit-тесты: порядок очереди, отказ при `request_error`, запрет ретрая после первого токена, сохранение `preferredMemberId`.

**Живая проверка:** в группе из 3 вариантов два нерабочих → запрос уходит на третий и закрепляется; повторный запрос идёт сразу на закреплённый.

### Шаг 4 — Полировка и документация (не начат)

- [ ] Индикация закреплённого варианта в панели Models (бейдж группы у модели).
- [ ] Обновление `PROJECT.md` (раздел про API Hub) и `README.md` при необходимости.
- [ ] Финальный прогон `npm run lint`, `npm test`, `npm run build`.

---

## 8. Границы и риски

| Риск | Как учтено |
|---|---|
| Лишние платные запросы при переборе | Перебор только при недоступности и только до первого токена; порядок задаёт пользователь |
| Задержка первого токена | Закрепление ответившего варианта: дальше перебора нет, пока он не сломается |
| Склейка двух ответов в UI | Ретрай запрещён после появления текста |
| Модель исчезла из каталога прокси | Группа не чистится при чтении; проверка каталога — только при создании/изменении |
| Конфликт групп | «Одна модель — одна группа» проверяется и в ядре, и в сторе |
| Молчаливая ошибка конфигурации | Панель показывает ошибки инлайн, форма не закрывается при сбое |

---

## 9. Файлы

**Новые**

- `src/core/api-hub/modelGroups.js`
- `src/ui/molecules/ModelGroupFolder/ModelGroupFolder.jsx`
- `src/ui/molecules/ModelGroupFolder/ModelGroupFolder.css`
- `src/ui/molecules/ModelGroupAssign/ModelGroupAssign.jsx`
- `src/ui/molecules/ModelGroupAssign/ModelGroupAssign.css`
- `tests/modelGroups.test.js`
- `MODEL_FAILOVER.md` (этот документ)

**Изменённые**

- `server/services/apiHubStore.js` — версия 3, `modelFailover`, `modelGroups`, CRUD групп
- `server/routes/apiHub.js` — роуты групп
- `src/core/api/apiHubApi.js` — клиентские обёртки
- `src/features/api-hub/useApiHubWorkspace.js` — обработчики групп
- `src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.jsx` — тумблер, секция Groups, локальный `ModelRow`, панель `assign`
- `src/ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx` — выбор группы как цели (`selected` / `onSelect`)
- `src/ui/index.js` — экспорт `ModelGroupFolder`, `ModelGroupAssign`
- `src/app/AppShell/CenterWorkspaceSheets.jsx`, `src/app/AppShell/MobileCompactStage.jsx`
- `src/features/chat/ChatViewport.jsx`, `src/features/chat/ChatComposer.jsx`
- `tests/connectionModelPicker.test.js` — страж порядка кнопок в шапке + кейсы папок и панели `assign`
