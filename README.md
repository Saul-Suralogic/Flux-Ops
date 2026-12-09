# Flux Ops

Sistema de punto de venta, inventario y gestión de tiendas físicas. Electron, React, TypeScript y SQLite mediante sql.js.

## Desarrollo

```sh
npm install
npm run build:main
npm run dev
```

Para construir: `npm run build`. Para generar el instalador configurado actualmente para Windows: `npm run dist`. Linux y ARM64 son objetivos pendientes de validación.

## Datos locales

La aplicación utiliza `app.getPath('userData')` para guardar `cafeteria.db` (nombre heredado) e imágenes en `product_images/`. Realiza una copia de seguridad de los datos locales antes de importar o modificar información. No confundas los archivos de datos del repositorio con los datos de la aplicación.

El proceso principal expone operaciones mediante `preload.ts` y `window.api`. Las imágenes locales se sirven mediante `local-image://`.

El comando `npm run dev` activa `SALES_IMPORT_ONLY=1`, que restringe determinadas escrituras. La integración con Firebase y los scripts históricos se encuentran en revisión. Algunos scripts CLI todavía requieren better-sqlite3, que ya no forma parte de las dependencias instaladas; no se garantiza su funcionamiento.

## Desarrollo del proyecto

Los cambios se prueban en `develop` antes de integrarse en `main`. La migración a PostgreSQL y la compilación para Linux se realizarán en fases posteriores. No guardar credenciales ni nuevas bases de datos locales en Git.
