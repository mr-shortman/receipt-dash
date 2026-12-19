// Abschnitt 5: Bonzeilen Artikeln und Vergleichsprodukten zuordnen.
// Bestätigte Zuordnung je Kette und normalisiertem Text gilt dauerhaft. Sonst sucht der Code Kandidaten, das Modell wählt oder schlägt vor.
import { jetzt, type Datenbank } from "./db.ts";
import { packungAusText, textNormalisieren } from "./erkennung/umrechnen.ts";
import { aehnlichkeit } from "./erkennung/zusammenfuehren.ts";
import type { Modell } from "./erkennung/modell.ts";
import { kategorieAusMarktart, kategorieAusText, produktAusText } from "./kategorien.ts";

/** Schlüssel einer Bonzeile: normalisierter Text ohne Mengenangaben wie „2 x“ */
export function zeilenSchluessel(text: string): string {
  return textNormalisieren(text).replace(/\b\d+ ?x\b/g, "").replace(/\s+/g, " ").trim();
}

export interface Kandidat {
  typ: "artikel" | "vp";
  id: number;
  name: string;
  beschreibung: string;
  punkte: number;
}

interface ArtikelZeile {
  id: number;
  name: string;
  marke: string | null;
  bio: number;
  packung_menge: number | null;
  packung_einheit: string | null;
  vergleichsprodukt_id: number | null;
  vp: string | null;
  kategorie: string | null;
  texte: string | null;
  ketten: string | null;
}

export function packungText(menge: number | null | undefined, einheit: string | null | undefined): string {
  if (!menge || !einheit) return "";
  if (einheit === "kg") return menge < 1 ? `${Math.round(menge * 1000)} g` : `${String(menge).replace(".", ",")} kg`;
  if (einheit === "l") return menge < 1 ? `${Math.round(menge * 1000)} ml` : `${String(menge).replace(".", ",")} l`;
  return `${menge} Stück`;
}

/** Ähnliche Artikel und Vergleichsprodukte, auch über die Zuordnungen anderer Ketten. */
export function kandidatenSuchen(db: Datenbank, text: string, optionen: { max?: number; kette?: string } = {}): Kandidat[] {
  const q = zeilenSchluessel(text);
  if (!q) return [];
  const woerter = q.split(" ").filter((w) => w.length >= 3);
  const punkte = (s: string | null | undefined) => {
    if (!s) return 0;
    const n = zeilenSchluessel(s);
    let p = aehnlichkeit(q, n);
    // Teilwörter: „mozzar“ in „mozzarella“
    const treffer = woerter.filter((w) => n.includes(w.slice(0, Math.max(3, Math.min(w.length, 6))))).length;
    if (woerter.length) p = Math.max(p, (0.8 * treffer) / woerter.length);
    if (n.includes(q) || q.includes(n)) p = Math.max(p, 0.7);
    return p;
  };

  const artikel = db.alle<ArtikelZeile>(`
    SELECT a.*, v.name AS vp, k.name AS kategorie,
      (SELECT group_concat(z.beispieltext, ' | ') FROM zuordnung z WHERE z.artikel_id = a.id) AS texte,
      (SELECT group_concat(DISTINCT z.kette) FROM zuordnung z WHERE z.artikel_id = a.id) AS ketten
    FROM artikel a
    LEFT JOIN vergleichsprodukt v ON v.id = a.vergleichsprodukt_id
    LEFT JOIN kategorie k ON k.id = COALESCE(v.kategorie_id, a.kategorie_id)`);
  const vps = db.alle<{ id: number; name: string; grundeinheit: string; kategorie: string }>(
    "SELECT v.id, v.name, v.grundeinheit, k.name AS kategorie FROM vergleichsprodukt v JOIN kategorie k ON k.id = v.kategorie_id",
  );

  const liste: Kandidat[] = [];
  for (const a of artikel) {
    const p = Math.max(punkte(a.name), punkte(`${a.marke ?? ""} ${a.name}`), ...(a.texte ?? "").split(" | ").map(punkte));
    if (p < 0.25) continue;
    const teile = [a.marke, a.bio ? "Bio" : null, packungText(a.packung_menge, a.packung_einheit), a.vp ? `Vergleich: ${a.vp}` : null, a.kategorie, a.ketten ? `bei ${a.ketten}` : null];
    liste.push({ typ: "artikel", id: a.id, name: a.name, beschreibung: teile.filter(Boolean).join(", "), punkte: p });
  }
  for (const v of vps) {
    const p = Math.max(punkte(v.name), ...artikel.filter((a) => a.vergleichsprodukt_id === v.id).map((a) => punkte(a.name) * 0.9));
    if (p < 0.25) continue;
    liste.push({ typ: "vp", id: v.id, name: v.name, beschreibung: `Vergleichsprodukt je ${v.grundeinheit === "stk" ? "Stück" : v.grundeinheit}, ${v.kategorie}`, punkte: p });
  }
  return liste.sort((a, b) => b.punkte - a.punkte).slice(0, optionen.max ?? 10);
}

interface ModellBeschreibung {
  produkt: string;
  name: string;
  marke: string;
  kategorie: string;
}

/**
 * Was das Modell liefert: nur eine Beschreibung der Zeile. Im Test wählte das 2B-Modell aus einer Kandidatenliste fast immer
 * Nummer 1 mit „100 % sicher“ und ordnete fast alles „Brot & Backwaren“ zu. Die allgemeine Warenbezeichnung („Mozzarella“)
 * traf es dagegen oft. Deshalb entscheidet der Code: Vergleichsprodukt über den Namen, Kategorie zuerst über Stichwörter.
 */
function beschreibungSchema(kategorien: string[]) {
  return {
    type: "object",
    required: ["produkt", "name", "marke", "kategorie"],
    properties: {
      produkt: { type: "string", maxLength: 40 },
      name: { type: "string", maxLength: 80 },
      marke: { type: "string", maxLength: 40 },
      kategorie: { type: "string", enum: kategorien },
    },
  };
}

/**
 * Keine Kandidatenliste und keine Beispielnamen im Prompt: Das 2B-Modell übernahm im Test jeden Namen, der im Prompt stand
 * („Club-Mate“ wurde zu „Tomaten Rispen“, weil das ein bekanntes Vergleichsprodukt war), und manchmal den Feldtext selbst.
 */
function prompt(zeile: string, kette: string) {
  return (
    `Zeile auf einem deutschen Kassenbon von ${kette}: "${zeile}"\n` +
    "Kassenbons kürzen ab. Was wurde gekauft?\n" +
    "produkt: allgemeine Warenbezeichnung ohne Marke und ohne Menge, ausgeschrieben.\n" +
    "name: die Zeile ausgeschrieben, Abkürzungen aufgelöst (übliche Eigenmarken: G&G = Gut & Günstig, K-Cl. = K-Classic, E.Gen. = Edeka Genussmomente, Herz. = Edeka Herzstücke, Rüg. = Rügenwalder Mühle, Oetk. = Dr. Oetker).\n" +
    "marke: Marke oder leer.\n" +
    "kategorie: die passende Warengruppe."
  );
}

/** Antwort des Modells brauchbar? Nicht die Zeile wiederholt, keine Abkürzung mit Punkt, nicht die Feldbeschreibung abgeschrieben. */
function brauchbar(wert: string | undefined, zeile: string): string | null {
  const w = (wert ?? "").trim();
  if (w.length < 3 || /warenbezeichnung|marke oder|abkürzung/i.test(w)) return null;
  if (/\w\.\w/.test(w) || w.endsWith(".")) return null;
  if (aehnlichkeit(textNormalisieren(w), textNormalisieren(zeile)) > 0.8) return null;
  return w;
}

/** Für alle Positionen ohne Zuordnung: vorhandene Zuordnung verknüpfen oder einen Vorschlag holen. */
export async function offeneZuordnen(db: Datenbank, modell: Modell | null, optionen: { bonId?: number; fortschritt?: (t: string) => void } = {}): Promise<number> {
  const offen = db.alle<{ id: number; schluessel: string; text: string; kette: string; marktart: string | null; einheit: string | null }>(
    `SELECT p.id, p.schluessel, p.text, p.einheit, COALESCE(m.kette, 'Unbekannter Markt') AS kette, m.marktart
     FROM position p JOIN bon b ON b.id = p.bon_id LEFT JOIN markt m ON m.id = b.markt_id
     WHERE p.art = 'artikel' AND p.zuordnung_id IS NULL AND p.schluessel IS NOT NULL AND p.schluessel != ''
       AND b.status IN ('fertig', 'pruefen') ${optionen.bonId ? "AND p.bon_id = ?" : ""}
     ORDER BY b.datum DESC, p.reihenfolge`,
    ...(optionen.bonId ? [optionen.bonId] : []),
  );
  let neu = 0;
  const gruppen = new Map<string, typeof offen>();
  for (const p of offen) gruppen.set(`${p.kette}\u0000${p.schluessel}`, [...(gruppen.get(`${p.kette}\u0000${p.schluessel}`) ?? []), p]);
  let nr = 0;
  for (const [, positionen] of gruppen) {
    nr++;
    const p0 = positionen[0]!;
    let z = db.eine<{ id: number }>("SELECT id FROM zuordnung WHERE kette = ? AND schluessel = ?", p0.kette, p0.schluessel);
    if (!z) {
      if (!modell) continue;
      optionen.fortschritt?.(`Produkte zuordnen ${nr} von ${gruppen.size}`);
      z = { id: await vorschlagHolen(db, modell, p0) };
      neu++;
    }
    for (const p of positionen) db.ausfuehren("UPDATE position SET zuordnung_id = ? WHERE id = ?", z.id, p.id);
  }
  return neu;
}

const EINZELKAUF_MARKTARTEN = new Set(["Baumarkt", "Sonstiges"]);

async function vorschlagHolen(db: Datenbank, modell: Modell, zeile: { text: string; kette: string; schluessel: string; marktart: string | null; einheit: string | null }): Promise<number> {
  const { text, kette, schluessel } = zeile;
  const kategorien = db.alle<{ id: number; name: string }>("SELECT id, name FROM kategorie ORDER BY reihenfolge, name");
  const v = await modell.fragen<ModellBeschreibung>({ prompt: prompt(text, kette), schema: beschreibungSchema(kategorien.map((k) => k.name)) });
  const ausVerzeichnis = produktAusText(text);
  const modellProdukt = brauchbar(v.produkt, text);
  const produkt = ausVerzeichnis?.name ?? modellProdukt;
  const name = brauchbar(v.name, text);

  // Kategorie: Stichwort in der Bonzeile, dann in der Warenbezeichnung, dann Marktart (Bäcker, Drogerie …), zuletzt das Modell
  const ausStichwort = kategorieAusText(text, produkt);
  const katName = ausStichwort ?? kategorieAusMarktart(zeile.marktart) ?? v.kategorie;
  const kategorieId = kategorien.find((k) => k.name === katName)?.id ?? kategorien.find((k) => k.name === "Sonstiges")?.id ?? kategorien[0]!.id;

  const vpVorhanden = produkt ? vergleichsproduktSuchen(db, produkt) : null;
  // Sicherheit aus Übereinstimmungen, nicht aus der Selbsteinschätzung des Modells (die war im Test immer „sicher“)
  let sicherheit = 30;
  if (ausVerzeichnis) sicherheit += 30;
  else if (modellProdukt) sicherheit += 10;
  if (ausStichwort) sicherheit += ausStichwort === v.kategorie ? 25 : 15;
  else if (kategorieAusMarktart(zeile.marktart)) sicherheit += 10;
  if (vpVorhanden) sicherheit += 10;
  sicherheit = Math.max(0, Math.min(100, sicherheit));

  const einzelkauf = EINZELKAUF_MARKTARTEN.has(zeile.marktart ?? "") || katName === "Baumarkt & Garten";
  const schwelle = Number(db.einstellung("schwelle_ohne_pruefung"));
  const packung = packungAusText(text) ?? (name ? packungAusText(name) : null);
  // „Edeka“ als Marke auf einem Edeka-Bon hat das Modell im Test fast immer erfunden
  const markeRoh = (v.marke ?? "").trim();
  const marke = markeRoh && markeRoh.toLowerCase() !== kette.toLowerCase() && !markeRoh.endsWith(".") ? markeRoh : "";

  return db.transaktion(() => {
    let vpId: number | null = null;
    if (!einzelkauf && produkt) {
      const grundeinheit = zeile.einheit === "kg" || zeile.einheit === "l" ? zeile.einheit : (packung?.einheit ?? ausVerzeichnis?.einheit ?? "stk");
      vpId = vpVorhanden ?? vergleichsproduktFinden(db, produkt, grundeinheit, kategorieId);
    }
    // Gleicher Markenartikel aus einer anderen Kette: gleiche Marke, gleiches Vergleichsprodukt, gleiche Packung
    const gleich =
      vpId && marke && packung
        ? db.eine<{ id: number }>(
            "SELECT id FROM artikel WHERE vergleichsprodukt_id = ? AND lower(marke) = lower(?) AND packung_menge = ? AND packung_einheit = ? LIMIT 1",
            vpId,
            marke,
            packung.menge,
            packung.einheit,
          )
        : undefined;
    const artikelId =
      gleich?.id ??
      db.einfuegen("artikel", {
        name: name ?? text,
        marke: marke || null,
        bio: /\bbio\b/i.test(text),
        packung_menge: packung?.menge ?? null,
        packung_einheit: packung?.einheit ?? null,
        vergleichsprodukt_id: vpId,
        kategorie_id: vpId ? null : kategorieId,
        angelegt: jetzt(),
      });
    return db.einfuegen("zuordnung", {
      kette,
      schluessel,
      beispieltext: text,
      artikel_id: artikelId,
      bestaetigt: false,
      ohne_pruefung: einzelkauf && sicherheit >= schwelle,
      vorgeschlagen_von: "modell",
      sicherheit,
      begruendung: [
        ausVerzeichnis ? `Warenverzeichnis: „${ausVerzeichnis.name}“` : modellProdukt ? `Modell: „${modellProdukt}“` : "Modell ohne brauchbare Antwort",
        ausStichwort ? `Kategorie aus Stichwort` : `Kategorie vom ${kategorieAusMarktart(zeile.marktart) ? "Markttyp" : "Modell"}`,
        vpVorhanden ? "Vergleichsprodukt bekannt" : null,
        gleich ? "gleicher Markenartikel wie in anderer Kette" : null,
      ]
        .filter(Boolean)
        .join(", "),
      geaendert: jetzt(),
    });
  });
}

/** Vorhandenes Vergleichsprodukt mit (fast) gleichem Namen */
export function vergleichsproduktSuchen(db: Datenbank, name: string): number | null {
  const n = zeilenSchluessel(name);
  if (!n) return null;
  let bestes: { id: number; p: number } | null = null;
  for (const v of db.alle<{ id: number; name: string }>("SELECT id, name FROM vergleichsprodukt")) {
    const p = aehnlichkeit(n, zeilenSchluessel(v.name));
    if (p >= 0.85 && (!bestes || p > bestes.p)) bestes = { id: v.id, p };
  }
  return bestes?.id ?? null;
}

/** Vergleichsprodukt mit diesem Namen (ohne Groß- und Kleinschreibung) oder ein neues */
export function vergleichsproduktFinden(db: Datenbank, name: string, grundeinheit: string, kategorieId: number): number {
  const vorhanden = db.eine<{ id: number }>("SELECT id FROM vergleichsprodukt WHERE lower(name) = lower(?)", name);
  if (vorhanden) return vorhanden.id;
  const einheit = ["kg", "l", "stk"].includes(grundeinheit) ? grundeinheit : "stk";
  return db.einfuegen("vergleichsprodukt", { name, grundeinheit: einheit, kategorie_id: kategorieId });
}

/** Artikel ohne Zuordnung, die das Modell angelegt hatte, wegräumen */
export function verwaisteArtikelLoeschen(db: Datenbank) {
  db.ausfuehren("DELETE FROM artikel WHERE id NOT IN (SELECT artikel_id FROM zuordnung WHERE artikel_id IS NOT NULL)");
  db.ausfuehren(
    "DELETE FROM vergleichsprodukt WHERE id NOT IN (SELECT vergleichsprodukt_id FROM artikel WHERE vergleichsprodukt_id IS NOT NULL)",
  );
}
