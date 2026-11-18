# NexusTavern — План Оптимизации под Mozilla Firefox и Тачпады Ноутбуков (Precision Touchpad & macOS Trackpad)

Данный документ фиксирует результаты технического аудита кодовой базы **NexusTavern** и пошаговый план устранения проблем совместимости, плавности жестов и визуальных расхождений у пользователей **Mozilla Firefox** (Gecko / WebRender) и ноутбуков с высокоточными тачпадами (**Windows Precision Touchpad** / **macOS Trackpad**).

Все работы выполняются в строгом соответствии с архитектурой и правилами из **[PROJECT.md](./PROJECT.md)**, **[OPTIMIZATION.md](./OPTIMIZATION.md)** и **[adaptation.md](./adaptation.md)**:
- Чистая модульная архитектура **React 19 + Vite**, атомарный UI-Kit (`src/ui/`) и переиспользуемые чистые утилиты в `src/core/` (покрытые unit-тестами `node:test`).
- Никаких костылей и UA-сниффинга там, где задача решается стандартными веб-спецификациями (`WheelEvent.deltaMode`, `ctrlKey` pinch-zoom, `overscroll-behavior`, CSS-стандарты).
- Строгое разбиение на изолированные шаги с **обязательной промежуточной живой проверкой** пользователем после каждого шага.

---

## 1. Сводная диагностика выявленных проблем

### 1.1. Тачпады ноутбуков (Windows Precision Touchpad / macOS Trackpad)
1. **Неконтролируемый («ракетный») зум и отсутствие двухпальцевого панорамирования в `TimelineTree`** (`src/ui/organisms/TimelineTree/TimelineTree.jsx`, `handleWheel`):
   - На каждое событие `wheel` применяется фиксированный множитель `1.12` / `1 / 1.12` без учёта амплитуды `deltaY`, `deltaX` и флага `ctrlKey`.
   - Тачпад генерирует 60–120 микро-событий в секунду (`deltaY = ±1..4px`) плюс инерционный хвост (~500–800 мс), из-за чего лёгкое касание мгновенно уносит камеру в `ZOOM_MIN` или `ZOOM_MAX`.
   - Двухпальцевый скролл на тачпаде без `ctrlKey` не панорамирует граф (`pan` по `deltaX` / `deltaY`), а щипок на тачпаде (`wheel` с `e.ctrlKey === true`) не отделён от обычного двухпальцевого скролла.
2. **Сверхрезкий зум портрета 2:3 в кроппере `ImageCropModal`** (`src/ui/organisms/ImageCropModal/ImageCropModal.jsx`, `onWheel`):
   - Фиксированный множитель `1.1` / `1 / 1.1` на каждый тик `wheel` без нормализации амплитуды `deltaY` мгновенно загоняет масштаб в упор на тачпаде.
3. **Случайный переход браузера «Назад / Вперёд» по истории при горизонтальных свайпах двумя пальцами** (`src/styles/base.css`, горизонтальные ленты и `TimelineTree`):
   - Отсутствие `overscroll-behavior-x: none` на корневых контейнерах `html, body` приводит к тому, что остаток горизонтальной инерции тачпада (на холсте `TimelineTree`, таблицах или горизонтальных фильтрах) выбрасывает пользователя со страницы приложения.
4. **Перехват вертикального скролла панели горизонтальными лентами `ChipScrollStrip`** (`src/ui/molecules/ChipScrollStrip/ChipScrollStrip.jsx`):
   - Принудительный перевод любого `deltaY` в `el.scrollLeft += e.deltaY` с `e.preventDefault()` блокирует вертикальную прокрутку боковой панели на ноутбуке, когда курсор случайно оказывается над переполненной лентой чипов, хотя тачпад нативно передаёт горизонтальный жест через `deltaX`.
5. **Ложный срыв автоскролла стриминга от субпиксельного шума и инерции тачпада** (`src/features/chat/ChatViewport.jsx`, `handleUserWheel`):
   - Условие `if (e.deltaY < 0) detachFromBottom()` срабатывает даже от паразитного дрожания `-0.3px .. -1px` при клике/горизонтальном свайпе на тачпаде, а затухающие инерционные `wheel`-события могут повторно сорвать привязку сразу после клика по кнопке `Scroll to latest message`.
6. **Случайная прокрутка чисел в сфокусированных `input[type="number"]` при скролле панели тачпадом** (`Input.jsx`, `Slider.jsx`, `ColorPickerPopover.jsx`):
   - Когда числовое поле остаётся в `:focus` и пользователь листает панель двумя пальцами, нативный `wheel` на `<input type="number">` стремительно меняет значение параметра вместо прокрутки панели.


### 1.2. Браузер Mozilla Firefox (Gecko / WebRender)
1. **Лишние и двойные нативные полосы прокрутки** (`src/features/chat/ChatViewport.css`, `src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css`):
   - В `src/styles/base.css` глобально задано `* { scrollbar-width: thin; }`.
   - Селекторы `.bb-chat-history__list` и `.bb-m3-tabs` скрывают скроллбар только через `::-webkit-scrollbar`, который игнорируется в Firefox. В результате в истории чатов в Firefox одновременно рисуются и нативный скроллбар, и кастомный `ScrollIndicator`, а под вкладками томов при субпиксельном переполнении появляется полоса прокрутки.
2. **Некорректная обработка `WheelEvent.deltaMode === 1` (`DOM_DELTA_LINE`)** (`ChipScrollStrip.jsx`, `TimelineTree.jsx`, `ImageCropModal.jsx`):
   - На Windows/Linux мышь в Firefox отдаёт `deltaMode = 1` и `deltaY = ±3` (строки вместо пикселей `±100` в Chromium). Из-за прямого сложения `scrollLeft += e.deltaY` лента чипов в Firefox сдвигается всего на `3px` за щелчок колеса (в ~33 раза медленнее нормы).
3. **Неполная стилизация `<Slider>` (`input[type="range"]`) под Gecko** (`src/ui/molecules/Slider/Slider.css`):
   - Состояния `:hover` и `[data-theme='light']` заданы только для `::-webkit-slider-thumb` и отсутствуют для `::-moz-range-thumb`; не сброшен базовый фон `::-moz-range-track`.
4. **Кнопки-спиннеры (`▲/▼`) в узких числовых инпутах `<Input type="number">`** (`src/ui/atoms/Input/Input.css`, `Slider.css`):
   - В базовом `.bb-m3-input[type="number"]` не задан `-moz-appearance: textfield; appearance: textfield;` (и скрытие WebKit spin-buttons), из-за чего в узких полях (`Depth` / `Order` по `88px` в `PromptEditorSheet`, `Seed`, `Min/Max Depth`) спиннеры в Firefox съедают полезную ширину и обрезают цифры.
5. **Отсутствие `window.EyeDropper` в Firefox** (`src/ui/molecules/ColorField/ColorPickerPopover.jsx`):
   - Gecko не поддерживает `EyeDropper API` — кнопка пипетки скрывается, не давая пользователю Firefox вызвать системную пипетку ОС.
6. **Повышенная нагрузка на композитор WebRender при `backdrop-filter: blur(...)` + `mask-image` + WebGL** (`WorkspaceLayout.css`, `ChatMessageCard.css`, `ChatViewport.css`):
   - Сочетание полупрозрачных панелей с `backdrop-filter`, градиентной `mask-image` на ленте чата и WebGL-шейдера сильнее нагружает iGPU в Firefox WebRender, чем в Chromium.

---

## 2. Пошаговый план реализации

Каждый шаг выполняется отдельно. После завершения каждого шага работа останавливается для **промежуточного живого теста** в браузере (Firefox + Chromium + тачпад + мышь).

---

### Шаг FT-1 — Единое ядро нормализации `WheelEvent` и физика тачпада в `TimelineTree`, `ImageCropModal` и `ChipScrollStrip`
**Файлы:** `src/core/hooks/wheelGestureMath.js` *(новый чистый модуль)*, `tests/wheelGestureMath.test.js` *(unit-тесты)*, `src/ui/organisms/TimelineTree/TimelineTree.jsx`, `src/ui/organisms/ImageCropModal/ImageCropModal.jsx`, `src/ui/molecules/ChipScrollStrip/ChipScrollStrip.jsx`

- [x] **1. Создать чистый изоморфный модуль `src/core/hooks/wheelGestureMath.js`**:
  - Нормализация `deltaX` / `deltaY` в пиксели с учётом `WheelEvent.deltaMode`:
    - `0` (`DOM_DELTA_PIXEL`): `× 1`
    - `1` (`DOM_DELTA_LINE`, мышь в Firefox): `× 20` (px на строку)
    - `2` (`DOM_DELTA_PAGE`): `× pageSize` (`clientHeight` / `clientWidth` или `800`)
  - Классификация жеста `classifyWheelGesture(event)`:
    - **`pinch-zoom`**: `event.ctrlKey === true` (стандарт всех браузеров для двухпальцевого pinch-to-zoom на Precision Touchpad и macOS Trackpad, а также `Ctrl + колесо` мыши).
    - **`trackpad-pan` vs `mouse-wheel`**: распознавание плавного двухпальцевого жеста тачпада (`deltaMode === 0` с дробными дельтами, наличием `deltaX !== 0` или малыми пиксельными шагами) против дискретного шага колеса мыши.
  - Плавная экспоненциальная функция масштабирования `computeSmoothWheelZoom(currentZoom, pixelDeltaY, { minZoom, maxZoom, sensitivity })` (`currentZoom * Math.exp(-clampedDeltaY * sensitivity)`), дающая одинаково плавный зум на тачпаде (60–120 Гц) и на колесе мыши в Chrome и Firefox.
- [x] **2. Обновить `TimelineTree.jsx`**:
  - Щипок двумя пальцами на тачпаде (`e.ctrlKey`) и дискретное колесо мыши плавно масштабируют граф вокруг курсора без «улёта» в крайние значения.
  - Двухпальцевое скольжение по тачпаду (`pan` по `deltaX` / `deltaY` без `ctrlKey`) плавно панорамирует камеру холста (`x -= pixelDeltaX`, `y -= pixelDeltaY`), сохраняя перетаскивание зажатой кнопкой мыши и пальцем на сенсорном экране.
- [x] **3. Обновить `ImageCropModal.jsx`**:
  - Перевести `onWheel` на `computeSmoothWheelZoom` с нормализацией `deltaMode`, устранив резкие скачки масштаба портрета на тачпаде и выровняв скорость колеса мыши между Firefox и Chrome.
- [x] **4. Обновить `ChipScrollStrip.jsx`**:
  - Нормализовать `deltaMode === 1` для Firefox (~60px за щелчок колеса мыши вместо 3px).
  - Перехватывать вертикальный `deltaY` для горизонтальной прокрутки только для дискретного колеса мыши (или с `Shift`), не блокируя двухпальцевый вертикальный скролл родительской панели на тачпаде.
- [x] **5. Покрыть математику unit-тестами `tests/wheelGestureMath.test.js`**.
- **Живая проверка Шага FT-1**: двухпальцевый pan и pinch-zoom в `TimelineTree`, плавный зум на тачпаде в `ImageCropModal`, скролл чипов колесом мыши в Firefox и свободный вертикальный скролл панели через `ChipScrollStrip` на тачпаде.

---

### Шаг FT-2 — Защита от случайного свайпа истории браузера, устойчивый автоскролл чата и защита числовых полей при скролле
**Файлы:** `src/styles/base.css`, `src/features/chat/ChatViewport.jsx`, `src/ui/atoms/Input/Input.jsx`, `src/ui/molecules/Slider/Slider.jsx`, `src/ui/molecules/ColorField/ColorPickerPopover.jsx`

- [x] **1. Блокировка паразитной навигации `Back / Forward` при двухпальцевом свайпе (`src/styles/base.css` + горизонтальные ленты)**:
  - Задать `overscroll-behavior-x: none; overscroll-behavior-y: none;` на `html, body` (так как всё приложение живёт внутри `100dvh` M3-оболочки `.bb-app-shell` с изолированными скролл-контейнерами) и `overscroll-behavior-x: contain;` на горизонтально прокручиваемых полосах (`.bb-pm-filter-strip`, `.bb-m3-tabs`, `.bb-chip-scroll-strip__track`, `.bb-emoji-picker__tabs`).
- [x] **2. Устойчивость автоскролла стриминга к субпиксельному шуму и инерции тачпада (`ChatViewport.jsx`)**:
  - В `handleUserWheel` игнорировать микроскопический вертикальный шум тачпада при горизонтальных движениях и кликах (требовать осознанный импульс вверх с учётом нормализованного `pixelDeltaY`, а также не отрывать привязку от старого инерционного хвоста в первые ~250 мс после явного нажатия пользователем кнопки `Scroll to latest message`).
- [x] **3. Защита от случайного скручивания значений в `<input type="number">` при скролле панели тачпадом (`Input.jsx`, `Slider.jsx`, `ColorPickerPopover.jsx`)**:
  - Предотвращать изменение числа колёсиком/тачпадом при прокрутке страницы над числовыми инпутами (снимать фокус или гасить нативный step-on-wheel на `input[type="number"]`), чтобы двухпальцевый жест спокойно прокручивал родительский список настроек `Samplers` / `Settings` / `PromptEditorSheet`.
- **Живая проверка Шага FT-2**: энергичные горизонтальные свайпы двумя пальцами в `TimelineTree`, таблицах и фильтрах (нет выброса со страницы «Назад»), стриминг ответа ИИ при касаниях тачпада и скролл открытой панели `Samplers` / `PromptEditorSheet` при сфокусированном числовом поле.

---

### Шаг FT-3 — Исправление CSS-совместимости Firefox (Скроллбары, `Slider` `::-moz-*`, `input[type="number"]` и системный fallback пипетки цвета)
**Файлы:** `src/styles/base.css`, `src/features/chat/ChatViewport.css`, `src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css`, `src/ui/molecules/Slider/Slider.css`, `src/ui/atoms/Input/Input.css`, `src/ui/molecules/ColorField/ColorPickerPopover.jsx` (и `.css`)

- [x] **1. Полная синхронизация скрытия нативных скроллбаров в Firefox**:
  - Добавить `scrollbar-width: none; -ms-overflow-style: none;` везде, где ранее стоял только `::-webkit-scrollbar` (`.bb-chat-history__list` в `ChatViewport.css`, `.bb-m3-tabs` в `BookmarkRibbons.css`), чтобы в Firefox нигде не дублировался системный скроллбар поверх `ScrollIndicator` и не появлялась полоса под вкладками.
- [x] **2. Доводка M3 `<Slider>` (`input[type="range"]`) под Firefox (`Slider.css`)**:
  - Сбросить `::-moz-range-track { background: transparent; border: none; }`.
  - Синхронизировать правила `:hover::-moz-range-thumb` и `[data-theme='light'] .bb-m3-slider__range::-moz-range-thumb` с WebKit-версией 1-в-1.
- [x] **3. Очистка узких числовых инпутов от спиннеров в Firefox и Chromium (`Input.css`, `Slider.css`)**:
  - Для `.bb-m3-input[type='number']` и `.bb-m3-slider__num` задать `appearance: textfield; -moz-appearance: textfield;` и скрытие `::-webkit-inner-spin-button` / `::-webkit-outer-spin-button`, чтобы в компактных ячейках (`88px` `Depth / Order`, `Seed`, `RGB`) числа всегда помещались целиком.
- [x] **4. Кроссбраузерный fallback системной пипетки / палитры цвета ОС для Firefox в `ColorPickerPopover.jsx`**:
  - Если `window.EyeDropper` недоступен (Firefox), показывать аккуратную M3-кнопку вызова нативного системного диалога цвета ОС (`<input type="color">` триггер), позволяющую пользователю Firefox воспользоваться встроенной системной пипеткой Windows / macOS / Linux без сторонних библиотек и костылей.
- **Живая проверка Шага FT-3**: открытие приложения в Mozilla Firefox — проверка отсутствия двойных скроллбаров в истории чатов и вкладках, внешний вид и `:hover` всех ползунков `Slider` в Dark и Light темах, отображение чисел в узких полях `Depth / Order` и работа системной палитры/пипетки в `Settings -> Appearance`.

---

### Шаг FT-4 — Оптимизация композитинга для Firefox WebRender и полировка выделения в `MarkdownEditor` (Gecko)
**Файлы:** `src/core/customization/customizationDom.js`, `src/ui/layouts/WorkspaceLayout/WorkspaceLayout.css`, `src/ui/organisms/MarkdownEditor/markdownOps.js` *(и unit-тест)*, `src/ui/organisms/MarkdownEditor/MarkdownEditor.jsx`

- [x] **1. Снижение нагрузки на композитор Firefox WebRender при скролле чата**:
  - Гарантировать, что при нулевом/выключенном размытии поверхностей переменная `--bb-tome-backdrop-filter` / `--bb-mes-backdrop-filter` устанавливается строго в `none` (а не `blur(0px)`), чтобы WebRender не создавал лишние backdrop-root поверхности поверх скроллящейся ленты с `mask-image` и WebGL-шейдером.
- [x] **2. Защита инлайн-обёрток `MarkdownEditor` при двойном/тройном клике в Firefox (`markdownOps.js`)**:
  - В Gecko при двойном/тройном клике по слову или абзацу `Selection` часто включает хвостовой пробел или перевод строки `\n`. Обновить `toggleInlineWrap`, чтобы при оборачивании выделенного фрагмента маркеры (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`) не захватывали завершающий `\n` внутрь пары маркеров (`**text**\n` вместо `**text\n**`), сохраняя чистый валидный Markdown.
  - Проверить поведение каретки на пустых строках и в конце документа в Rich-режиме `contentEditable` в Firefox.
- **Живая проверка Шага FT-4**: плавность скролла длинного чата в Firefox и редактирование в `MarkdownEditor` (Rich и Raw режимы, `Ctrl+B` / `Ctrl+I` по тексту, выделенному двойным/тройным кликом в Firefox).

---

## 3. Критерии завершения (Definition of Done)

- [x] На тачпаде ноутбука в `TimelineTree` два пальца плавно панорамируют граф в любом направлении, а жест щипка (`pinch`) плавно масштабирует граф вокруг курсора без резких скачков.
- [x] В `ImageCropModal` масштабирование двумя пальцами на тачпаде и колесом мыши в Firefox/Chrome работает плавно и с одинаковой чувствительностью.
- [x] Горизонтальные свайпы двумя пальцами по тачпаду нигде в приложении не вызывают случайный уход со страницы (`Back / Forward` браузера).
- [x] Двухпальцевый вертикальный скролл боковых панелей не блокируется горизонтальными полосами `ChipScrollStrip` и не скручивает значения в сфокусированных числовых инпутах.
- [x] В Mozilla Firefox нет двойных скроллбаров поверх `ScrollIndicator`, ползунки `Slider` идентичны Chromium в тёмной и светлой темах, узкие числовые поля не обрезаются спиннерами, а в `ColorPickerPopover` доступен системный выбор цвета/пипетки ОС.
- [x] В `MarkdownEditor` форматирование текста, выделенного двойным/тройным кликом в Firefox, не захватывает перенос строки внутрь маркеров `**...**` / `*...*`.
- [x] Команды `npm run lint`, `npm test` (включая unit-тесты новой математики `wheel`) и `npm run build` проходят без единой ошибки.

