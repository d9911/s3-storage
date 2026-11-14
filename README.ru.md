# Timepost Files

[English](README.md) · [Русский](README.ru.md) · [Español](README.es.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![TypeScript 6.0](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![REST API](https://img.shields.io/badge/API-REST-00897B)
![PWA](https://img.shields.io/badge/UI-PWA-5A0FC8)

Приватное файловое хранилище с интерфейсом управления, метаданными в PostgreSQL, поддержкой Cloudflare R2 / S3, Яндекс Диска и локального хранения. Включает собственный S3-сервер для локальной разработки.

## Технологии

![Cloudflare R2](https://img.shields.io/badge/Cloudflare-R2-F38020?logo=cloudflare&logoColor=white)
![S3 API](https://img.shields.io/badge/Storage-S3_API-569A31)
![OpenAPI](https://img.shields.io/badge/API-OpenAPI-6BA539?logo=openapiinitiative&logoColor=white)
![Sharp](https://img.shields.io/badge/Media-Sharp-99CC00)

AWS SDK for S3 · ffprobe · HTML / CSS.

## API и локальная разработка

[OpenAPI](openapi.json) описывает возможности хранилища, приватный доступ к файлам,
прямые PUT/multipart-загрузки, ссылки из постов и политики хранения. Новые файлы
попадают к активному провайдеру; сохранённые профили обеспечивают доступ к прежним.
Новые S3-загрузки через API также сохраняют бакет; удаление отклоняется, если
сохранённый бакет отличается от настроенного. Для старых записей без бакета
необходимо сохранять исходную конфигурацию хранилища.

```sh
make start       # автономные API, PostgreSQL и worker
make start-s3    # отдельный собственный S3 для разработки
npm test
```

Собственный S3-сервер реализует часть S3 API и не заменяет все возможности
AWS S3, Cloudflare R2 или сервисов Яндекса. Облачные адаптеры требуют
учётных данных и настроенного хранилища соответствующего провайдера.

## Скриншоты

![Интерфейс на компьютере](assets/screenshots/storage-desktop.png)

<details>
<summary>Мобильный интерфейс</summary>

<img src="assets/screenshots/storage-mobile.png" width="390" alt="Мобильный интерфейс" />

</details>

<details>
<summary>Тёмная тема</summary>

![Тёмная тема](assets/screenshots/storage-dark.png)

</details>

[Лицензия](LICENSE)
