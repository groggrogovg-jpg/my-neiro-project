# КардоМатик — ИИ-генератор карточек товаров

## Обзор

Приложение для автоматической генерации профессиональных карточек товаров с помощью ИИ. Пользователь загружает фото товара, добавляет примечания и размеры, выбирает модель и формат — GPT-4o анализирует продукт, затем Nano Banana (kie.ai) генерирует готовую карточку.

## Технологический стек

- **Фронтенд**: React + TypeScript + Vite + TailwindCSS + shadcn/ui
- **Бэкенд**: Node.js + Express
- **Хранилище**: In-memory (MemStorage, сбрасывается при рестарте)
- **ИИ**: OpenAI GPT-4o (анализ) + kie.ai Nano Banana Pro/2 (генерация карточек и примерка) + kie.ai Kling v2.1 (видео)
- **Оплата**: ЮMoney (quickpay форма, VITE_YOOMONEY_WALLET)

## Архитектура

### Три вкладки
- **Карточка** — генерация карточки товара для маркетплейса
- **Фото** — виртуальная примерка одежды (фото человека + фото одежды → ИИ-примерка через nano-banana-2)
- **Видео** — анимация изображения товара через Kling v2.1

### Процесс генерации (карточка)
1. Пользователь загружает фото + добавляет примечания + выбирает настройки
2. Сервер принимает файл через multer
3. GPT-4o анализирует изображение с учётом примечаний и создаёт маркетинговый пакет
4. Фото загружается на kie.ai File Upload API (`https://kieai.redpandaai.co/api/file-base64-upload`)
5. Создаётся задача выбранной модели с детальным промптом + соотношением сторон
6. Фронтенд поллит статус каждые 3 секунды
7. Готовая карточка показывается на весь экран (без оригинала)

### Процесс примерки (Фото)
1. Пользователь загружает фото человека в основной блок + фото одежды в отдельное поле
2. Оба фото загружаются на kie.ai CDN
3. Создаётся задача nano-banana-2 с двумя изображениями + промптом виртуальной примерки
4. Результат поллится через kieTaskId как и для карточек

### Процесс видео (Видео)
1. Пользователь загружает фото товара + опционально пишет описание
2. Фото загружается на kie.ai CDN
3. Создаётся задача kling/v2-1-standard с `image_url` (строка), `duration` (строка "5" или "10")
4. Видео поллится через kieTaskId, результат берётся из `works[0].video.resource_without_watermark`

### Модели и цены (в звёздах)
- `nano-banana-2` — 3 звезды, 1K качество, Эконом
- `nano-banana-pro` — 7 звёзд, 2K качество, Премиум
- Видео 5 сек — 5 звёзд, 10 сек — 10 звёзд
- Примерка — 5 звёзд

### kie.ai API Details
- Upload: `POST https://kieai.redpandaai.co/api/file-base64-upload` с `base64Data` (data URL)
- CDN URLs: `https://tempfile.redpandaai.co/kieai/...`
- Card models: `nano-banana-pro`, `nano-banana-2` → `input.image_input` (array)
- Video model: `kling/v2-1-standard` → `input.image_url` (string), `input.duration` (string)
- Tryon model: `nano-banana-2` → `input.image_input` (array of 2 URLs) — fallback from flux1-kontext (currently broken on kie.ai, returns 500)
- Task create: `POST https://api.kie.ai/api/v1/jobs/createTask`
- Task poll: `GET https://api.kie.ai/api/v1/jobs/recordInfo?taskId=...`

### Соотношения сторон
- 1:1 — Wildberries, Ozon, AliExpress
- 3:4 — Wildberries, Ozon
- 4:5 — Wildberries (оптимально)
- 4:3 — Яндекс Маркет, Авито
- 9:16 — Stories, TikTok Shop

### Система звёзд
- Хранится в localStorage (ключ `kardo_stars`)
- Начальный баланс: 10 звёзд
- Списываются при успешной генерации (не при запуске)

### API Endpoints
- `POST /api/generate` — загрузка изображения, запуск генерации карточки (поля: image, model, aspectRatio, notes)
- `POST /api/generate-video` — загрузка изображения, запуск видеогенерации (поля: image, duration, prompt)
- `POST /api/generate-tryon` — загрузка двух фото, запуск примерки (поля: person, garment)
- `GET /api/generation/:id` — проверка статуса + получение результата
- `GET /api/generations` — история всех генераций
- `GET /api/proxy-image?url=...` — CORS-прокси для скачивания результатов

### Статусы генерации
`pending` → `analyzing` → `uploading` → `generating` → `done` | `error`

## Структура файлов

```
client/src/
  pages/
    home.tsx          — главная страница (вкладки: карточка/фото/видео)
    pricing.tsx       — страница тарифов (поштучно/пакеты/подписка)
  components/
    generation-card.tsx — карточка в истории
    result-view.tsx   — результат (карточка/фото/видео)
shared/
  schema.ts           — типы, MODELS, ASPECT_RATIOS, PRICING_PLANS, SUBSCRIPTION_PLANS
server/
  routes.ts           — API + OpenAI GPT-4o + kie.ai (Nano Banana, Kling v2.1)
  storage.ts          — in-memory хранилище
```

## Переменные окружения

- `OPENAI_API_KEY` — ключ OpenAI для GPT-4o
- `KIE_AI_API_KEY` — ключ kie.ai для Nano Banana + Kling
- `SESSION_SECRET` — секрет сессии
- `VITE_YOOMONEY_WALLET` — номер кошелька ЮMoney (для активации оплаты на странице /pricing)
- `YOOMONEY_ACCESS_TOKEN` — токен для верификации платежей
- `YOOMONEY_NOTIFICATION_SECRET` — секрет уведомлений ЮMoney

## Запуск

```bash
npm run dev
```

Приложение работает на порту 5000. Маршруты: `/` (главная), `/pricing` (тарифы).
