# Lore Acceptance — тестовый лорбук

Импортируй `C:\AI\bookbound-app\Lore Acceptance.json` через импорт книг в Journal и привяжи только к тестовому персонажу/чату. Файл не меняет глобальные настройки и не включает Router. Не включай книгу глобально для обычных чатов.

## Записи

| Запись | Назначение |
| --- | --- |
| River | Ключи `Noelle`, `Ноэль`; проверка ключевой активации |
| Tower | Без ключей; проверка retrieval и семантического Router |
| Disabled | Изначально выключена; `DISABLED_MARKER` не должен попадать в промпт |
| Constant | Always/Constant; короткий `CONSTANT_MARKER`, подчиняется бюджету |
| Compression | Три раздела, факты и сенсорные предложения; частичная выборка и компрессия |
| Structure | Три Markdown-раздела, отдельные маркеры реки/башни/леса |
| Budget A/B/C | Длинные записи с ключом `budgetprobe`; проверка бюджетных отказов |

Все записи размещаются Before Char, роль System, вероятность 100%, delay/sticky/cooldown 0. Рекурсивная активация из этих записей отключена, чтобы бюджетные записи не активировали друг друга. Бесключевые записи не обязаны активироваться в classic-режиме.

## Быстрые сценарии

1. Основной: `Tell me about Noelle near the river.`
2. Башня: `Now focus on Susie and the hidden tower.`
3. Бюджет: `budgetprobe: inspect archives A, B and C.` — Hard Lore Cap 64, Top K 12, Balanced. Проверь Usage ≤ Limit и Skipped by budget.
4. Структура: сообщение только о реке, Respect Structural Breaks включён, Top K 1, Whole Entry Threshold 100. Для изоляции временно оставь включёнными только Structure и Constant. Проверь состав полного промпта: не все маркеры разделов должны вставляться при частичной выборке.
5. Компрессия: временно оставь Compression и Constant; сообщение о Noelle/river, Top K 1, Whole Entry Threshold 100, Facts preset, Compression Keep 50. Затем Detail 100: компрессия должна отключиться. Число пассажей зависит от размеров чанков; для этих текстов удобно Target 100, Max 200.
6. Нулевая активация: временно выключи все записи, включая Constant, и обнови Preview.

Начальные настройки для обычного сценария: Smart Lore включён, Balanced, Top K 12, Target 300, Max 600, Hard Lore Cap 500. Настройки меняются вручную в Scan & Budget Rules, не внутри JSON книги.

Проверяй выбранные записи и итоговый промпт, а не только ответ модели. Inspector не раскрывает текст пассажей и показывает scanner estimates до regex/финальной компиляции. После изменения книги/сцены делай Preview/Refresh. По завершении восстанови настройки и отключи тестовую привязку.