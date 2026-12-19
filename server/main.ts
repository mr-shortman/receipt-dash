// Ein Prozess für API, Warteschlange und Ordnerüberwachung. `--dev` hängt Vite an, sonst wird dist/ ausgeliefert.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { Hono } from "hono";
import { api } from "./api.ts";
import { Bons } from "./bons.ts";
import { Datenbank } from "./db.ts";
import { llamaServer } from "./erkennung/modell.ts";
import { konfig } from "./konfig.ts";
import { Ordnerueberwachung } from "./ordner.ts";
import { Warteschlange } from "./warteschlange.ts";

const dev = process.argv.includes("--dev");
const db = new Datenbank(konfig.datenbank);
let wecken = () => {};
const bons = new Bons(db, konfig.bilder, () => wecken());
const modell = llamaServer(konfig.vlmUrl);
const warteschlange = new Warteschlange(db, bons, modell, { aufnahmeTimeout: konfig.aufnahmeTimeout });
wecken = warteschlange.wecken;
const ordner = konfig.ordner ? new Ordnerueberwachung(db, bons, konfig.ordner, konfig.ordnerIntervall) : null;

const app = new Hono();
app.route("/", api({ db, bons, warteschlange, ordner, goldsetOrdner: konfig.goldset }));
const apiListener = getRequestListener(app.fetch);

const server = createServer();
if (dev) {
  const { createServer: createVite } = await import("vite");
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  server.on("request", (req, res) => {
    if (req.url?.startsWith("/api/")) void apiListener(req, res);
    else vite.middlewares(req, res);
  });
} else {
  const dist = resolve("dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("dist/ fehlt: erst `pnpm build` ausführen oder mit `pnpm dev` starten.");
    process.exit(1);
  }
  const typen: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webmanifest": "application/manifest+json",
    ".json": "application/json",
    ".ico": "image/x-icon",
  };
  server.on("request", (req, res) => {
    if (req.url?.startsWith("/api/")) return void apiListener(req, res);
    const pfad = decodeURIComponent((req.url ?? "/").split("?")[0]!);
    let datei = resolve(dist, "." + pfad);
    if (!datei.startsWith(dist) || !existsSync(datei) || pfad === "/") datei = join(dist, "index.html");
    const typ = typen[extname(datei)] ?? "application/octet-stream";
    // Dateien mit Hash im Namen dürfen ewig im Cache bleiben, index.html und der Service Worker nie
    const cache = pfad.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache";
    res.writeHead(200, { "Content-Type": typ, "Cache-Control": cache });
    res.end(readFileSync(datei));
  });
}

server.listen(konfig.port, konfig.host, () => {
  console.log(`receipt-dash: http://localhost:${konfig.port}${dev ? " (Entwicklung)" : ""}`);
  console.log(`Daten: ${konfig.daten} · Modell: ${konfig.vlmUrl}${ordner ? ` · Eingangsordner: ${konfig.ordner}` : ""}`);
});
void warteschlange.starten();
ordner?.starten();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    warteschlange.beenden();
    ordner?.beenden();
    server.close();
    db.schliessen();
    process.exit(0);
  });
}
