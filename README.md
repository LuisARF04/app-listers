# Mi Catálogo (app-listers)

Catálogo personal para el teléfono, hecho a partir de listados `.lst` (Animes, Marvel, DC, Novelas, Juegos NS, Programas PC).

- Funciona sin internet: los listados quedan guardados en el teléfono (IndexedDB).
- Ajustes → **Cargar .lst** para actualizar una colección con un listado nuevo.
- Probar en el navegador: `npm run serve` y abrir http://localhost:8080
- Pruebas: `npm test`
- APK: cada push a `main` compila `app-listers-debug` en GitHub Actions (pestaña Actions → artefacto).
