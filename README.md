# Telegram Shop Bot

Модульный Telegram-бот для каталога магазинов и оформления заказов.  
Стек: **Node.js 20 / TypeScript / Telegraf / SQLite (better-sqlite3)**.

---

## Быстрый старт (3 минуты)

### 1. Требования

- Node.js ≥ 20
- npm ≥ 9

### 2. Установка

```bash
git clone <repo-url>
cd tg_bot
npm install
```

### 3. Настройка окружения

```bash
cp .env.example .env   # Windows: copy .env.example .env
```

Откройте `.env` и заполните:

```env
# Токен от @BotFather
BOT_TOKEN=123456789:AAFxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# Путь к файлу базы данных (создастся автоматически)
DB_PATH=./data/bot.db
```

> **Получить токен:** напишите [@BotFather](https://t.me/BotFather) → `/newbot` → скопируйте токен.

### 4. Запуск

```bash
# Разработка (перезапуск при изменениях)
npm run dev

# Продакшн
npm run build
npm start
```

При первом запуске миграции применяются автоматически:
- `001_init.sql` — создаёт схему БД
- `002_seed.sql` — добавляет 2 тестовых магазина с товарами

---

## Структура проекта

```
src/
├── bot/
│   ├── bot.ts                    # Фабрика бота
│   ├── flows/                    # FSM заказа
│   │   ├── order.flow.ts
│   │   └── order-draft.ts        # Хранилище состояний (in-memory)
│   ├── handlers/
│   │   ├── base.handlers.ts      # Роутер входящих событий
│   │   ├── commands.ts           # /start /catalog /help
│   │   ├── myorders.ts           # /myorders + детали заказа
│   │   ├── checkout.callbacks.ts # Экран подтверждения
│   │   ├── catalog.callbacks.ts  # Выбор магазина / товара
│   │   ├── shop.actions.ts       # Кнопки статуса для магазина
│   │   └── input.handlers.ts     # Валидация телефона и адреса
│   ├── keyboards/
│   │   └── menu.ts
│   └── utils/
│       └── callback.ts           # Кодирование callback_data
├── config/
│   └── env.ts
├── db/
│   ├── migrate.ts                # Раннер миграций
│   ├── sqlite.ts
│   ├── migrations/
│   │   ├── 001_init.sql          # Схема: users, shops, products, orders
│   │   └── 002_seed.sql          # Тестовые магазины и товары
│   └── repositories/
├── services/
│   ├── catalog.service.ts
│   ├── orders.service.ts
│   ├── notifications.service.ts
│   └── shop-action.service.ts
└── utils/
    ├── logger.ts                 # Логгер с префиксами и временем
    └── validators.ts             # Телефон (+996… / цифры), адрес ≥10 симв.
```

---

## Настройка магазинов

### Изменить seed-данные

Отредактируйте [`src/db/migrations/002_seed.sql`](src/db/migrations/002_seed.sql):

```sql
INSERT INTO shops (name, tg_chat_id, tg_manager_id) VALUES
  ('Мой магазин', NULL, NULL);

INSERT INTO products (shop_id, name, price, stock, active) VALUES
  (1, 'Товар 1', 150, 30, 1);
```

> Если база уже создана — удалите `data/bot.db` и перезапустите, либо вставьте
> данные напрямую через SQLite-клиент.

### Привязать магазин к Telegram

Каждый магазин имеет два поля контакта:

| Поле | Назначение |
|---|---|
| `tg_manager_id` | Числовой ID менеджера (уведомления в личку) |
| `tg_chat_id` | ID группового чата магазина (приоритетнее) |

Обновить без пересоздания БД:

```sql
UPDATE shops SET tg_manager_id = '123456789'    WHERE id = 1;
UPDATE shops SET tg_chat_id    = '-1001234567890' WHERE id = 2;
```

---

## Как получить chat_id группы

1. Создайте группу в Telegram.
2. **Добавьте бота в группу** и назначьте его **администратором**.
3. Напишите в группе любое сообщение.
4. Откройте в браузере:
   ```
   https://api.telegram.org/bot<BOT_TOKEN>/getUpdates
   ```
5. В ответе найдите `"chat": { "id": -1001234567890 }` — это и есть `tg_chat_id`.

> ID группового чата всегда отрицательный и начинается с `-100`.

---

## Как получить свой Telegram ID (tg_manager_id)

Напишите боту [@userinfobot](https://t.me/userinfobot) — он ответит вашим числовым ID.

---

## Сценарий работы

```
Пользователь            Бот                     Магазин
────────────────────────────────────────────────────────
/catalog
                    ← Список магазинов
[выбрать магазин]
                    ← Список товаров
[выбрать товар]
                    ← Введите количество
2
                    ← Введите телефон
+996555001122
                    ← Введите адрес
ул. Ленина 1, кв 5
                    ← Выберите оплату
[💵 Наличные]
                    ← Экран подтверждения
[✅ Подтвердить]
                    ← "Заказ #42 оформлен"  →  Новый заказ #42
                                                [✅ Принять] [❌ Отменить]
                                                [🚚 В доставке] [✅ Готово]
                    ← "Статус: ✅ Принят"  ←   [✅ Принять]
```

---

## Добавить магазин без пересоздания БД

```bash
# sqlite3 CLI
sqlite3 data/bot.db

INSERT INTO shops (name, tg_chat_id, tg_manager_id)
  VALUES ('Новый магазин', '-1001234567890', '123456789');

INSERT INTO products (shop_id, name, price, stock, active)
  VALUES (3, 'Хлеб', 25, 100, 1);
```

---

## Скрипты

| Команда | Описание |
|---|---|
| `npm run dev` | tsx watch — разработка с авторестартом |
| `npm run build` | tsc → `dist/` |
| `npm start` | `node dist/index.js` |
| `npm run lint` | ESLint |
