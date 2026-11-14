# Timepost Files

[English](README.md) · [Русский](README.ru.md) · [Español](README.es.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![TypeScript 6.0](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![REST API](https://img.shields.io/badge/API-REST-00897B)
![PWA](https://img.shields.io/badge/UI-PWA-5A0FC8)

Private file storage with a management UI, PostgreSQL metadata, Cloudflare R2 / S3-compatible storage, Yandex Disk and a local provider. Includes a native S3 server for local development.

## Technologies

![Cloudflare R2](https://img.shields.io/badge/Cloudflare-R2-F38020?logo=cloudflare&logoColor=white)
![S3 API](https://img.shields.io/badge/Storage-S3_API-569A31)
![OpenAPI](https://img.shields.io/badge/API-OpenAPI-6BA539?logo=openapiinitiative&logoColor=white)
![Sharp](https://img.shields.io/badge/Media-Sharp-99CC00)

AWS SDK for S3 · ffprobe · HTML / CSS.

## API and local development

[OpenAPI](openapi.json) describes storage capabilities, private file access, direct
PUT/multipart uploads, post references and storage policies. Uploads use the active
provider; configured retained profiles keep access to files from previous providers.
New S3 uploads through the API also record their bucket; deletion refuses a saved
bucket that differs from the configured one. Older records without a bucket need
their original storage configuration preserved.

```sh
make start       # standalone API, PostgreSQL and worker
make start-s3    # separate native S3 development server
npm test
```

The native S3 server implements a subset of S3; it is not a complete replacement
for every AWS S3, Cloudflare R2 or Yandex service. Configuring a cloud adapter
requires that provider's credentials and storage.

## Screenshots

![Desktop interface](assets/screenshots/storage-desktop.png)

<details>
<summary>Mobile interface</summary>

<img src="assets/screenshots/storage-mobile.png" width="390" alt="Mobile interface" />

</details>

<details>
<summary>Dark theme</summary>

![Dark theme](assets/screenshots/storage-dark.png)

</details>

[License](LICENSE)
