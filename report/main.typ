// Збірка з кореня репозиторію: typst compile --root . report/main.typ
#import "template.typ": lab

#let todo(body) = text(fill: red)[*TODO:* #body]

#lab(4, "AWS Lambda у зв’язці з S3 і DynamoDB")[

*Мета роботи*:

- Побудувати подієвий конвеєр: завантаження файлу в S3 → тригер → функція Lambda → запис у DynamoDB.
- Налаштувати роль виконання за принципом найменших привілеїв замість готової політики з повним доступом.
- Зробити обробку ідемпотентною і довести це експериментом.
- Реалізувати агрегацію атомарними операціями і побачити, що відбувається без них.
- Налаштувати обробку помилок так, щоб жодна подія не зникала без сліду.
- Виконати все це в межах безкоштовного рівня AWS і вміти пояснити, чому обрана конфігурація безкоштовна.

*Варіант 4. Оновлення наявних записів*: запис оновлюється лише тоді, коли його
`updatedAt` більший за збережений («виграє найновіший»), а відхилені оновлення
рахуються атомарним `ADD` в окремому елементі.

= Практична частина

== Завдання 1. Складання конвеєра

+ Створено бакет S3 із префіксом `incoming/`.
+ Створено таблицю DynamoDB: ключ `PK` (String), режим provisioned 5/5, TTL за атрибутом `ttl`.
+ Створено функцію Lambda: Node.js 22, arm64, 512 МБ, таймаут 30 с, формат журналу JSON.
+ Додано змінну середовища `TABLE_NAME`.
+ Створено керовану політику IAM і приєднано її до ролі виконання.
+ Налаштовано сповіщення бакета: `s3:ObjectCreated:*`, префікс `incoming/`, суфікс `.json`.
+ Завантажено тестовий файл і перевірено появу записів у таблиці.

#table(
  columns: (auto, 1fr),
  [*Ресурс*], [*Назва*],
  [Бакет S3], [`chnu-serverless-ratushniak-s3-1`],
  [Функція Lambda], [`lab4-master-registry`],
  [Таблиця DynamoDB], [`lab4-db`],
  [Роль виконання], [`lab4-master-registry-role-qo3hhdo9`],
  [Черга збоїв SQS], [`lab4-failures-queue`],
  [Алярми CloudWatch], [`lab4-lambda-errors-alarm` \ `lab4-dynamodb-throttles-alarm`],
)

#figure(
  image("../assets/s3-notifications.png", width: 100%),
  caption: [
    Конфігурація сповіщень бакета S3
  ],
)

*Яких дозволів бракує у згенерованій ролі виконання?*

#todo[відповідь.]

*Політика IAM*

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "S3Read",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:GetObjectVersion"],
      "Resource": [
        "arn:aws:s3:::chnu-serverless-ratushniak-s3-1/incoming/*.json"
      ]
    },
    {
      "Sid": "DynamoUpdates",
      "Effect": "Allow",
      "Action": ["dynamodb:PutItem", "dynamodb:UpdateItem"],
      "Resource": [
        "arn:aws:dynamodb:us-east-1:551162198290:table/lab4-db"
      ]
    },
    {
      "Sid": "FailureDestinationSend",
      "Effect": "Allow",
      "Action": ["sqs:SendMessage"],
      "Resource": [
        "arn:aws:sqs:us-east-1:551162198290:lab4-failures-queue"
      ]
    }
  ]
}
```

#table(
  columns: (auto, 1fr),
  [*Дозвіл*], [*Навіщо потрібен*],
  [`s3:GetObject`], [#todo[пояснення]],
  [`s3:GetObjectVersion`], [#todo[пояснення]],
  [`dynamodb:PutItem`], [#todo[пояснення]],
  [`dynamodb:UpdateItem`], [#todo[пояснення]],
  [`sqs:SendMessage`], [#todo[пояснення]],
)

== Завдання 2. Подія і код

Подія реального завантаження, виведена обробником у журнал (`principalId` та
`sourceIPAddress` приховані). Коментарями позначено поля, які використовує код.

```jsonc
{
  "Records": [
    {
      "eventVersion": "2.7",
      "eventSource": "aws:s3",
      "awsRegion": "us-east-1",
      "eventTime": "2026-12-01T06:08:52.113Z", // час
      "eventName": "ObjectCreated:Put",
      "userIdentity": { "principalId": "REDACTED" },
      "requestParameters": { "sourceIPAddress": "REDACTED" },
      "responseElements": {
        "x-amz-request-id": "2RGZSE26N2YVAEFC",
        "x-amz-id-2": "gG4sPcGz1/6rAulTa7XNHT/..."
      },
      "s3": {
        "s3SchemaVersion": "1.0",
        "configurationId": "94c3fac0-cb2a-475d-bfb0-9c66e96a291e",
        "bucket": {
          "name": "chnu-serverless-ratushniak-s3-1", // ім'я бакета
          "ownerIdentity": { "principalId": "REDACTED" },
          "arn": "arn:aws:s3:::chnu-serverless-ratushniak-s3-1"
        },
        "object": {
          "key": "incoming/exp-a-seed-20261201T060901Z-31188.json", // ключ
          "size": 178, // розмір
          "eTag": "b5348e68368d14c5dcc562b2b289f2a5", // версія (без versionId)
          "sequencer": "006B0E6473E7371E2B"
        }
      }
    }
  ]
}
```

Обробник проходить усі елементи `Records`, а розбір події винесено в окремий
клас `S3EventParser`:

#raw(read("../handlers/thesis-import.ts"), lang: "ts", block: true)

*Чому розбір події відокремлено від бізнес-логіки?*

#todo[відповідь.]

== Завдання 3. Повторна обробка однієї події

Ключ ідемпотентності: `bucket/key#versionId` (або `eTag`, якщо версії немає),
зберігається як `PK = IDEMP#<ключ>`.

Подію вже обробленого завантаження повторно надіслано функції двічі. Фрагменти
журналу (скорочено до полів `timestamp` та `msg`):

```
06:08:54.641Z  processed           accepted: 1
06:09:12.765Z  duplicate, skipped  billed: 26 ms
06:09:25.118Z  duplicate, skipped  billed: 11 ms
```

#todo[пояснити вибір складових ключа та чому повторний виклик не має ефекту.]

== Завдання 4. Оновлення наявних записів

Спочатку завантажено файл із новішими даними, потім -- зі старішими.

#table(
  columns: (1fr, auto, auto),
  [*Файл*], [*Прийнято*], [*Відхилено*],
  [`newer.json`], [2], [0],
  [`older.json`], [1 (`REC#102`)], [1 (`REC#100`)],
)

Запис `REC#100` зберіг назву `NEWER version` та `updatedAt = 1796105400`,
лічильник відхилених оновлень зріс із 25 до 26.

#todo[пояснити умовний вираз і чому перевірка читанням тут не підходить.]

== Завдання 5. П’ять одночасних завантажень

Одночасно завантажено п’ять файлів по п’ять застарілих записів. У
неатомарному варіанті між читанням і записом лічильника додано штучну затримку
2000 мс, а ролі тимчасово надано `dynamodb:GetItem`.

#table(
  columns: (1fr, auto, auto, auto, auto),
  [*Режим*], [*До*], [*Очікувано*], [*Фактично*], [*Втрачено*],
  [Атомарний `ADD`], [26], [51], [51], [0],
  [Read-modify-write], [51], [76], [56], [20],
)

В обох запусках `ConcurrentExecutions` досяг 5, спожито 40 WCU за хвилину,
помилок і тротлінгу не зафіксовано.

#figure(
  image("../assets/metrics-view.png", width: 100%),
  caption: [
    Метрики під час одночасних завантажень (період 1 хвилина)
  ],
)

*Чому без атомарної операції оновлення губляться?*

#todo[відповідь.]

== Завдання 6. Обробка збоїв

Функцію викликано асинхронно з подією про відсутній об’єкт. Виконано три спроби
з одним `requestId` (06:58:48, 06:59:48, 07:01:48 UTC), кожна завершилася
помилкою `AccessDenied` на `s3:ListBucket`, після чого повідомлення потрапило в
чергу збоїв.

#figure(
  image("../assets/polling-queue-message.png", width: 100%),
  caption: [
    Повідомлення в черзі збоїв `lab4-failures-queue`
  ],
)

Тіло повідомлення (без стека викликів):

#let message = json("../assets/alarm.json")
#let _ = message.responsePayload.remove("trace")
#raw(json.encode(message), lang: "json", block: true)

#figure(
  image("../assets/alarms.png", width: 100%),
  caption: [
    Алярми CloudWatch після невдалої обробки
  ],
)

*Чому отримано `AccessDenied`, а не `NoSuchKey`?*

#todo[відповідь.]

*Навіщо потрібен адресат при збої, якщо є повтори?*

#todo[відповідь.]

== Завдання 7. Вартість і безкоштовний рівень

#table(
  columns: (auto, 1fr, 1fr),
  [*Сервіс*], [*Очікуване споживання*], [*Безкоштовно щомісяця*],
  [Lambda], [близько 300 викликів], [1 млн запитів, 400 000 ГБ-с],
  [SQS], [десятки повідомлень], [1 млн запитів],
  [CloudWatch Logs], [десятки МБ], [5 ГБ],
  [CloudWatch Alarms], [2 алярми], [10 алярмів],
  [DynamoDB], [provisioned 5/5, кілька МБ], [25 WCU, 25 RCU, 25 ГБ],
  [S3], [до 100 МБ, сотні запитів], [немає безстрокового рівня],
)

#todo[пояснити, чому обрана конфігурація безкоштовна; за бажанням навести
підсумок розрахунку для 1 млн файлів із README.]

== Висновок

#todo[висновок.]
]
