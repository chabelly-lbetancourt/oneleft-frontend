# OneLeft · Frontend y Android

[![lint](https://github.com/chabelly-lbetancourt/oneleft-frontend/actions/workflows/lint.yml/badge.svg?branch=dev)](https://github.com/chabelly-lbetancourt/oneleft-frontend/actions/workflows/lint.yml)

**OneLeft** conecta planes para las próximas horas que tienen plazas libres («falta uno») con personas cercanas que pueden unirse en tiempo real.

## Contenido

Aplicación web **Angular** con **PrimeNG** y **Tailwind CSS**, empaquetada como app nativa de **Android** con **Capacitor** a partir del mismo código.

**Stack:** Angular 22 (sin Zone.js, con signals) · PrimeNG 22 · Tailwind CSS 4 · Transloco (es/en) · angular-auth-oidc-client · Capacitor · Android · Vitest · Playwright · SonarQube

**IDE recomendado:** WebStorm (Android Studio para compilar la app de Android)

## Cómo ejecutarlo

Requisitos: Node 24 LTS (versión fijada en [`.nvmrc`](.nvmrc); con nvm basta `nvm use`).

```bash
npm install
npm start                      # http://localhost:4200
npm test -- --watch=false      # tests unitarios con Vitest
npm run build                  # build de producción en dist/oneleft
```

### Tests de extremo a extremo (Playwright)

Recorren la app completa (login, perfil, publicar, planes cercanos y unirse) en español y en inglés contra el
Docker Compose de `oneleft-infra`, clonado junto a este repositorio. Los usuarios de prueba salen del realm de
desarrollo. En la CI se ejecutan en cada PR hacia `pre` con las imágenes `:pre` de GHCR; si fallan, el artefacto
`e2e-report` guarda capturas, vídeos y trazas.

```bash
# Backend con la configuración de los tests (imágenes locales; sin variables, las :pre de GHCR)
ONELEFT_IMAGES=oneleft/ ONELEFT_IMAGE_TAG=dev docker compose -f ../oneleft-infra/docker/compose.yaml \
  -f e2e/compose.e2e.yaml --profile backend up -d --no-build --wait
npx playwright install chromium   # solo la primera vez
npm run e2e                       # usa ng serve si está en marcha; si no, sirve dist/ (ng build --configuration development)
```

## Organización

```
src/app/                 alias
├── core/                @core/…        servicios de toda la app
│   ├── api/             clientes de los servicios a través del gateway
│   ├── auth/            OpenID Connect con Keycloak (PKCE) y sesión como signals
│   ├── geo/             ubicación aproximada: se redondea antes de salir del dispositivo
│   ├── i18n/            idioma activo, cargador de traducciones, títulos y errores de la API traducidos
│   ├── photos/ push/    fotos de perfil, avisos Web Push y avisos de la app Android (Firebase)
│   ├── realtime/        streams SSE y WebSocket del chat
│   └── theme/           tema de PrimeNG con el naranja de marca
├── components/          @components/…  un componente reutilizable por carpeta (.ts, .html y .scss)
├── features/            @features/…    las páginas, una carpeta por funcionalidad
├── layout/              @layout/…      cabeceras, barras y layouts de las páginas
└── shared/              @shared/…      modelos y utilidades sin estado
src/environments/        @env/…         configuración de cada entorno
src/testing/             @testing/…     ayudas de los tests unitarios
public/i18n/                            traducciones es.json y en.json
```

**Imports:** el código de otra carpeta se importa con su alias, definido en `tsconfig.json`
(`import { SocialApi } from '@core/api/social-api'`); solo los ficheros de la misma carpeta usan `./`. ESLint rechaza
los imports con `../` dentro de `src/app`.

| Ruta | Pantalla | Sesión |
|---|---|---|
| `/` | Inicio: tus próximos planes y planes cerca | Opcional |
| `/profile` | Mi perfil (HU-002) | Obligatoria |
| `/plans/new` | Publicar un plan (HU-003) | Obligatoria |
| `/plans/:id` | Detalle de un plan | Obligatoria |
| `/trusted/:token` | Plan compartido con un contacto de confianza (HU-034): solo lectura, sin indexar y sin `Referer` | No |

- **PrimeNG** aporta los componentes (botones, etiquetas, avatares, tablas, formularios) con un tema propio
  basado en Aura y el naranja de marca ([`core/theme/oneleft-preset.ts`](src/app/core/theme/oneleft-preset.ts)).
- **Tailwind CSS 4** se encarga del diseño y la maquetación *mobile-first*. El plugin `tailwindcss-primeui`
  expone los colores de PrimeNG como utilidades de Tailwind (`bg-primary`, `text-muted-color`...).
- PrimeNG va en su propia capa CSS (`primeng`) para que las utilidades de Tailwind puedan sobrescribirlo.

## Idiomas (HU-022)

- **Transloco** traduce en tiempo de ejecución: un único bundle para la web y Android, y se cambia de idioma sin
  recargar la página.
- Los textos están en `public/i18n/es.json` y `en.json` (mismas claves). Actividades, niveles y errores de la API se
  traducen a partir de sus códigos.
- **Idioma inicial:** el elegido antes (guardado en `localStorage`); si no, el del navegador o dispositivo; y si no,
  español. El login de Keycloak recibe `ui_locales` y sale en el mismo idioma.
- **El código va en inglés** (ver [CONTRIBUTING.md](CONTRIBUTING.md)); ningún texto visible se escribe en las
  plantillas.

## Entornos

| Rama | Entorno | Configuración de build | API y Keycloak |
|---|---|---|---|
| `dev` | dev (local) | `development` | `environment.ts`: `localhost:8080` y `localhost:8180` |
| `pre` | pre (*staging*) | `pre` | `environment.pre.ts`: mismo origen que la web (`/api`, `/auth`) |
| `main` | pro | `production` | `environment.pro.ts`: mismo origen que la web (`/api`, `/auth`) |

```bash
npx ng build --configuration pre                                        # web de pre
npx ng build --configuration pre --define "ONELEFT_ORIGIN='https://…'"  # app Android contra pre
```

## Imagen Docker

La web se publica como imagen, igual que los microservicios: **nginx sin privilegios** (puerto 8080) sirviendo la
build. En AWS Lightsail va detrás de Caddy, que da HTTPS y envía `/api` al gateway y `/auth` a Keycloak en el mismo
origen.

- **Rutas de la app:** cualquier ruta que no sea un fichero (`/plans/…`, `/profile`) abre la app.
- **Caché:** de un año para los ficheros con *hash*; sin caché para `index.html`, las traducciones y el
  *service worker* de los avisos, para que una versión nueva llegue a todos a la vez.
- **Enlaces de confianza (HU-034):** `/trusted/…` lleva un secreto en la ruta, así que nginx no lo escribe en su
  registro de accesos y responde con `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow` y
  `Cache-Control: no-store`.
- **Cabeceras y salud:** cabeceras de seguridad y `/healthz` para las comprobaciones de salud.

El `Dockerfile` compila la web en una primera etapa y nginx la sirve en la segunda. `CONFIGURATION` elige la
configuración de Angular: `development` (stack local, API en `localhost:8080`), `pre` o `production` (mismo origen que
`/api` y `/auth`, detrás de Caddy). La licencia de PrimeUI entra como **secreto de BuildKit**, así que nunca queda en
una capa de la imagen: vale el `.env` (`PRIMEUI_LICENSE=…`) o un fichero con la clave sola. Sin ella, la imagen se
construye igual pero la app muestra el aviso de licencia de PrimeNG.

```bash
docker build --build-arg CONFIGURATION=development --secret id=primeui,src=.env -t oneleft/web:dev .
docker run --rm -p 4200:8080 oneleft/web:dev   # http://localhost:4200, con el stack local arrancado
```

La CI construye la imagen con el secreto `PRIMEUI_LICENSE` del repositorio, la prueba en cada ejecución y publica
`ghcr.io/chabelly-lbetancourt/oneleft-web` con `:pre` desde `pre` y `:latest` desde `main` (además de `:sha-…`).

Con `pre` o `production` y sin Caddy delante se ve la web, pero sin API ni inicio de sesión: en el mismo origen no
hay `/api` ni `/auth`.

## App Android

La app de Android es la misma compilación de Angular empaquetada con **Capacitor 8** (`android/`,
`es.upm.miw.oneleft`). Lo que cambia dentro de la app:

- **Login en el navegador del sistema** (Custom Tabs): Keycloak, Google y el registro no se abren en el WebView,
  porque Google no permite iniciar sesión en uno. Keycloak vuelve a la app por el *deep link* `oneleft://callback`.
- **Compartir** abre la hoja nativa de Android (`@capacitor/share`); el WebView no tiene Web Share API.
- La sesión se guarda en `localStorage` para que sobreviva al cerrar la app.
- **Menú inferior** (HU-072, [`layout/tab-bar`](src/app/layout/tab-bar)): Inicio, Cerca, Publicar (en el centro),
  Actividad y Perfil, por encima de la barra de navegación del sistema. Solo con sesión, y se oculta en el chat, al
  publicar y al iniciar sesión; publicar deja de ser la barra fija del inicio y de «Planes cerca». La web sigue con su
  cabecera.
- **WebView mínimo: Android System WebView 119** (`android.minWebViewVersion` en
  [`capacitor.config.ts`](capacitor.config.ts)). Es el Chrome más antiguo para el que compila Angular 22 (su
  *baseline widely available*), y el CSS de la app (`oklch`, `color-mix` y Tailwind CSS 4) necesita al menos la 111.
  Con un WebView anterior la app no se abre a medias y sin estilos: Capacitor muestra
  [`public/webview-update.html`](public/webview-update.html) (`server.errorPath`), una página estática en español e
  inglés que pide actualizar «Android System WebView» desde Play Store. Esa página no usa el bundle de Angular ni
  CSS moderno; Capacitor también la muestra si la página principal de la app no llega a cargarse.

- **Avisos con la app cerrada** (frontend#55, ver más abajo): alguien se apunta a tu plan o sale de él, te toca plaza
  de la lista de espera, un recordatorio o un plan cerca. Llegan por Firebase Cloud Messaging
  (`@capacitor/push-notifications`) en lugar de Web Push.

Requisitos: Android Studio (o el SDK de Android con `ANDROID_HOME`) y Java 21.

```bash
npm run android:local   # build de desarrollo, copia al proyecto Android y adb reverse de 8080, 8180 y 7070
npm run android:apk     # APK de depuración en android/app/build/outputs/apk/debug/
npm run android:open    # abre el proyecto en Android Studio
```

En el emulador o en un móvil conectado por USB, `adb reverse` hace que `localhost:8080` (API), `localhost:8180`
(Keycloak) y `localhost:7070` (almacenamiento de las fotos de perfil, HU-020) lleguen al Docker Compose del Mac. La CI genera el APK como artefacto en cada ejecución.

### Avisos con la app cerrada (Firebase Cloud Messaging)

- **Cuándo se pide el permiso:** nunca al abrir la app. Justo después de publicar un plan o de apuntarse a uno (o a su
  lista de espera), la página del plan explica para qué sirven los avisos y ofrece activarlos; solo entonces Android 13+
  muestra su diálogo de permiso. Con "Ahora no", o si se rechaza el permiso, la app sigue igual y no vuelve a
  preguntar; los avisos se activan o desactivan cuando se quiera en los ajustes de avisos ("Avisos en este móvil").
- **Registro del dispositivo:** con los avisos activados, cada inicio de sesión registra el token de Firebase en el
  servicio `notifications` (`PUT /api/v1/notifications/push/devices`, con el idioma de la app), igual que cuando
  Firebase lo renueva o cambia el idioma. Al cerrar sesión, primero se borra (`DELETE …/push/devices?token=`) mientras
  el token de Keycloak sigue valiendo, y después Firebase lo invalida.
- **Al tocar un aviso** se abre su plan (`/plans/{planId}`), aunque fuera el aviso el que abrió la app. Con la app
  abierta, Android no pinta la notificación: el aviso llega por SSE como siempre.
- **`google-services.json` no se versiona** (`.gitignore`). Para compilar una app que reciba avisos, descárgalo de la
  consola de Firebase (proyecto de OneLeft → Configuración del proyecto → app Android `es.upm.miw.oneleft` →
  `google-services.json`) y déjalo en `android/app/` **antes** de `npm run build` (o `npm run android:local`): el build
  lo detecta y define `ONELEFT_FCM=true` (`scripts/ng-with-license.mjs`). Sin él, Gradle compila igual
  (`android/app/build.gradle` no aplica el plugin de Google Services) y la app **oculta** la opción de avisos con la
  app cerrada: no se llama nunca al plugin, porque sin Firebase inicializado `register()` y `unregister()` lanzan una
  excepción en el hilo nativo que cierra la app. Así compila la CI el APK.
- **Al cerrar sesión**, Firebase solo invalida el token si se recibió en esa misma ejecución de la app (es la prueba
  de que Firebase funciona). Si el dispositivo no tiene Google Play services, Firebase no da token y la opción vuelve
  a mostrarse desactivada.
- El servidor necesita además la cuenta de servicio de Firebase (`FCM_CREDENTIALS_FILE` en `oneleft-backend`); sin
  ella acepta los dispositivos pero no envía nada.

El icono y la pantalla de arranque se generan a partir de `assets/`, que a su vez dibuja
[`scripts/generate-app-assets.mjs`](scripts/generate-app-assets.mjs) con la identidad de OneLeft:

```bash
node scripts/generate-app-assets.mjs
npx capacitor-assets generate --android --iconBackgroundColor '#fff6ed' \
  --splashBackgroundColor '#fafaf9' --splashBackgroundColorDark '#1c1917'
```

## Licencia de PrimeNG

Desde la versión 22, PrimeNG necesita una clave de la **PrimeUI Community License** (gratuita para estudiantes
en proyectos propios). La clave **no se guarda en el repositorio**: se inyecta al compilar.

`npm start`, `npm run build` y `npm run watch` la pasan a Angular (`--define`) desde la variable de entorno
`PRIMEUI_LICENSE` o desde un fichero `.env` junto a `package.json`, que Git ignora:

```bash
echo "PRIMEUI_LICENSE=<clave>" > .env   # una sola vez
npm start
```

En GitHub Actions se lee del secreto `PRIMEUI_LICENSE`. Sin clave, la app funciona pero muestra el aviso
«Invalid PrimeUI License» (script: [`scripts/ng-with-license.mjs`](scripts/ng-with-license.mjs)).

## Proyecto

| Repositorio | Contenido |
|---|---|
| [oneleft-backend](https://github.com/chabelly-lbetancourt/oneleft-backend) | Microservicios Spring Boot |
| [oneleft-frontend](https://github.com/chabelly-lbetancourt/oneleft-frontend) | App web Angular y app Android con Capacitor |
| [oneleft-infra](https://github.com/chabelly-lbetancourt/oneleft-infra) | Docker Compose, despliegue en AWS Lightsail y observabilidad |
| [oneleft-docs](https://github.com/chabelly-lbetancourt/oneleft-docs) | Memoria del TFM y documentación del proceso |

Tablero Kanban: [OneLeft · TFM](https://github.com/users/chabelly-lbetancourt/projects/4) · Normas de trabajo: [CONTRIBUTING.md](CONTRIBUTING.md)

---
Trabajo Fin de Máster · Máster Universitario en Ingeniería Web · ETSISI · Universidad Politécnica de Madrid
