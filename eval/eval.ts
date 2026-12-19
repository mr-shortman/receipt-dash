// Misst die Erkennung am Goldset (*.soll.json neben Bild oder PDF in vlm/testdaten und example-receipts).
// Aufruf: pnpm eval [--nur name] [--url http://127.0.0.1:8091] [--ordner pfad …] [--roh ordner]
// Kennzahlen nach SPEC.md Abschnitt 11. Ergebnis als Tabelle und als JSON unter eval/ergebnisse/.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { normalisieren } from "../server/bilder.ts";
import { istPdf, pdfSeiten } from "../server/pdf.ts";
import { erkennen, type FotoRoh } from "../server/erkennung/ablauf.ts";
import { llamaServer, PROMPT_VERSION } from "../server/erkennung/modell.ts";
import { betragZuCent, satzAusText, textNormalisieren } from "../server/erkennung/umrechnen.ts";
import type { Position } from "../server/erkennung/typen.ts";
import { ketteErkennen } from "../server/maerkte.ts";

const { values } = parseArgs({
  options: {
    nur: { type: "string" },
    url: { type: "string", default: process.env.VLM_URL ?? "http://127.0.0.1:8091" },
    ordner: { type: "string", multiple: true, default: ["vlm/testdaten", "example-receipts"] },
    // Rohantworten des Modells je Bon und Abschnitt als JSON ablegen, zur Fehlersuche
    roh: { type: "string" },
    // Gespeicherte Rohantworten (aus --roh) nur neu auswerten, ohne Modell: zum schnellen Prüfen von Regeln und Zusammenführen
    aus: { type: "string" },
  },
});

interface Soll {
  quelle: string;
  kette: string;
  datum: string;
  uhrzeit?: string;
  summe: string;
  positionen: Array<{ text: string; preis: string; mwst: string; art: string; menge?: number }>;
  mwst_tabelle: Array<{ kennzeichen: string; satz: string; brutto: string }>;
}

const modell = llamaServer(values.url!);
if (!values.aus && !(await modell.erreichbar())) {
  console.error(`Kein Modell unter ${values.url}. Erst vlm/start-vlm.sh starten.`);
  process.exit(1);
}

const faelle = values.ordner!
  .filter((ordner) => existsSync(ordner))
  .flatMap((ordner) =>
    readdirSync(ordner)
      .filter((f) => f.endsWith(".soll.json"))
      .map((f) => f.replace(/\.soll\.json$/, ""))
      .filter((n) => !values.nur || n.includes(values.nur))
      .map((name) => {
        // Ein Bon kann aus mehreren Fotos bestehen: name.jpg oder name-1.jpg, name-2.jpg …, oder aus einem PDF mit mehreren Seiten
        const bilder = readdirSync(ordner)
          .filter((f) => /\.(jpe?g|png|heic|pdf)$/i.test(f) && (f.replace(/\.[^.]+$/, "") === name || new RegExp(`^${name}-\\d+\\.`).test(f)))
          .sort();
        return { name, bilder: bilder.map((b) => join(ordner, b)), soll: JSON.parse(readFileSync(join(ordner, `${name}.soll.json`), "utf8")) as Soll };
      })
      .filter((f) => f.bilder.length > 0),
  );

/** Alle Fotos eines Falls: Bilddateien direkt, PDFs je Seite */
async function fotosLesen(bilder: string[]) {
  const roh = (await Promise.all(bilder.map(async (b) => {
    const daten = readFileSync(b);
    return istPdf(daten) ? await pdfSeiten(daten) : [daten];
  }))).flat();
  return Promise.all(roh.map(async (d) => ({ daten: (await normalisieren(d)).daten })));
}

// VRAM-Spitze: nvidia-smi alle 200 ms
let vramSpitze = 0;
const vramStart = await vram();
const messung = setInterval(async () => (vramSpitze = Math.max(vramSpitze, await vram())), 200);

const zeilen: Array<Record<string, string | number | boolean>> = [];
const summen = { bons: 0, summeOk: 0, ohnePruefung: 0, posSoll: 0, posRichtig: 0, betragRichtig: 0, mwstOk: 0, zeichen: 0, fehler: 0, datum: 0, kette: 0, zeit: 0 };

for (const fall of faelle) {
  const gespeichert = values.aus ? (JSON.parse(readFileSync(join(values.aus, `${fall.name}.json`), "utf8")) as { fotos: FotoRoh[] }).fotos : null;
  const fotos = gespeichert ? gespeichert.map((roh) => ({ daten: Buffer.alloc(0), roh })) : await fotosLesen(fall.bilder);
  const e = await erkennen(fotos, gespeichert ? null : modell, {
    heute: new Date(`${fall.soll.datum}T12:00:00Z`),
    kettenSaetze: () => new Map(),
    ...(gespeichert ? { rohNutzen: true, nurRoh: true } : {}),
  });
  if (values.roh) {
    mkdirSync(values.roh, { recursive: true });
    writeFileSync(join(values.roh, `${fall.name}.json`), JSON.stringify({ fotos: e.fotos, bon: e.bon, pruefung: e.pruefung }, null, 1));
  }
  const soll = fall.soll;
  const paare = ausrichten(soll.positionen.map((p) => betragZuCent(p.preis)!), e.bon.positionen);
  let posRichtig = 0, betragRichtig = 0, fehler = 0, zeichen = 0;
  soll.positionen.forEach((s, i) => {
    const ist = paare[i] != null ? e.bon.positionen[paare[i]!] : undefined;
    const sollText = textNormalisieren(s.text);
    zeichen += sollText.length;
    if (!ist) {
      fehler += sollText.length;
      return;
    }
    betragRichtig++;
    if (ist.art === s.art) posRichtig++;
    fehler += levenshtein(sollText, textNormalisieren(ist.text));
  });
  // Satz und Brutto je Zeile; das Kennzeichen ist nur ein Etikett (gedruckt „02“, intern „2“) und wird über die Gruppenprüfung mitgeprüft
  const mwstOk =
    soll.mwst_tabelle.length === e.bon.steuer.length &&
    soll.mwst_tabelle.every((s) => e.bon.steuer.some((t) => t.satz === satzAusText(s.satz) && t.brutto === betragZuCent(s.brutto)));
  const summeOk = e.bon.summe === betragZuCent(soll.summe) && e.pruefung.summe.ok;
  const kette = ketteErkennen(e.bon.markt, e.bon.adresse).kette;
  summen.bons++;
  summen.summeOk += +summeOk;
  summen.ohnePruefung += +e.pruefung.ok;
  summen.posSoll += soll.positionen.length;
  summen.posRichtig += posRichtig;
  summen.betragRichtig += betragRichtig;
  summen.mwstOk += +mwstOk;
  summen.zeichen += zeichen;
  summen.fehler += fehler;
  summen.datum += +(e.bon.datum === soll.datum);
  summen.kette += +(kette === soll.kette);
  summen.zeit += e.dauerMs;
  zeilen.push({
    bon: fall.name,
    summe: summeOk,
    "ohne Prüfung": e.pruefung.ok,
    positionen: `${posRichtig}/${soll.positionen.length}`,
    beträge: `${betragRichtig}/${soll.positionen.length}`,
    mwst: mwstOk,
    cer: zeichen ? +(fehler / zeichen).toFixed(3) : 0,
    datum: e.bon.datum === soll.datum,
    kette,
    versuch: e.versuch,
    aufrufe: e.modellAufrufe,
    "zeit s": +(e.dauerMs / 1000).toFixed(1),
  });
  if (!e.pruefung.ok) console.log(`  ${fall.name}: ${e.pruefung.text ?? e.pruefung.hinweise.join("; ")}`);
}
clearInterval(messung);

console.table(zeilen);
const anteil = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)} %` : "–");
const gesamt = {
  datum: new Date().toISOString(),
  promptVersion: PROMPT_VERSION,
  modell: modell.name,
  bons: summen.bons,
  "Summe stimmt": anteil(summen.summeOk, summen.bons),
  "ohne Prüfung": anteil(summen.ohnePruefung, summen.bons),
  "Positionen richtig (Betrag und Art)": anteil(summen.posRichtig, summen.posSoll),
  "Beträge richtig": anteil(summen.betragRichtig, summen.posSoll),
  "MwSt-Tabelle stimmt": anteil(summen.mwstOk, summen.bons),
  Zeichenfehlerrate: anteil(summen.fehler, summen.zeichen),
  "Datum richtig": anteil(summen.datum, summen.bons),
  "Markt richtig": anteil(summen.kette, summen.bons),
  "Zeit je Bon": `${(summen.zeit / Math.max(1, summen.bons) / 1000).toFixed(1)} s`,
  "VRAM Spitze": vramSpitze ? `${vramSpitze} MiB (vorher ${vramStart} MiB)` : "nicht gemessen",
  "Ziel v1": "Summe ohne Prüfung ≥ 90 %, Beträge ≥ 98 %",
};
console.log(gesamt);
// Nur echte Läufe mit dem Modell ablegen, nicht das Neuauswerten gespeicherter Antworten
if (!values.aus) {
  mkdirSync("eval/ergebnisse", { recursive: true });
  const datei = `eval/ergebnisse/${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`;
  writeFileSync(datei, JSON.stringify({ gesamt, bons: zeilen }, null, 2));
  console.log(`Gespeichert: ${datei}`);
}

/** Soll-Beträge den gelesenen Positionen zuordnen (längste gemeinsame Teilfolge über die Beträge). */
function ausrichten(soll: number[], ist: Position[]): Array<number | null> {
  const n = soll.length, m = ist.length;
  const t = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) t[i]![j] = soll[i] === ist[j]!.preis ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const paare: Array<number | null> = new Array(n).fill(null);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (soll[i] === ist[j]!.preis) (paare[i] = j), i++, j++;
    else if (t[i + 1]![j]! >= t[i]![j + 1]!) i++;
    else j++;
  }
  return paare;
}

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let vorher = d[0]!;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j]!;
      d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, vorher + (a[i - 1] === b[j - 1] ? 0 : 1));
      vorher = tmp;
    }
  }
  return d[b.length]!;
}

function vram(): Promise<number> {
  return new Promise((ok) =>
    execFile("nvidia-smi", ["--query-gpu=memory.used", "--format=csv,noheader,nounits"], (fehler, aus) => ok(fehler ? 0 : Number(aus.trim().split("\n")[0]) || 0)),
  );
}

