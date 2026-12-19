// Sicherung der Daten: die Datenbank als stimmigen Stand kopieren (die App schreibt dabei weiter),
// Fotos per Hardlink auf eine frühere Sicherung, wenn sie unverändert existiert, danach prüfen und aufräumen.
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** Nur Ordnernamen dieses Musters zählen als Sicherungen; alles andere im Ziel bleibt unangetastet. */
const MUSTER = /^receipt-dash-\d{4}-\d{2}-\d{2}-\d{4}$/;

export function sichern(optionen: { daten: string; ziel: string; behalten?: number; jetzt?: Date }): { ordner: string; bons: number; fotos: number; neueFotos: number } {
  const daten = resolve(optionen.daten);
  const ziel = resolve(optionen.ziel);
  const jetzt = optionen.jetzt ?? new Date();
  // Feste Breite, damit die Namen alphabetisch gleich chronologisch sortiert sind
  const zeit = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, "0")}-${String(jetzt.getDate()).padStart(2, "0")}-${String(jetzt.getHours()).padStart(2, "0")}${String(jetzt.getMinutes()).padStart(2, "0")}`;
  const ordner = join(ziel, `receipt-dash-${zeit}`);
  const quelle = join(daten, "receipt-dash.sqlite");

  if (!existsSync(quelle)) throw new Error(`Keine Datenbank gefunden: ${quelle}`);
  // Zum selben Minute-Zeitpunkt nur eine Sicherung: ein zweiter Lauf würde sich in die erste mischen
  if (existsSync(ordner)) throw new Error(`Sicherung ${zeit} gibt es schon: ${ordner}`);

  mkdirSync(ordner, { recursive: true });
  try {
    kopiereDatenbank(quelle, join(ordner, "receipt-dash.sqlite"));
    const { fotos, neueFotos } = kopiereFotos(daten, ziel, ordner);
    // Die Kopie muss die Prüfung bestehen, sonst ist sie keine Sicherung
    const bons = pruefe(join(ordner, "receipt-dash.sqlite"));
    // Erst wenn die neue Sicherung steht und geprüft ist, dürfen ältere Ordner Platz machen
    raeumeAuf(ziel, Math.max(1, optionen.behalten ?? 14));
    return { ordner, bons, fotos, neueFotos };
  } catch (fehler) {
    // Eine halb fertige Sicherung täuscht Vollständigkeit vor: den neuen Ordner verwerfen
    rmSync(ordner, { recursive: true, force: true });
    throw fehler;
  }
}

function kopiereDatenbank(quelle: string, ziel: string): void {
  // VACUUM INTO liest die laufende Datenbank (WAL-Modus) und schreibt eine einzelne, stimmige Datei.
  // Ein cp der .sqlite allein wäre falsch: der frische Inhalt hängt an den -wal- und -shm-Dateien.
  const db = new DatabaseSync(quelle);
  try {
    // Lauft die App parallel, darf der Lesevorgang kurz warten statt zu scheitern
    db.exec("PRAGMA busy_timeout = 5000;");
    // Der Pfad steht als SQL-String-Literal in einfache Anführungszeichen; darin verdoppelt sich jedes davon
    db.exec(`VACUUM INTO '${ziel.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
}

function kopiereFotos(daten: string, ziel: string, ordner: string): { fotos: number; neueFotos: number } {
  const quelle = join(daten, "bons");
  if (!existsSync(quelle)) return { fotos: 0, neueFotos: 0 };
  const relative: string[] = [];
  sammleFotos(quelle, daten, relative);
  // Frühere Sicherungen, neueste zuerst. Fotos ändern sich nach dem Speichern nie und ihre Namen
  // sind eindeutig: gleiche Datei mit gleicher Größe ist dieselbe Datei, ein Hardlink spart Platz.
  const fruehere = readdirSync(ziel, { withFileTypes: true })
    .filter((e) => e.isDirectory() && MUSTER.test(e.name) && join(ziel, e.name) !== ordner)
    .map((e) => e.name)
    .sort()
    .reverse();
  let neueFotos = 0;
  for (const rel of relative) {
    const quelldatei = join(daten, rel);
    const zielDatei = join(ordner, rel);
    mkdirSync(dirname(zielDatei), { recursive: true });
    const groesse = statSync(quelldatei).size;
    const gleiche = fruehere.map((name) => join(ziel, name, rel)).find((pfad) => existsSync(pfad) && statSync(pfad).size === groesse);
    if (gleiche) {
      linkSync(gleiche, zielDatei);
    } else {
      copyFileSync(quelldatei, zielDatei);
      neueFotos++;
    }
  }
  return { fotos: relative.length, neueFotos };
}

// Alle .jpg unter daten/bons sammeln, Pfade relativ zu daten/ (also "bons/JJJJ/MM/…")
function sammleFotos(ordner: string, basis: string, liste: string[]): void {
  for (const eintrag of readdirSync(ordner, { withFileTypes: true })) {
    const pfad = join(ordner, eintrag.name);
    if (eintrag.isDirectory()) sammleFotos(pfad, basis, liste);
    else if (eintrag.name.endsWith(".jpg")) liste.push(pfad.slice(basis.length + 1));
  }
}

function pruefe(datei: string): number {
  const db = new DatabaseSync(datei, { readOnly: true });
  try {
    const ergebnis = db.prepare("PRAGMA integrity_check").get() as Record<string, unknown> | undefined;
    if (Object.values(ergebnis ?? {})[0] !== "ok") throw new Error(`Integritätsprüfung fehlgeschlagen: ${datei}`);
    const zeile = db.prepare("SELECT COUNT(*) AS anzahl FROM bon").get() as { anzahl: number } | undefined;
    return Number(zeile?.anzahl ?? 0);
  } finally {
    db.close();
  }
}

function raeumeAuf(ziel: string, behalten: number): void {
  // Nur Ordner dieses Musters löschen; andere Dateien im Ziel bleiben immer.
  // Feste Breite der Namen: sortiert = chronologisch, neueste zuerst, Rest löschen.
  const ordnungen = readdirSync(ziel, { withFileTypes: true })
    .filter((e) => e.isDirectory() && MUSTER.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const alt of ordnungen.slice(behalten)) {
    rmSync(join(ziel, alt), { recursive: true, force: true });
  }
}