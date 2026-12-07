"""Prueba de humo visual: arranca el servidor estático y recorre las pantallas en móvil."""
import subprocess, sys, time, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / "tests" / "shots"
SHOTS.mkdir(parents=True, exist_ok=True)
PORT = 8791
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "-d", str(ROOT / "www")],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
errors, fails = [], []
# Fetcher falso para las carátulas: siempre devuelve una imagen de 1x1 píxel.
FAKE = r"""
window.__cover = { intervalMs: 0, version: '1.0.1', fetcher: async function (url) {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
  const term = decodeURIComponent((url.match(/(?:term|text\]|q|search)=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ');
  const T = term || 'T';
  const body = url.includes('api.github.com') ? { tag_name: 'v9.9.9', assets: [{ name: 'Lister.apk', browser_download_url: 'https://x/Lister.apk' }] }
    : url.includes('anilist') ? { data: { Page: { media: [{ title: { english: JSON.parse(arguments[1].body).variables.s }, startDate: { year: 2000 }, coverImage: { large: 'https://img/x.png' } }] } } }
    : url.includes('kitsu') ? { data: [{ attributes: { canonicalTitle: T, posterImage: { large: 'https://img/x.png' } } }] }
    : url.includes('itunes') ? { results: [{ collectionName: T, trackName: T, artworkUrl100: 'https://img/100x100bb.jpg' }] }
    : url.includes('media-imdb') ? { d: [{ l: decodeURIComponent(url.split('/x/')[1]).replace(/\.json$/, '').replace(/ \d{4}$/, ''), id: 'tt1234567', y: 2017, qid: 'movie', i: { imageUrl: 'https://img/x._V1_.jpg' } }] }
    : url.includes('jikan') ? { data: [{ title: T, images: { jpg: { large_image_url: 'https://img/x.png' } } }] }
    : url.includes('tvmaze') && url.includes('singlesearch') ? { name: T, summary: '<p>Plot of the show.</p>', genres: ['Drama'], status: 'Ended', network: { name: 'The CW' },
        _embedded: { seasons: [{ number: 1, image: { original: 'https://img/x.png' } }], episodes: Array.from({ length: 23 }, (_, i) => ({ season: 1, number: i + 1 })) } }
    : url.includes('tvmaze') ? [{ show: { name: T, image: { original: 'https://img/x.png' } } }]
    : url.includes('/page/summary/') ? { type: 'standard', title: decodeURIComponent(url.split('/summary/')[1]).replace(/_/g, ' '), description: 'film TV series video game software', extract: 'Sinopsis de prueba.', originalimage: { source: 'https://img/x.png' } }
    : { originalimage: { source: 'https://img/x.png' }, title: T };
  return { ok: true, status: 200, json: async () => body, blob: async () => new Blob([png], { type: 'image/png' }) };
} };
"""

def check(cond, msg):
    if not cond:
        fails.append(msg)
        print("FALLA:", msg)

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for theme in ("dark", "light"):
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                      color_scheme=theme)
            ctx.add_init_script(FAKE)
            page = ctx.new_page()
            page.on("console", lambda m: errors.append(m.text + " @ " + m.location.get("url", "") + " | " + page.url + " | theme=" + theme) if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://localhost:{PORT}/index.html")
            page.wait_for_selector("[data-tile]", timeout=30000)
            if theme == "light":
                page.goto(f"http://localhost:{PORT}/index.html#/ajustes")
                page.click("[data-theme-opt=light]")
            else:
                check(page.locator("[data-tile]").count() == 8, "Inicio muestra 8 colecciones")
            page.goto(f"http://localhost:{PORT}/index.html#/")
            page.screenshot(path=str(SHOTS / f"{theme}-inicio.png"))

            page.goto(f"http://localhost:{PORT}/index.html#/c/marvel")
            page.wait_for_selector("[data-folder]")
            check(page.locator("[data-folder]").count() == 5, "Marvel muestra sus 5 subcarpetas")
            page.screenshot(path=str(SHOTS / f"{theme}-carpetas.png"))
            if theme == "dark":
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("#update-go", timeout=10000)
                check(page.locator(".news.upd").count() == 1, "aviso de versión nueva en Inicio")
                # Estrenos del mes y plataformas en Ajustes
                page.click("#tab-star")
                page.wait_for_selector("#est-list")
                page.wait_for_selector("#est-list:not(:has-text('Buscando estrenos'))", timeout=20000)
                check(page.locator("[data-etab]").count() == 4, "estrenos con sus 4 pestañas")
                page.goto(f"http://localhost:{PORT}/index.html#/ajustes")
                page.wait_for_selector("[data-plat='apple']")
                check(page.locator("[data-plat].on").count() == 4, "cuatro plataformas por defecto")
                page.click("[data-plat='apple']")
                page.wait_for_timeout(300)
                page.reload(); page.wait_for_selector("[data-plat='apple']")
                check(page.locator("[data-plat='apple'].on").count() == 1, "la plataforma elegida se guarda")
                page.click("#lists-link")
                page.wait_for_selector("#app .group .row")
                check(page.locator("#app .group .row").count() >= 8, "Listados cargados en su propia pantalla")
                check(page.locator("#tabbar .tbi").count() == 5, "la barra de abajo sigue ahí")
                page.goto(f"http://localhost:{PORT}/index.html#/estrenos")
                page.wait_for_selector(".lede")
                check("Apple TV+" in page.locator(".lede").inner_text(), "estrenos usa las plataformas elegidas")
                # Buscador global → Por descargar (carpeta nueva dentro de Marvel)
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("#tab-search")
                page.click("#tab-search")
                page.fill("#oq", "Avengers Doomsday")
                page.keyboard.press("Enter")
                page.wait_for_selector("[data-res]", timeout=15000)
                page.locator("[data-res]", has_text="2017").first.click()
                page.wait_for_selector("#add-col")
                page.select_option("#add-col", "marvel")
                page.fill("#add-folder-name", "Próximos")
                page.click("#action-sheet [data-ok='1']")
                page.wait_for_timeout(500)
                check(page.locator("[data-res] .badge.want").count() == 1, "el resultado queda marcado «por descargar»")
                page.goto(f"http://localhost:{PORT}/index.html#/por-descargar")
                page.wait_for_selector("[data-prow]")
                check(page.locator("[data-prow]", has_text="Avengers Doomsday").count() == 1, "aparece en Por descargar")
                page.goto(f"http://localhost:{PORT}/index.html#/c/marvel/f/Pr%C3%B3ximos")
                page.wait_for_selector("[data-card]")
                check(page.locator("[data-card] .badge.want").count() == 1, "y en su carpeta nueva de Marvel")
                page.click("[data-card]")
                page.wait_for_selector("#unwant")
                page.wait_for_selector("#release .relbox")
                check(page.locator("#release .relbox").count() == 1, "la ficha por descargar muestra el estreno")
                page.click("#unwant")
                page.wait_for_timeout(400)
                page.goto(f"http://localhost:{PORT}/index.html#/por-descargar")
                page.wait_for_timeout(300)
                check(page.locator("[data-prow]").count() == 0, "quitar de Por descargar lo elimina")
                # Carátula manual de un programa: icono de la biblioteca y enlace de imagen
                page.goto(f"http://localhost:{PORT}/index.html#/c/programas")
                page.wait_for_selector("[data-card]")
                page.click("[data-card]:has-text('Firefox')")
                page.click("#cover-change")
                page.click("#cover-icons")
                page.wait_for_selector("#icon-q")
                page.wait_for_function("document.querySelector('#icon-q').value !== ''")
                page.fill("#icon-q", "telegram")
                page.wait_for_selector("[data-icon='telegram']", timeout=8000)
                check(page.locator("[data-icon='telegram']").count() == 1, "la biblioteca de iconos encuentra Telegram")
                page.click("#cover-url-open")
                check(page.locator("#cover-url").is_visible(), "se puede pegar un enlace de imagen")
                page.keyboard.press("Escape")
                # Inicio en orden alfabético
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("[data-tile]")
                names = [t.split("\n")[0] for t in page.locator("[data-tile] .hname").all_inner_texts()]
                check(names == sorted(names, key=lambda x: x.lower().replace("í", "i")), f"colecciones en orden alfabético ({names})")
                # Mantener pulsado: mover y eliminar
                page.goto(f"http://localhost:{PORT}/index.html#/c/peliculas/f/Sagas/Shrek")
                page.wait_for_selector("[data-card]")
                check(page.locator("#saga-check").count() == 1, "la carpeta de saga ofrece «¿Qué me falta?»")
                page.click("#saga-check")
                page.wait_for_selector(".saga-gaps .empty:not(:has-text('Buscando'))", timeout=5000)
                check("saga" in page.locator(".saga-gaps").inner_text().lower(), "responde sobre la saga")
                n0 = page.locator("[data-card]").count()
                card = page.locator("[data-card]").first
                box = card.bounding_box()
                page.mouse.move(box["x"] + 20, box["y"] + 20); page.mouse.down(); page.wait_for_timeout(800); page.mouse.up()
                page.wait_for_selector("#action-sheet [data-act='delete']")
                check("/Shrek" in page.url, "mantener pulsado no abre la ficha")
                page.click("#action-sheet [data-act='delete']")
                page.wait_for_selector("#action-sheet [data-ok='1']")
                page.click("#action-sheet [data-ok='1']")
                page.wait_for_timeout(300)
                check(page.locator("[data-card]").count() == n0 - 1, "eliminar (con confirmación) lo quita de la carpeta")
                card = page.locator("[data-card]").first
                title = card.locator("h3").inner_text()
                box = card.bounding_box()
                page.mouse.move(box["x"] + 20, box["y"] + 20); page.mouse.down(); page.wait_for_timeout(800); page.mouse.up()
                page.click("#action-sheet [data-act='move']")
                page.click("#action-sheet [data-path]:has-text('Películas 2026')")
                page.wait_for_timeout(300)
                page.goto(f"http://localhost:{PORT}/index.html#/c/peliculas/f/Pel%C3%ADculas%202026")
                page.wait_for_selector("[data-card]")
                check(page.locator("[data-card] h3", has_text=title).count() == 1, f"«{title}» movido a Películas 2026")
                page.goto(f"http://localhost:{PORT}/index.html#/ajustes")
                page.click("#restore-removed")
                page.wait_for_timeout(300)
                page.goto(f"http://localhost:{PORT}/index.html#/c/peliculas/f/Sagas/Shrek")
                page.wait_for_selector("[data-card]")
                check(page.locator("[data-card]").count() == n0 - 1, "restaurar devuelve el eliminado (el movido sigue en su nueva carpeta)")
                # Atrás: entrar en una película, «‹» de la app y después atrás del navegador/teléfono
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("[data-tile]")
                page.click("[data-tile][href='#/c/marvel']")
                page.wait_for_selector("[data-folder]")
                page.click("[data-folder]:has-text('X-Men')")
                page.wait_for_selector("[data-card]")
                page.click("[data-card]:has-text('Logan')")
                page.wait_for_selector("#cover-change")
                page.click("[data-back]")
                page.wait_for_selector("[data-card]")
                check("/f/" in page.url, f"«‹» vuelve a la carpeta ({page.url})")
                page.go_back()
                page.wait_for_timeout(300)
                check(page.url.endswith("#/c/marvel"), f"atrás después de «‹» no vuelve a entrar en la película ({page.url})")
                page.go_forward(); page.wait_for_timeout(200)
                page.click("[data-card]:has-text('Logan')")
                page.wait_for_selector("#cover-change")
                page.click("#cover-change")
                page.click("#cover-search")
                page.wait_for_selector(".cand", timeout=15000)
                check(page.locator(".cand small", has_text="2017").count() >= 1, "los resultados de «Buscar otra» muestran el año")
                page.screenshot(path=str(SHOTS / "dark-buscar-otra.png"))
                page.keyboard.press("Escape")
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("[data-tile]")
                page.click("[data-tile][href='#/c/marvel']")
                page.wait_for_selector("[data-folder]")
                page.go_back()
                page.wait_for_timeout(300)
                check(page.url.endswith("#/") or page.url.endswith("index.html"), f"y el siguiente atrás llega al inicio ({page.url})")
                page.goto(f"http://localhost:{PORT}/index.html#/c/marvel")
                page.wait_for_selector("[data-folder]")
            page.click("[data-folder]:has-text('X-Men')")
            page.wait_for_selector("[data-card]")
            check(page.locator("[data-card]").count() == 13 and page.locator("[data-card] h3").first.inner_text() == "X-Men", "la carpeta X-Men muestra sus 13 títulos en orden")
            page.goto(f"http://localhost:{PORT}/index.html#/c/marvel/todo")
            page.wait_for_selector("[data-card]")
            check(page.locator("[data-card]", has_text="Iron-Man").count() >= 1, "Marvel muestra Iron-Man")
            try:
                page.wait_for_selector(".poster.has-img", timeout=20000)
            except Exception:
                check(False, "ninguna carátula llegó a pintarse en Marvel")
            page.screenshot(path=str(SHOTS / f"{theme}-marvel.png"))
            page.fill("#q", "loki")
            page.wait_for_timeout(200)
            check(page.locator("[data-card]").count() >= 1, "buscar loki deja resultados")
            check(page.locator("[data-card]", has_text="Iron-Man").count() == 0, "buscar loki quita Iron-Man")
            page.screenshot(path=str(SHOTS / f"{theme}-busqueda.png"))

            page.goto(f"http://localhost:{PORT}/index.html#/c/animes")
            page.wait_for_selector("[data-card]")
            page.click("[data-card]:has-text('Detective Conan')")
            page.wait_for_selector("[data-season]")
            n = page.locator(".range").count()
            check(0 < n <= 40, f"Conan muestra rangos ({n})")
            page.screenshot(path=str(SHOTS / f"{theme}-conan.png"))
            page.goto(f"http://localhost:{PORT}/index.html#/c/animes")
            page.wait_for_selector(".poster.has-img", timeout=15000)
            check(page.locator(".poster.has-img").count() >= 1, "aparece una carátula descargada")
            page.screenshot(path=str(SHOTS / f"{theme}-animes-caratulas.png"))
            if theme == "dark":
                page.click("[data-card]:has-text('Detective Conan')")
                page.click("#cover-change")
                page.wait_for_selector("#cover-sheet")
                page.keyboard.press("Escape")
                page.wait_for_timeout(200)
                check(page.locator("#cover-sheet").count() == 0, "la hoja de carátula se cierra con atrás")
                page.click("#cover-change")
                png = ROOT / "tests" / "shots" / "mia.png"
                import base64
                png.write_bytes(base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
                page.set_input_files("#cover-file", str(png))
                page.wait_for_selector("text=Carátula cambiada")
                n_err = len(errors)
                page.reload()
                # Al recargar, la página vieja puede perder blobs que aún pintaba: no es un fallo de la app.
                errors[n_err:] = [e for e in errors[n_err:] if "blob:" not in e]
                page.wait_for_timeout(1500)
                src = page.evaluate("window.__ctx.store.getCover('animes:detective-conan:1996').then(c => c && c.source)")
                check(src == "manual", f"la carátula elegida a mano persiste y no la pisa la cola ({src})")
                png.unlink()

            page.goto(f"http://localhost:{PORT}/index.html#/c/peliculas/todo")
            page.wait_for_selector("[data-card]")
            page.fill("#q", "chamber")
            page.click("[data-card]:has-text('Chamber of Secrets')")
            page.wait_for_selector("#cover-change")
            check(page.locator("text=sin descargar").count() >= 1, "Harry Potter 2 muestra sin descargar")
            page.screenshot(path=str(SHOTS / f"{theme}-xmen97.png"))

            page.goto(f"http://localhost:{PORT}/index.html#/c/animes")
            page.wait_for_selector("[data-card]")
            page.click("[data-card]:has-text('Black Clover')")
            page.wait_for_selector("[data-season]")
            check(page.locator("text=Audio Latino e Inglés").count() >= 1, "Black Clover muestra audio latino e inglés")
            check(page.locator("text=1080p").count() >= 1, "Black Clover muestra 1080p")
            page.goto(f"http://localhost:{PORT}/index.html#/c/dc/todo")
            page.wait_for_selector("[data-card]")
            page.click("[data-card]:has-text('Arrow')")
            page.wait_for_selector(".sthumb", timeout=10000)
            page.wait_for_function("document.querySelector('.sthumb.has-img')", timeout=20000)
            page.wait_for_selector(".info .syn", timeout=20000)
            check(page.locator(".dl", has_text="The CW").count() == 1, "la ficha muestra la cadena")
            check(page.locator("text=23 de 23 episodios").count() >= 1, "la temporada compara episodios con el total real")
            page.screenshot(path=str(SHOTS / f"{theme}-loki.png"))

            if theme == "dark":
                # Vistos, favoritos, seguir viendo
                page.click("[data-sseen='0']")
                page.wait_for_selector("[data-sseen='0'].on")
                check(page.locator(".prog", has_text="1 de").count() == 1, "marcar una temporada muestra el progreso")
                page.click("#fav")
                page.wait_for_selector("#fav.fav")
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector(".shelf")
                check(page.locator("h2.sec", has_text="Seguir viendo").count() == 1, "inicio muestra Seguir viendo")
                check(page.locator("h2.sec", has_text="Favoritos").count() == 1, "inicio muestra Favoritos")
                page.screenshot(path=str(SHOTS / "dark-inicio-estantes.png"))
                # Búsqueda global
                page.fill("#gq", "arrow")
                page.wait_for_selector("#home-results [data-card]")
                check(page.locator("#home-body").is_hidden(), "la búsqueda global oculta el inicio")
                page.fill("#gq", "")
                # Pendientes
                page.click("#pending-link")
                page.wait_for_selector("[data-prow]")
                check(page.locator("[data-prow]").count() >= 1, "Pendientes lista títulos incompletos")
                page.screenshot(path=str(SHOTS / "dark-pendientes.png"))
                # Filtros y orden
                page.goto(f"http://localhost:{PORT}/index.html#/c/peliculas/todo")
                page.wait_for_selector("[data-card]")
                page.fill("#q", "")
                page.wait_for_timeout(150)
                total = page.locator("[data-card]").count()
                page.click("[data-estado=incompletas]")
                page.wait_for_timeout(150)
                check(0 < page.locator("[data-card]").count() < total, "filtro Incompletas reduce la lista")
                page.select_option("#sort", "tamano")
                page.wait_for_timeout(150)
                page.screenshot(path=str(SHOTS / "dark-filtros.png"))
                # Copia de seguridad (en el navegador se descarga)
                page.goto(f"http://localhost:{PORT}/index.html#/ajustes")
                page.wait_for_selector("#backup-export")
                with page.expect_download() as dl:
                    page.click("#backup-export")
                import json
                data = json.load(open(dl.value.path()))
                check(data.get("app") == "lister" and data.get("favs"), "la copia incluye favoritos")

            page.goto(f"http://localhost:{PORT}/index.html#/c/juegos")
            page.wait_for_selector("[data-card]")
            ratio = page.evaluate("(() => { const r = document.querySelector('[data-card] .poster').getBoundingClientRect(); return r.width / r.height; })()")
            check(abs(ratio - 1) < 0.02, f"carátulas de juegos cuadradas ({ratio:.2f})")
            page.goto(f"http://localhost:{PORT}/index.html#/c/juegos")
            page.wait_for_selector("[data-card]")
            page.click("[data-card]:has-text('Balatro')")
            page.wait_for_selector(".kv")
            check(page.locator("text=1.0.8").count() >= 1, "Balatro muestra versión 1.0.8")
            page.goto(f"http://localhost:{PORT}/index.html#/ajustes")
            page.wait_for_selector("[data-theme-opt]")
            page.screenshot(path=str(SHOTS / f"{theme}-ajustes.png"))
            page.wait_for_selector("#sources-test")
            page.click("#sources-test")
            page.wait_for_selector(".srcline.ok", timeout=20000)
            check(page.locator(".srcline.ok").count() >= 5, "Probar conexión lista las fuentes que responden")
            page.wait_for_function("document.querySelectorAll('.poster.has-img').length >= 0")
            page.wait_for_selector("#update-check")
            page.click("#update-check")
            page.wait_for_selector("#update-install")
            check("9.9.9" in page.inner_text("#update-result"), "Ajustes anuncia la versión nueva")
            page.click("#covers-link")
            page.wait_for_selector("[data-crow]")
            check(page.locator("[data-tab]").count() == 3, "Carátulas tiene 3 filtros")
            page.click("[data-tab='sin']")
            page.wait_for_selector("[data-tab='sin'].on", timeout=15000)
            page.wait_for_selector("[data-crow]:has-text('generada')", timeout=15000)
            check(page.locator("[data-crow]", has_text="generada").count() >= 1, "Sin carátula incluye juegos generados")
            page.click("[data-tab='con']")
            page.wait_for_selector("[data-tab='con'].on", timeout=15000)
            page.wait_for_selector("[data-crow]:has-text('con carátula')", timeout=15000)
            check(page.locator("[data-crow]", has_text="con carátula").count() >= 1, "Con carátula lista las descargadas")
            page.screenshot(path=str(SHOTS / f"{theme}-caratulas.png"))
            if theme == "dark":
                # Cargar un .lst nuevo cambia el recuento mostrado
                tmp = ROOT / "tests" / "shots" / "DC (HD).lst"
                tmp.write_bytes((ROOT / "tests" / "fixtures" / "novelas.lst").read_bytes())
                page.goto(f"http://localhost:{PORT}/index.html#/")
                page.wait_for_selector("[data-tile]")
                before = page.locator("[data-tile][href='#/c/dc']").inner_text()
                page.set_input_files("#file", str(tmp))
                page.wait_for_selector("text=actualizado:")
                try:
                    page.wait_for_function("b => document.querySelector(`[data-tile][href='#/c/dc']`).innerText !== b", arg=before, timeout=5000)
                except Exception:
                    pass
                after = page.locator("[data-tile][href='#/c/dc']").inner_text()
                check(before != after, "cargar un .lst cambia el recuento de DC")
                page.screenshot(path=str(SHOTS / "dark-importado.png"))
                tmp.unlink()
                bad = ROOT / "tests" / "shots" / "raro.lst"
                bad.write_text("hola")
                page.set_input_files("#file", str(bad))
                page.wait_for_selector("text=no parece un listado")
                bad.unlink()
            ctx.close()
        browser.close()
finally:
    srv.terminate()

errors = [e for e in errors if "https://img/" not in e and "jsdelivr" not in e and "net::ERR" not in e]  # fotos de muestra de la prueba (no existen)
check(not errors, f"errores de consola: {errors}")
print("OK" if not fails else f"{len(fails)} fallas")
sys.exit(1 if fails else 0)
