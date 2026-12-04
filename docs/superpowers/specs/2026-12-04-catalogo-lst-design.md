# Catálogo personal de listados .lst — Diseño

Fecha: 2026-12-04 · Tamaño: proyecto

## Intención
El usuario guarda películas, series, anime, novelas, juegos de Switch y programas de PC en discos. Tiene un listado `.lst` por colección. Quiere **revisar desde su teléfono qué tiene**, con una interfaz profesional y carátulas, sin tener que leer archivos de texto de miles de líneas. Es solo para uso personal, un teléfono, Android.

## Metas
- Ver las 6 colecciones (Animes, Marvel, DC, Novelas, Juegos NS, Programas PC) como un catálogo bonito y rápido.
- Buscar un título y ver al instante si lo tiene, cuántos episodios/temporadas y cuánto pesa.
- Carátulas descargadas por internet una sola vez y guardadas en el teléfono.
- Funcionar **sin internet** una vez cargado todo.
- Actualizar el catálogo abriendo un `.lst` nuevo desde la app.

## No metas
- Reproducir o abrir los archivos. No es un reproductor.
- Cuentas, sincronización entre dispositivos, Supabase (el usuario decidió no usarlo).
- Editar o borrar archivos del disco.

## Antimetas (sería un fracaso aunque "funcione")
- Mostrar una carátula equivocada sin que se pueda corregir.
- Que para ver el catálogo haga falta internet.
- Que se vea como una lista de texto con otro color.

## Restricciones
- App Android: HTML/JS vanilla + Capacitor, empaquetada con GitHub como sus otras apps.
- Las carátulas las pide la propia app desde el teléfono (yo no puedo descargarlas ni incluirlas).
- Listados con codificación a veces rota (`�` ya viene así en el `.lst`); no se puede recuperar.

## Enfoques considerados
- A. Página web publicada: rápida, pero sin carátulas posibles y hay que republicar para actualizar. Descartada.
- B. App Android con listados dentro y carátulas guardadas: elegida por el usuario.
- C. B en dos fases (primero sin carátulas). Mantengo como plan de entrega: primero el catálogo, luego las carátulas.
- Almacenamiento de carátulas: el usuario eligió Supabase + teléfono y luego **cambió a solo teléfono** (Supabase no se usa; el plan gratis ya tiene 2 proyectos).

## Decisiones del usuario
App Android · carátulas desde internet · guardadas en el teléfono · sin Supabase · uso personal.

## Decisiones mías (a revisar)
1. **Datos:** el analizador del visor ya probado (666 archivos de Marvel coinciden con el pie del listado) se reutiliza. Guarda el catálogo ya procesado en IndexedDB.
2. **Agrupación:** carpeta de primer nivel = título (serie, saga o juego); subcarpetas = temporadas; Marvel/DC = una película por carpeta numerada, en orden. Detective Conan (unos 1,200 episodios) se muestra por rangos, no como 1,200 filas.
3. **Archivos de 0 B** (hay 76 en Marvel y varios en X-Men 1992 y Cloak & Dagger) se marcan como "vacío / sin descargar" para que "lo que tengo" sea fiel.
4. **Carátulas sin ninguna llave ni cuenta** (el usuario no pudo crear cuenta en TMDB): Jikan para anime (3 peticiones/s, 60/min), TVMaze para series y novelas, y la API REST de Wikipedia (resumen de página, imagen principal) para películas. Cola lenta y reanudable, con reintento. Si una fuente no responde desde la red del usuario o no encuentra el título, queda la portada generada, y cualquier título admite cambiar la carátula a mano, ya sea buscando otra coincidencia o eligiendo una imagen de la galería del teléfono. Wikipedia para películas está por verificar al construir.
5. **Juegos y programas:** en la primera versión llevan portada generada (color + iniciales/icono). Carátulas de juegos de Switch se pueden añadir después con otra fuente.
6. **Limpieza de nombres:** quitar `[HD]`, `[IMAX]`, años entre corchetes, etiquetas de calidad y sitios web; guardar el año aparte para acertar mejor la búsqueda.
7. **Duplicados:** si se cargan dos listados idénticos, se unifican (Marvel está repetido).
8. **Aspecto:** estilo cine oscuro por defecto con modo claro, cuadrícula de carátulas grandes, buscador fijo arriba, tipografía del sistema (sin fuentes remotas, para que funcione sin internet). Se aplica la skill de frontend-design.
9. **Actualizar:** botón "Cargar .lst" que detecta la colección por el nombre del archivo y pregunta si hay duda.

## Lo que queda al constructor
Estructura de archivos, esquema de IndexedDB, detalle de pantallas, iconografía, pruebas y el flujo de compilación con GitHub (nombre del repositorio por definir con el usuario).

## Datos del usuario
- Repositorio de GitHub para compilar la app: `app-listers`.
- No necesita crear llaves ni cuentas. Falta probar en su teléfono que las tres fuentes de carátulas son alcanzables desde su red.
