# Catálogo personal de listados .lst (app-listers) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** App Android que muestra, como catálogo con carátulas, las 6 colecciones del usuario a partir de sus archivos `.lst`, funcionando sin internet.

**Architecture:** HTML/JS vanilla con módulos ES (sin framework, sin dependencias de ejecución). La lógica (parser, nombres, catálogo, almacenamiento, carátulas) vive en módulos puros probados con `node --test`; la interfaz es una sola página con rutas por hash. Capacitor la empaqueta en Android y GitHub Actions compila el APK (el entorno de trabajo no tiene red para `npm install`).

**Tech Stack:** JS (ES modules), Node 22 `node:test`, IndexedDB, Capacitor 6 (Android), GitHub Actions, Playwright (ya instalado en Python) solo para la prueba de humo visual.

**Spec:** `docs/superpowers/specs/2026-12-04-catalogo-lst-design.md`

## Global Constraints

- Raíz del repositorio: `/home/claude/catalogo` (se publicará como `app-listers`).
- Interfaz y textos en español. Cero fuentes ni scripts remotos: debe verse y funcionar sin internet.
- Sin Supabase ni cuentas ni llaves de API. Carátulas: Jikan (anime), TVMaze (series y novelas), Wikipedia REST (películas); juegos y programas con portada generada.
- Modo oscuro por defecto con modo claro; aspecto aplicando la skill `frontend-design`.
- Archivos de 0 B se muestran como "sin descargar" y no cuentan como tenidos.
- Los 6 `.lst` de ejemplo se copian a `www/lists/` con nombres `animes.lst`, `marvel.lst` (usar el más reciente, `92c2ea6e-Marvel__HD_.lst`), `dc.lst`, `novelas.lst`, `juegos.lst`, `programas.lst`.
- Cifras que deben cuadrar con el pie de cada listado: Animes 1531 archivos / 589,133,745,003 B · Novelas 128 / 84,974,826,659 · DC 392 / 622,866,961,639 · Programas 38 / 71,743,648,856 · Marvel 666 / 1,155,268,166,580 · Juegos 54 / 281,428,068,600.
- Commits frecuentes, mensajes en inglés tipo `feat: ...`.

## Review Focus

1. Carpeta con todos los archivos en 0 B (X-Men 1992 dentro de X-Men'97; Cloak & Dagger casi entero) → estado `empty`, etiqueta "sin descargar", no suma a "tengo".
2. Nombres con `�`, `’` o carpeta con espacio inicial (`Marvel Ultimate Alliance 3 The Black Order\ DLC\`, `Luigi’s Mansion 3 [Luigi’s Mansion 3\`) → no rompen el parser ni la búsqueda; `luigi` encuentra el juego.
3. Archivo cargado que no es un listado (vacío, sin cabecera ni líneas de carpeta) → mensaje de error y la colección anterior queda intacta.
4. Detective Conan: ceros a la izquierda, episodios decimales (`1076.5`, `1203.5`), huecos y archivos `.mp4`/`.ts` → rangos correctos, no 1,200 filas.
5. Cargar el mismo `.lst` dos veces o uno con nombre no reconocido → reemplaza (no duplica) y pregunta la colección; la carátula elegida a mano sobrevive a la recarga porque el id del título es estable.

---

## Estructura de archivos

```
package.json                      scripts: test, serve; "type": "module"
capacitor.config.json
.github/workflows/build-apk.yml
www/index.html                    shell único
www/css/app.css
www/js/parser.js                  decodeBytes, parseLst
www/js/titles.js                  cleanTitle, parseEpisode, parseNsp
www/js/catalog.js                 buildCatalog, collectionFromFilename, episodeRanges, searchItems, itemId
www/js/store.js                   createStore, memoryAdapter, idbAdapter
www/js/cover-art.js               generatedCover (portada generada)
www/js/ui.js                      pantallas (Inicio, Colección, Detalle, Ajustes)
www/js/importer.js                importLst (cargar .lst)
www/js/app.js                     arranque, rutas, tema
www/js/covers.js                  (fase 2) fuentes, cola, candidatos
www/lists/*.lst + manifest.json
tests/*.test.js · tests/fixtures/*.lst
```

---

### Task 1: Esqueleto y parser de listados

**Files:** Create `package.json`, `www/js/parser.js`, `tests/parser.test.js`, `tests/fixtures/*.lst` (los 6 listados con los nombres de arriba); `git init`.

**Interfaces:**
- Produces: `type Dir = { name: string, dirs: Map<string, Dir>, files: {name: string, size: number}[], count: number, bytes: number }` (`count`/`bytes` recursivos).
- Produces: `decodeBytes(buf: ArrayBuffer | Uint8Array): string` — UTF‑8 estricto; si falla, `windows-1252`.
- Produces: `parseLst(text: string): { root: Dir, footer: { files: number, bytes: number } | null }` — lanza `Error('no-es-listado')` si no hay ninguna línea de carpeta ni de archivo con tamaño.

- [ ] **Step 1: Escribir la prueba que falla.** `parser.test.js`: por cada una de las 6 colecciones, `parseLst(fs.readFileSync(fixture,'utf8')).root` tiene `count` y `bytes` iguales a las cifras de Global Constraints y a `footer`. Más: `parseLst('hola')` lanza `no-es-listado`; el pie `total siz1,155,268,166,580` (sin la "e") se lee; la carpeta `Marvel Ultimate Alliance 3 The Black Order\ DLC\` crea el hijo `DLC` (nombre recortado) dentro de `Marvel Ultimate Alliance 3 The Black Order`; los archivos sin carpeta (`NX.latest.zip`) quedan en `root.files`; `decodeBytes` de los bytes `Tr\xE1iler` devuelve `Tráiler`.
- [ ] **Step 2: Ejecutar `node --test tests/parser.test.js` y comprobar que falla** (módulo no existe).
- [ ] **Step 3: Implementar `parser.js`.** Línea que empieza con espacio = archivo (`/^\s+(.+?)\s{2,}([\d,]+)\s*$/`; si no hay tamaño, tamaño 0); línea sin espacio = carpeta (separar por `\`, recortar cada parte, crear la ruta); ignorar cabecera, guiones y vacías; el archivo cuelga de la última carpeta vista.
- [ ] **Step 4: Ejecutar las pruebas; todas pasan.**
- [ ] **Step 5: Commit** `feat: parse .lst listings`.

### Task 2: Nombres, episodios y juegos

**Files:** Create `www/js/titles.js`, `tests/titles.test.js`.

**Interfaces:**
- Produces: `cleanTitle(raw: string): { title: string, year: number | null, years: string | null, season: number | null, version: string | null }`.
- Produces: `parseEpisode(fileName: string): { isVideo: boolean, season: number | null, episode: number | null }`.
- Produces: `parseNsp(fileName: string): { base: string, titleId: string | null, kind: 'base' | 'update' | 'dlc', version: string | null }`.

- [ ] **Step 1: Pruebas que fallan.** `cleanTitle`: `"Marvel's Cinematic Universe [2008-2024]"` → título `Marvel's Cinematic Universe`, `years '2008-2024'`, `year 2008`; `"01. Iron-Man [2008] [IMAX HD]"` → `Iron-Man`, 2008; `"04.1 Marvel One-Shot_ The Consultant [2011] [HD]"` → `Marvel One-Shot: The Consultant`; `"DAN DA DAN [Temporada 2] [2025] [HD]"` → `DAN DA DAN`, season 2, year 2025; `"DB Browser (SQLite) v3.13.1"` → título `DB Browser (SQLite)`, version `3.13.1`; `"Black Clover [2017-2021] [HD]"` → `Black Clover`. `parseEpisode`: `Black Clover - S01E001 [Dual 1080p].mkv` → s1 e1; `Detective Conan - 0123 [HD].mkv` → season null, e123; `2x01 Spy x Family.mkv` → s2 e1; `Marvels.the.Punisher.S02E03.1080p.PGD..mkv` → s2 e3; `Detective Conan - 1076.5 [HD].mkv` → e1076.5; `X.jpg` y `.srt` → `isVideo false`. `parseNsp`: `Balatro [0100CD801CE5E000][v0].nsp` → base; `Balatro [0100CD801CE5E800][v524288][1.0.8].nsp` → update, version `1.0.8`; `EA Sports FC 27 (DLC).nsp` → dlc; `Pokemon Sword.nsp` → base. Regla de titleId: últimos 3 hex `000` base, `800` update, otro dlc.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar.** `_ ` seguido de espacio → `: `; quitar etiquetas entre corchetes (calidad, sitio, temporada, años), prefijos de orden `NN.`/`NN.N`; recortar espacios dobles.
- [ ] **Step 4: Pruebas en verde.**
- [ ] **Step 5: Commit** `feat: title, episode and nsp name parsing`.

### Task 3: Constructor del catálogo

**Files:** Create `www/js/catalog.js`, `tests/catalog.test.js`.

**Interfaces:**
- Consumes: `Dir`, `cleanTitle`, `parseEpisode`, `parseNsp`.
- Produces: `type CollectionKey = 'animes'|'marvel'|'dc'|'novelas'|'juegos'|'programas'`.
- Produces: `type Season = { label: string, number: number | null, episodes: number, bytes: number, emptyFiles: number, ranges: string[] }`.
- Produces: `type Item = { id: string, collection: CollectionKey, kind: 'series'|'movie'|'game'|'program'|'tool', title: string, year: number | null, years: string | null, group: string | null, version: string | null, seasons: Season[], files: number, bytes: number, emptyFiles: number, status: 'complete'|'partial'|'empty', details?: { base: number, updates: number, dlc: number, latestVersion: string | null } }`.
- Produces: `buildCatalog(root: Dir, collection: CollectionKey): Item[]`; `collectionFromFilename(name: string): CollectionKey | null`; `episodeRanges(nums: number[]): string[]`; `searchItems(items: Item[], query: string): Item[]`; `itemId(collection, title, year): string` (estable: `animes:black-clover:`).

Reglas: animes/novelas → carpeta de primer nivel = serie, subcarpetas (aplanadas, también `Especiales`) = temporadas, sin subcarpetas = una temporada "Única". marvel/dc → carpeta de primer nivel = `group` (`Series [HD]` → `Series`), de segundo nivel = título; es `series` si tiene temporadas/`[Temporada` o ≥2 vídeos con episodio, si no `movie`; carpetas anidadas dentro (X-Men'97 → X-Men 1992) se aplanan como temporadas. juegos → carpeta = juego con `details`; archivos sueltos = `tool`. programas → carpeta = programa con `version`; archivos sueltos = `tool`. `status`: `empty` si todos los archivos pesan 0, `partial` si algunos, si no `complete`.

- [ ] **Step 1: Pruebas que fallan** (con los fixtures): `buildCatalog` de Marvel tiene 5 grupos y la película `Iron-Man` (2008) es `movie` con `status complete`; `X-Men'97 [Temporada 1]` es `series` con una temporada "X-Men [Temporada 1] [1992]" de estado `empty`; DC contiene `Arrow` con 8 temporadas y `group 'Series'`; Animes `Detective Conan` tiene `ranges` que cubren 1–1210 con `1076.5` y `1203.5` representados y ninguna lista de más de 40 rangos; Juegos: `Balatro` tiene `details {base:1, updates:1, dlc:0, latestVersion:'1.0.8'}`, `NX.latest.zip` es `tool`; `Marvel Ultimate Alliance 3 The Black Order` cuenta su subcarpeta DLC en `details.dlc`; Programas: `DB Browser (SQLite)` con `version '3.13.1'`. `episodeRanges([1,2,3,5,6,9])` → `['1-3','5-6','9']`. `collectionFromFilename('Animes (HD).lst')` → `animes`, `'Juegos (NS).lst'` → `juegos`, `'raro.lst'` → `null`. `searchItems` ignora acentos y mayúsculas (`"luigi"` encuentra `Luigi’s Mansion 3`). Suma de `files` de todos los `Item` + archivos sueltos = `root.count` en cada colección.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar** siguiendo las reglas de arriba; `episodeRanges` agrupa enteros consecutivos y deja los decimales como valores sueltos.
- [ ] **Step 4: Pruebas en verde.**
- [ ] **Step 5: Commit** `feat: build catalog items per collection`.

### Task 4: Almacenamiento

**Files:** Create `www/js/store.js`, `tests/store.test.js`.

**Interfaces:**
- Produces: `type KV = { get(k: string): Promise<any>, set(k: string, v: any): Promise<void>, del(k: string): Promise<void>, keys(): Promise<string[]> }`; `memoryAdapter(): KV`; `idbAdapter(dbName = 'app-listers'): KV` (solo navegador; acepta `Blob`).
- Produces: `createStore(kv: KV)` con `saveCollection(key: CollectionKey, items: Item[], meta: { fileName: string, loadedAt: number }): Promise<void>`, `loadCollection(key): Promise<{ items: Item[], meta } | null>`, `loadAll(): Promise<Record<CollectionKey, { items: Item[], meta }>>`, `setCover(id: string, cover: { blob: Blob | null, source: 'jikan'|'tvmaze'|'wikipedia'|'manual'|'none' }): Promise<void>`, `getCover(id): Promise<{ blob: Blob | null, source: string } | null>`, `getTheme()/setTheme('dark'|'light')`.

- [ ] **Step 1: Pruebas que fallan** con `memoryAdapter`: guardar y leer una colección devuelve los mismos ítems; recargar la misma colección **reemplaza** (no duplica); `setCover` de un id sobrevive a `saveCollection` de su colección; `getCover` de un id desconocido es `null`.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar.** Claves `col:<key>`, `cover:<id>`, `theme`. `idbAdapter` con un almacén `kv` y `get/put/delete/getAllKeys`.
- [ ] **Step 4: Pruebas en verde.**
- [ ] **Step 5: Commit** `feat: storage layer with IndexedDB adapter`.

### Task 5: Interfaz del catálogo (fase 1)

**Files:** Create `www/index.html`, `www/css/app.css`, `www/js/cover-art.js`, `www/js/ui.js`, `www/js/app.js`, `www/lists/*.lst`, `www/lists/manifest.json`, `tests/cover-art.test.js`, `tests/smoke.py`. **Antes de escribir CSS/HTML, invocar la skill `frontend-design`** y seguir su guía (estilo cine oscuro, tipografía del sistema con jerarquía marcada, cuadrícula de carátulas grandes, buscador fijo arriba, toques de al menos 44 px, safe-area).

**Interfaces:**
- Consumes: `buildCatalog`, `searchItems`, `createStore`, `idbAdapter`, `parseLst`, `decodeBytes`.
- Produces: `generatedCover(title: string, kind: Item['kind']): { hue: number, initials: string, icon: string }` (determinista por título).
- Rutas por hash: `#/` Inicio (6 mosaicos con cantidad de títulos, archivos y tamaño en GB/TB), `#/c/<colección>` (buscador, secciones por `group`, tarjetas), `#/i/<id>` (detalle: temporadas con episodios, rangos, tamaño, insignia "sin descargar"; juegos: base/actualizaciones/DLC y última versión), `#/ajustes` (tema, "Cargar .lst", por colección: archivo y fecha de carga).
- Primera ejecución: importa `www/lists/manifest.json` (`{ animes: 'lists/animes.lst', ... }`) al almacén; después se lee del almacén.

- [ ] **Step 1: Prueba que falla** `cover-art.test.js`: `generatedCover('Loki','series')` es igual en dos llamadas, `initials 'L'`; `generatedCover('Black Clover','series').initials === 'BC'`; `hue` entre 0 y 359; juegos y programas devuelven `icon` distinto de series.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar `cover-art.js`, luego HTML/CSS/`ui.js`/`app.js`** como se describe arriba, con el tema guardado en `store.getTheme()`.
- [ ] **Step 4: Prueba de humo visual** `tests/smoke.py`: arranca `python3 -m http.server -d www`, con Playwright (móvil 390×844, oscuro y claro) comprueba: 6 mosaicos en Inicio; en `#/c/marvel` aparece `Iron-Man`; escribir `loki` deja resultados y quita `Iron-Man`; `#/c/animes` → `Detective Conan` muestra rangos (no más de 40 filas de episodio visibles); `X-Men'97` muestra "sin descargar"; sin errores en consola; guardar capturas en `tests/shots/`. Ejecutar `python3 tests/smoke.py` y revisar las capturas.
- [ ] **Step 5: Ejecutar todas las pruebas (`node --test tests`) y el humo; todo verde.**
- [ ] **Step 6: Commit** `feat: catalog UI with six collections`.

### Task 6: Cargar un .lst nuevo

**Files:** Create `www/js/importer.js`, `tests/importer.test.js`; Modify `www/js/ui.js`, `www/js/app.js` (botón en Ajustes y en Inicio).

**Interfaces:**
- Consumes: `decodeBytes`, `parseLst`, `buildCatalog`, `collectionFromFilename`, `createStore`.
- Produces: `importLst(file: { name: string, bytes: Uint8Array }, store, chooseCollection: () => Promise<CollectionKey | null>): Promise<{ ok: true, collection: CollectionKey, items: number } | { ok: false, reason: 'no-es-listado' | 'cancelado' }>`.

- [ ] **Step 1: Pruebas que fallan** (`memoryAdapter`): `Marvel (HD).lst` válido → `ok`, colección `marvel`, y la colección se reemplaza; nombre `raro.lst` → llama a `chooseCollection` y usa su respuesta; si devuelve `null` → `cancelado` sin tocar nada; texto `hola` → `no-es-listado` y la colección previa sigue igual; cargar dos veces el mismo listado deja el mismo número de ítems.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar `importLst` y conectar el botón** (input `file`, diálogo propio para elegir la colección, aviso de éxito o error; sin `alert`).
- [ ] **Step 4: Pruebas en verde y humo actualizado** (cargar un `.lst` desde Playwright cambia el recuento mostrado).
- [ ] **Step 5: Commit** `feat: import a new .lst per collection`.

### Task 7: Compilación del APK y entrega de la fase 1

**Files:** Create `capacitor.config.json`, `.github/workflows/build-apk.yml`, `README.md`; Modify `package.json` (dependencias de Capacitor, solo declaradas).

**Interfaces:** `capacitor.config.json`: `appId 'com.applisters.catalogo'`, `appName 'Mi Catálogo'`, `webDir 'www'`, `plugins.CapacitorHttp.enabled true`. El flujo de trabajo: en push a `main` y a mano, Node 20, Java 17, `npm install`, `npx cap add android`, `npx cap sync android`, `./gradlew assembleDebug`, sube el APK como artefacto `app-listers-debug`.

- [ ] **Step 1: Escribir la configuración y el flujo de trabajo.** Validar el YAML con `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/build-apk.yml'))"` y el JSON con `node -e "JSON.parse(require('fs').readFileSync('capacitor.config.json'))"`; ambos sin error.
- [ ] **Step 2: Entrega.** Preguntar al usuario en qué cuenta de GitHub crear `app-listers` (hay dos conocidas: `LuisARF04` y `valkyrcita`). Si `gh` puede crear y empujar, hacerlo y esperar la compilación; si no, enviar el repositorio comprimido con `SendUserFile` y explicar cómo subirlo.
- [ ] **Step 3: Commit** `chore: Android build pipeline`.

### Task 8: Carátulas (fase 2)

**Files:** Create `www/js/covers.js`, `tests/covers.test.js`; Modify `www/js/ui.js` (mostrar carátula, botón "Cambiar carátula" con buscar otra coincidencia o elegir de la galería, progreso de descarga en Ajustes).

**Interfaces:**
- Consumes: `Item`, `createStore`.
- Produces: `type Fetcher = (url: string) => Promise<{ ok: boolean, status: number, json(): Promise<any>, blob(): Promise<Blob> }>`.
- Produces: `coverSourceFor(item: Item): 'jikan' | 'tvmaze' | 'wikipedia' | null` (animes → jikan; series de otras colecciones y novelas → tvmaze; `movie` → wikipedia; juegos y programas → `null`).
- Produces: `findCoverUrl(item: Item, fetcher: Fetcher): Promise<{ url: string, source: string } | null>`; `searchCandidates(item: Item, fetcher: Fetcher): Promise<{ title: string, year: number | null, url: string, source: string }[]>`.
- Produces: `createCoverQueue({ fetcher, store, intervalMs = 1100, onProgress }): { enqueue(items: Item[]): void, pause(): void, resume(): void }` — procesa de uno en uno respetando `intervalMs` (Jikan: 3/s y 60/min); guarda `setCover(id, { blob, source })`; los no encontrados se guardan con `source 'none'` y no se reintentan hasta cambio manual; nunca pisa un `manual`.

- [ ] **Step 1: Pruebas que fallan** con un `fetcher` falso: `coverSourceFor` según la tabla; `findCoverUrl` de `Black Clover` (animes) pide `https://api.jikan.moe/v4/anime?q=Black%20Clover&limit=5` y devuelve `data[0].images.jpg.large_image_url`; de `Loki` (serie) pide `https://api.tvmaze.com/search/shows?q=Loki` y devuelve `[0].show.image.original`; de `Iron-Man` 2008 (película) prueba en orden `Iron_Man_(2008_film)`, `Iron_Man_(film)` y `Iron-Man` en `https://en.wikipedia.org/api/rest_v1/page/summary/<título>` y devuelve `originalimage.source` de la primera que responda 200; sin resultados → `null`; una respuesta 429 hace que la cola espere y reintente una vez; un título con `source 'manual'` no se vuelve a pedir; juegos y programas nunca llaman a `fetcher`.
- [ ] **Step 2: Ejecutar y ver que falla.**
- [ ] **Step 3: Implementar `covers.js` y la integración en la interfaz** (carátula real si existe, si no la generada; descarga en segundo plano solo con conexión; un título sin coincidencia ofrece "Buscar otra" con `searchCandidates` y "Elegir de la galería" con `<input type="file" accept="image/*">`).
- [ ] **Step 4: Pruebas en verde y humo** (con `fetcher` falso inyectado, aparece la carátula en la tarjeta y la elegida a mano persiste al recargar la colección).
- [ ] **Step 5: Commit** `feat: cover fetching with manual override`; recompilar el APK y entregar. Pedir al usuario que pruebe en su teléfono si Jikan, TVMaze y Wikipedia responden desde su red.

---

## Autorrevisión

- **Cobertura del diseño:** metas (catálogo, búsqueda, carátulas, sin internet, actualizar) → tareas 3, 5, 8, 4, 6; no‑metas respetadas (sin reproductor ni Supabase); decisiones mías 1–9 → tareas 1–8; "Datos del usuario" (repo `app-listers`) → tarea 7.
- **Consistencia de tipos:** `Dir`, `Item`, `Season`, `CollectionKey`, `KV`, `Fetcher` se definen en una tarea y se usan con los mismos nombres después (`buildCatalog`, `searchItems`, `createStore`, `importLst`, `createCoverQueue`).
- **Review Focus:** 1 → tarea 3 (estado `empty`) y 5 (humo); 2 → tareas 1 y 3; 3 → tarea 6; 4 → tarea 3 y 5; 5 → tareas 4 y 6.
- **Fuera del alcance de las pruebas automáticas:** que el teléfono alcance Jikan/TVMaze/Wikipedia y el rendimiento real en Android; se verifican en el dispositivo.
