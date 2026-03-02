# КардоМатик — ИИ-генератор карточек товаров

## Обзор

Приложение для автоматической генерации профессиональных карточек товаров с помощью ИИ. Пользователь загружает фото товара, GPT-4o анализирует его и создаёт продающий текст, затем Nano Banana Pro (kie.ai) генерирует готовую карточку с дизайном.

## Технологический стек

- **Фронтенд**: React + TypeScript + Vite + TailwindCSS + shadcn/ui
- **Бэкенд**: Node.js + Express
- **Хранилище**: In-memory (MemStorage)
- **ИИ**: OpenAI GPT-4o (анализ) + kie.ai Nano Banana Pro (генерация)
- **UI**: shadcn/ui компоненты, Lucide иконки

## Архитектура

### Процесс генерации
1. Пользователь загружает фото товара
2. Сервер принимает файл через multer
3. GPT-4o анализирует изображение и создаёт: название, описание, преимущества, призыв к действию, промпт для Nano Banana Pro
4. Фото загружается на kie.ai File Upload API
5. Создаётся задача Nano Banana Pro с детальным промптом
6. Фронтенд поллит статус задачи каждые 3 секунды
7. Когда задача завершена — показывается результат + маркетинговый анализ

### API Endpoints
- `POST /api/generate` — загрузка изображения, запуск генерации
- `GET /api/generation/:id` — проверка статуса + получение результата
- `GET /api/generations` — история всех генераций

### Статусы генерации
- `pending` → `analyzing` → `uploading` → `generating` → `done` | `error`

## Структура файлов

```
client/src/
  pages/
    home.tsx          — главная страница
  components/
    upload-zone.tsx   — зона загрузки фото
    generation-card.tsx — карточка в истории
    result-view.tsx   — просмотр результата
shared/
  schema.ts           — типы данных
server/
  routes.ts           — API маршруты + интеграция с OpenAI и kie.ai
  storage.ts          — in-memory хранилище
```

## Переменные окружения

- `OPENAI_API_KEY` — ключ OpenAI для GPT-4o
- `KIE_AI_API_KEY` — ключ kie.ai для Nano Banana Pro

## Запуск

```bash
npm run dev
```

Приложение работает на порту 5000.
