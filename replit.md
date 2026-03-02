# КардоМатик — ИИ-генератор карточек товаров

## Обзор

Приложение для автоматической генерации профессиональных карточек товаров с помощью ИИ. Пользователь загружает фото товара, добавляет примечания и размеры, выбирает модель и формат — GPT-4o анализирует продукт, затем Nano Banana (kie.ai) генерирует готовую карточку.

## Технологический стек

- **Фронтенд**: React + TypeScript + Vite + TailwindCSS + shadcn/ui
- **Бэкенд**: Node.js + Express
- **Хранилище**: In-memory (MemStorage, сбрасывается при рестарте)
- **ИИ**: OpenAI GPT-4o (анализ) + kie.ai Nano Banana Pro/2 (генерация)
- **Оплата**: ЮMoney (quickpay форма, VITE_YOOMONEY_WALLET)

## Архитектура

### Пошаговый мастер (Wizard)
1. **Шаг 1** — Загрузка фото (upload-zone с drag-and-drop)
2. **Шаг 2** — Примечание: текстовое описание + размеры (высота/ширина/глубина в см)
3. **Шаг 3** — Настройки: модель (Nano Banana Pro / Nano Banana 2), соотношение сторон + генерация

### Процесс генерации
1. Пользователь загружает фото + добавляет примечания + выбирает настройки
2. Сервер принимает файл через multer
3. GPT-4o анализирует изображение с учётом примечаний и создаёт маркетинговый пакет
4. Фото загружается на kie.ai File Upload API (`https://kieai.redpandaai.co/api/file-base64-upload`)
5. Создаётся задача выбранной модели с детальным промптом + соотношением сторон
6. Фронтенд поллит статус каждые 3 секунды
7. Готовая карточка показывается на весь экран (без оригинала)

### Модели и цены (в звёздах)
- `nano-banana-2` — 3 звезды, 1K качество, Эконом
- `nano-banana-pro` — 7 звёзд, 2K качество, Премиум

### Соотношения сторон
- 1:1 — Wildberries, Ozon, AliExpress
- 3:4 — Wildberries, Ozon
- 4:5 — Wildberries (оптимально)
- 4:3 — Яндекс Маркет, Авито
- 9:16 — Stories, TikTok Shop

### Система звёзд
- Хранится в localStorage (ключ `kardo_stars`)
- Начальный баланс: 10 звёзд
- Списываются при запуске генерации

### API Endpoints
- `POST /api/generate` — загрузка изображения, запуск генерации (поля: image, model, aspectRatio, notes)
- `GET /api/generation/:id` — проверка статуса + получение результата
- `GET /api/generations` — история всех генераций

### Статусы генерации
`pending` → `analyzing` → `uploading` → `generating` → `done` | `error`

## Структура файлов

```
client/src/
  pages/
    home.tsx          — главная страница (3-шаговый wizard с анимацией)
    pricing.tsx       — страница тарифов (поштучно/пакеты/подписка)
  components/
    upload-zone.tsx   — зона загрузки фото с drag-and-drop
    generation-card.tsx — карточка в истории
    result-view.tsx   — результат (только готовая карточка, без оригинала)
shared/
  schema.ts           — типы, MODELS, ASPECT_RATIOS, PRICING_PLANS, SUBSCRIPTION_PLANS
server/
  routes.ts           — API + OpenAI GPT-4o + kie.ai Nano Banana
  storage.ts          — in-memory хранилище с полями model/aspectRatio/notes
```

## Переменные окружения

- `OPENAI_API_KEY` — ключ OpenAI для GPT-4o
- `KIE_AI_API_KEY` — ключ kie.ai для Nano Banana
- `SESSION_SECRET` — секрет сессии
- `VITE_YOOMONEY_WALLET` — номер кошелька ЮMoney (для активации оплаты на странице /pricing)

## Запуск

```bash
npm run dev
```

Приложение работает на порту 5000. Маршруты: `/` (главная), `/pricing` (тарифы).
