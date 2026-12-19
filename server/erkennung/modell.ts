// Das Modell schreibt nur ab. Es wird über die OpenAI-kompatible API von llama-server angesprochen.
import type { RohBon } from "./typen.ts";

/** Ändert sich Prompt oder Schema, ändert sich diese Kennung. Gespeicherte Rohantworten mit anderer Kennung werden neu erzeugt. */
export const PROMPT_VERSION = "2026-12-19.3";

const BETRAG = { type: "string", pattern: "^-?[0-9]{1,4},[0-9]{2}$" };

function bonSchema(abschnitt: { i: number; n: number } | undefined) {
  return {
    type: "object",
    // Im ersten Abschnitt steht der Kopf; ohne Pflichtfeld ließ das Modell den Marktnamen dort weg
    required: !abschnitt ? ["markt", "datum", "positionen", "summe"] : abschnitt.i === 0 ? ["markt", "positionen"] : ["positionen"],
    properties: {
      markt: { type: "string" },
      adresse: { type: "string" },
      datum: { type: "string", description: "wie gedruckt" },
      uhrzeit: { type: "string" },
      positionen: {
        type: "array",
        items: {
          type: "object",
          required: ["text", "preis", "art"],
          properties: {
            text: { type: "string" },
            zusatz: { type: "string", description: "Zusatzzeile wie '1,152 kg x 1,49 EUR/kg'" },
            preis: BETRAG,
            mwst: { type: "string", description: "Steuerkennzeichen hinter dem Preis, z. B. A oder B" },
            art: { type: "string", enum: ["artikel", "rabatt", "pfand", "pfandrueckgabe", "sonstiges"] },
          },
        },
      },
      summe: BETRAG,
      posten: { type: "string", description: "Anzahl Posten, falls gedruckt" },
      zahlart: { type: "string" },
      mwst_tabelle: {
        type: "array",
        items: {
          type: "object",
          required: ["kennzeichen", "satz", "brutto"],
          properties: {
            kennzeichen: { type: "string" },
            satz: { type: "string", pattern: "^[0-9]{1,2}(,[0-9])?$" },
            netto: BETRAG,
            steuer: BETRAG,
            brutto: BETRAG,
          },
        },
      },
    },
  };
}

const PROMPT_BON =
  "Lies diesen deutschen Kassenbon ab. positionen sind nur die gekauften Zeilen OBERHALB der Zeile SUMME, " +
  "jede Zeile mit Preis als eigene Position, Text genau wie gedruckt. Eine Zeile ohne Preis direkt unter einem Artikel " +
  "(z. B. Gewicht x Kilopreis) gehört als zusatz zu der Position, deren Preis in dieser Zusatzzeile steht. " +
  "Rabatte mit art=rabatt, Pfand mit art=pfand. Beträge genau wie gedruckt mit Komma. " +
  "Zu jeder Position das Steuerkennzeichen hinter dem Preis (z. B. A oder B) als mwst. " +
  "SUMME, Zahlung, MwSt-Tabelle und Fußzeile sind keine Positionen. Steht 'Posten: n' über der Summe, gib n als posten an. " +
  "Die MwSt-Tabelle unter der Summe gehört Zeile für Zeile in mwst_tabelle (Kennzeichen, Satz in Prozent ohne %-Zeichen, Netto, Steuer, Brutto bzw. Umsatz). " +
  "Datum und Uhrzeit stehen oft ganz unten.";

function promptAbschnitt(i: number, n: number) {
  return (
    `Dies ist Abschnitt ${i + 1} von ${n} eines langen deutschen Kassenbons, von oben nach unten. Lies nur, was in diesem Abschnitt zu sehen ist, ` +
    "und lass Angaben weg, die hier nicht stehen. positionen sind gekaufte Zeilen mit Preis OBERHALB der Zeile SUMME, Text genau wie gedruckt. " +
    "Unterhalb von SUMME gibt es keine Positionen mehr: Zahlung, Rückgeld, MwSt-Tabelle und Fußzeile sind keine Positionen. " +
    "Eine Zeile ohne Preis direkt unter einem Artikel (z. B. Gewicht x Kilopreis) gehört als zusatz zu dieser Position. " +
    "Rabatte mit art=rabatt, Pfand mit art=pfand. Beträge genau wie gedruckt mit Komma. " +
    "Zu jeder Position das Steuerkennzeichen hinter dem Preis als mwst. " +
    "Steht hier der Kopf, gib markt und adresse an; steht hier SUMME, gib summe an und 'Posten: n' als posten; " +
    "steht hier die MwSt-Tabelle, gib sie Zeile für Zeile als mwst_tabelle an (Satz ohne %-Zeichen, Brutto bzw. Umsatz); " +
    "steht hier Datum oder Uhrzeit, gib sie an."
  );
}

export interface Abschrift {
  daten: RohBon;
  roh: string;
  dauerMs: number;
  tokens: { prompt: number; ausgabe: number };
}

export interface ZuordnungsAnfrage {
  prompt: string;
  schema: object;
}

export interface Modell {
  name: string;
  abschreiben(bild: Buffer, abschnitt?: { i: number; n: number }): Promise<Abschrift>;
  /** Gezielte Nachfrage nach Datum und Uhrzeit, wenn die Abschrift keine enthielt */
  datumLesen(bild: Buffer): Promise<{ datum: string; uhrzeit: string; roh: string }>;
  /** Reine Textfrage mit JSON-Schema, für die Produktzuordnung */
  fragen<T>(anfrage: ZuordnungsAnfrage): Promise<T>;
  erreichbar(): Promise<boolean>;
}

export class ModellNichtErreichbar extends Error {}

export function llamaServer(url: string): Modell {
  const basis = url.replace(/\/$/, "");
  let modellName = "llama-server";

  async function chat(body: object, timeoutMs = 300_000) {
    let antwort: Response;
    try {
      antwort = await fetch(`${basis}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new ModellNichtErreichbar(`Modell unter ${basis} nicht erreichbar: ${(e as Error).message}`);
    }
    if (!antwort.ok) throw new Error(`Modell antwortet mit ${antwort.status}: ${(await antwort.text()).slice(0, 300)}`);
    const json = (await antwort.json()) as {
      model?: string;
      choices: Array<{ message: { content: string }; finish_reason?: string }>;
      usage?: { prompt_tokens: number; completion_tokens: number };
    };
    if (json.model) modellName = json.model;
    return json;
  }

  return {
    get name() {
      return modellName;
    },
    async abschreiben(bild, abschnitt) {
      const start = Date.now();
      const json = await chat({
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${bild.toString("base64")}` } },
              { type: "text", text: abschnitt ? promptAbschnitt(abschnitt.i, abschnitt.n) : PROMPT_BON },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 2500,
        response_format: { type: "json_schema", json_schema: { name: "bon", schema: bonSchema(abschnitt) } },
      });
      const roh = json.choices[0]?.message.content ?? "";
      let daten: RohBon;
      try {
        daten = JSON.parse(roh) as RohBon;
      } catch {
        // Abgeschnittene Antwort (max_tokens): so viel retten wie möglich
        daten = jsonRetten(roh);
      }
      daten.positionen ??= [];
      return {
        daten,
        roh,
        dauerMs: Date.now() - start,
        tokens: { prompt: json.usage?.prompt_tokens ?? 0, ausgabe: json.usage?.completion_tokens ?? 0 },
      };
    },
    async datumLesen(bild) {
      const json = await chat({
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/jpeg;base64,${bild.toString("base64")}` } },
              {
                type: "text",
                text:
                  "Ausschnitt eines deutschen Kassenbons. Steht hier das Datum des Einkaufs (z. B. 18.12.26 oder 18.12.2026, oft mit Uhrzeit, " +
                  "meist unter der MwSt-Tabelle)? Gib Datum und Uhrzeit genau wie gedruckt an, sonst leere Texte.",
              },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 60,
        response_format: {
          type: "json_schema",
          json_schema: { name: "datum", schema: { type: "object", required: ["datum", "uhrzeit"], properties: { datum: { type: "string", maxLength: 24 }, uhrzeit: { type: "string", maxLength: 8 } } } },
        },
      });
      const roh = json.choices[0]?.message.content ?? "{}";
      try {
        const d = JSON.parse(roh) as { datum?: string; uhrzeit?: string };
        return { datum: d.datum ?? "", uhrzeit: d.uhrzeit ?? "", roh };
      } catch {
        return { datum: "", uhrzeit: "", roh };
      }
    },
    async fragen<T>(anfrage: ZuordnungsAnfrage) {
      const json = await chat(
        {
          messages: [{ role: "user", content: anfrage.prompt }],
          temperature: 0,
          max_tokens: 600,
          response_format: { type: "json_schema", json_schema: { name: "antwort", schema: anfrage.schema } },
        },
        120_000,
      );
      return JSON.parse(json.choices[0]?.message.content ?? "{}") as T;
    },
    async erreichbar() {
      try {
        const r = await fetch(`${basis}/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok && modellName === "llama-server") {
          const m = (await (await fetch(`${basis}/v1/models`, { signal: AbortSignal.timeout(2000) })).json().catch(() => null)) as { data?: Array<{ id: string }> } | null;
          if (m?.data?.[0]?.id) modellName = m.data[0].id;
        }
        return r.ok;
      } catch {
        return false;
      }
    },
  };
}

/** Eine abgeschnittene JSON-Antwort bis zur letzten vollständigen Position retten. */
export function jsonRetten(text: string): RohBon {
  const start = text.indexOf("{");
  for (let ende = text.length; ende > start; ende = text.lastIndexOf("}", ende - 1)) {
    if (ende < 0) break;
    const stueck = text.slice(start, ende + 1);
    for (const abschluss of ["", "]}", "]}]}", "}"]) {
      try {
        const d = JSON.parse(stueck + abschluss) as RohBon;
        if (d && typeof d === "object") return { ...d, positionen: Array.isArray(d.positionen) ? d.positionen : [] };
      } catch {
        /* weiter kürzen */
      }
    }
  }
  return { positionen: [] };
}
