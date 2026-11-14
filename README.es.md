# Timepost Files

[English](README.md) · [Русский](README.ru.md) · [Español](README.es.md)

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white)
![TypeScript 6.0](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![REST API](https://img.shields.io/badge/API-REST-00897B)
![PWA](https://img.shields.io/badge/UI-PWA-5A0FC8)

Almacenamiento privado de archivos con interfaz de gestión, metadatos en PostgreSQL y soporte para Cloudflare R2 / S3, Yandex Disk y almacenamiento local. Incluye un servidor S3 propio para desarrollo local.

## Tecnologías

![Cloudflare R2](https://img.shields.io/badge/Cloudflare-R2-F38020?logo=cloudflare&logoColor=white)
![S3 API](https://img.shields.io/badge/Storage-S3_API-569A31)
![OpenAPI](https://img.shields.io/badge/API-OpenAPI-6BA539?logo=openapiinitiative&logoColor=white)
![Sharp](https://img.shields.io/badge/Media-Sharp-99CC00)

AWS SDK for S3 · ffprobe · HTML / CSS.

## API y desarrollo local

[OpenAPI](openapi.json) describe las capacidades, el acceso privado a archivos,
las cargas PUT/multipart, las referencias de publicaciones y las políticas de
almacenamiento. Las cargas usan el proveedor activo; los perfiles conservados
permiten acceder a archivos anteriores. Las nuevas cargas S3 mediante la API
también guardan el bucket; el borrado rechaza un bucket distinto del configurado.
Los registros antiguos sin bucket necesitan conservar su configuración original.

```sh
make start       # API independiente, PostgreSQL y worker
make start-s3    # servidor S3 propio para desarrollo
npm test
```

El servidor S3 propio implementa una parte de S3, no todas las funciones de
AWS S3, Cloudflare R2 o los servicios de Yandex. Los adaptadores de nube necesitan
credenciales y almacenamiento del proveedor correspondiente.

## Capturas de pantalla

![Interfaz de escritorio](assets/screenshots/storage-desktop.png)

<details>
<summary>Interfaz móvil</summary>

<img src="assets/screenshots/storage-mobile.png" width="390" alt="Interfaz móvil" />

</details>

<details>
<summary>Tema oscuro</summary>

![Tema oscuro](assets/screenshots/storage-dark.png)

</details>

[Licencia](LICENSE)
