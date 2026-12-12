// Genera SiteMatcherTest.java con los mismos casos que tests/sites.test.js.
import { readFileSync, writeFileSync } from 'node:fs';
const fx = JSON.parse(readFileSync(new URL('../fixtures/sites.json', import.meta.url)));
const s = (v) => JSON.stringify(v ?? null);
const cases = fx.cases.map((c) => {
  const p = fx.pages[c.page];
  return `check(${s(c.item.title + ' en ' + c.page)}, SiteMatcher.find(${s(p.html)}, ${s(p.base)}, new SiteMatcher.Item(${s(c.item.title)}, new String[]{${(c.item.alt ?? []).map(s).join(',')}}, ${c.item.year ?? 0}, ${c.item.kind === 'series'}, ${c.item.season ?? 0})), ${s(c.url)});`;
}).join('\n    ');
writeFileSync(new URL('./SiteMatcherTest.java', import.meta.url), `package com.applisters.catalogo;
public class SiteMatcherTest {
  static int fail = 0;
  static void check(String name, String[] got, String want) {
    String g = got == null ? null : got[0];
    boolean ok = want == null ? g == null : want.equals(g);
    if (!ok) { fail++; System.out.println("FALLA " + name + ": " + g + " (esperado " + want + ")"); }
  }
  static void eq(String name, String got, String want) { if (!want.equals(got)) { fail++; System.out.println("FALLA " + name + ": " + got); } }
  public static void main(String[] a) {
    ${cases}
    eq("cloudflare", String.valueOf(SiteMatcher.isBlocked(${s(fx.pages.cf.html)})), "true");
    eq("urls", String.join("|", SiteMatcher.urls("latinomegahd.net", "Avengers: Doomsday")), "https://latinomegahd.net/|https://latinomegahd.net/?s=Avengers%3A%20Doomsday");
    eq("urls q", String.join("|", SiteMatcher.urls("https://x.com/buscar/{q}", "La Odisea")), "https://x.com/|https://x.com/buscar/La%20Odisea");
    eq("name", SiteMatcher.name("https://www.descargatepelis.com/"), "descargatepelis.com");
    eq("wp url", SiteMatcher.wpSearch("https://lamovie.org/", "Avengers: Doomsday"), "https://lamovie.org/wp-json/wp/v2/search?search=Avengers%3A%20Doomsday&per_page=30");
    java.util.List<String[]> wp = new java.util.ArrayList<>();
    wp.add(new String[] { "Avengers: Doomsday (2026) &#8211; Latino", "https://lamovie.org/peliculas/avengers-doomsday-2026/" });
    check("wp", SiteMatcher.find(SiteMatcher.toHtml(wp), "https://lamovie.org/", new SiteMatcher.Item("Avengers: Doomsday", new String[0], 2026, false, 0)), "https://lamovie.org/peliculas/avengers-doomsday-2026/");
    eq("api url", SiteMatcher.apiSearch("https://lamovie.org/", "Avengers"), "https://lamovie.org/wp-api/v1/search?filter=%7B%7D&postType=any&q=Avengers&postsPerPage=26");
    eq("api path", SiteMatcher.apiPath("tvshows", "maxton-hall-2024"), "/series/maxton-hall-2024/");
    java.util.List<String[]> api = new java.util.ArrayList<>();
    api.add(new String[] { "Avengers: Infinity War (2018) Avengers: Infinity War", "https://lamovie.org" + SiteMatcher.apiPath("movies", "avengers-infinity-war-2018") });
    check("api", SiteMatcher.find(SiteMatcher.toHtml(api), "https://lamovie.org/", new SiteMatcher.Item("Avengers: Infinity War", new String[0], 2018, false, 0)), "https://lamovie.org/peliculas/avengers-infinity-war-2018/");
    eq("queries", String.join("|", SiteMatcher.searchQueries("Coyote vs. Acme")), "Coyote vs Acme|Coyote vs");
    eq("queries corto", String.join("|", SiteMatcher.searchQueries("Avengers: Doomsday")), "Avengers Doomsday");
    eq("vacía", String.valueOf(SiteMatcher.readable("<div id=app></div>", "https://lamovie.org/")), "false");
    System.out.println(fail == 0 ? "Java OK" : fail + " fallas");
    System.exit(fail == 0 ? 0 : 1);
  }
}
`);
