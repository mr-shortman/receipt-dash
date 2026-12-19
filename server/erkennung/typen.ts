// Typen der Erkennung. „Roh“ ist, was das Modell liefert (Beträge als Text), der Rest ist vom Code umgerechnet.

export type Art = "artikel" | "rabatt" | "pfand" | "pfandrueckgabe" | "bonrabatt";
export const ARTEN: Art[] = ["artikel", "rabatt", "pfand", "pfandrueckgabe", "bonrabatt"];
export type Einheit = "kg" | "l" | "stk";

export interface RohPosition {
  text: string;
  zusatz?: string;
  preis: string;
  mwst?: string;
  art?: string;
  /** Vertikale Lage der Zeile im Bild, 0 = oben, 1000 = unten */
  y?: number;
}

export interface RohMwst {
  kennzeichen: string;
  satz: string;
  netto?: string;
  steuer?: string;
  brutto: string;
}

export interface RohBon {
  markt?: string;
  adresse?: string;
  datum?: string;
  uhrzeit?: string;
  zahlart?: string;
  summe?: string;
  posten?: string;
  positionen: RohPosition[];
  mwst_tabelle?: RohMwst[];
}

/** Ein Teil der Abschrift: ein Foto oder ein Abschnitt davon. */
export interface RohTeil {
  foto: number;
  /** Lage des Abschnitts im Foto, als Anteil der Höhe (0..1) */
  oben: number;
  unten: number;
  daten: RohBon;
}

export interface Position {
  reihenfolge: number;
  foto: number;
  /** Lage im Foto, 0..1 von oben, oder null */
  y: number | null;
  rohtext: string;
  text: string;
  zusatz: string | null;
  preis: number;
  kennzeichen: string | null;
  kennzeichenGedruckt: boolean;
  satz: number | null;
  art: Art;
  artModell: string | null;
  menge: number | null;
  einheit: Einheit | null;
  /** Preis je Einheit in Cent (bei Kraftstoff mit Bruchteilen) */
  einzelpreis: number | null;
  /** Packungsgröße aus dem Text, in Grundeinheit (kg, l, stk) */
  packung: { menge: number; einheit: Einheit } | null;
  /** Index der Artikelposition, zu der Rabatt oder Pfand gehört */
  bezug: number | null;
}

export interface Steuerzeile {
  kennzeichen: string;
  satz: number;
  netto: number;
  steuer: number;
  brutto: number;
  gelesen: boolean;
}

export interface Bon {
  markt: string | null;
  adresse: string | null;
  datum: string | null;
  uhrzeit: string | null;
  zahlart: string | null;
  summe: number | null;
  posten: number | null;
  positionen: Position[];
  steuer: Steuerzeile[];
}

export interface Pruefung {
  ok: boolean;
  summe: { positionen: number; bon: number | null; differenz: number | null; ok: boolean };
  steuer: Array<{ kennzeichen: string; satz: number | null; positionen: number; brutto: number | null; differenz: number | null; ok: boolean }>;
  /** Kennzeichen, für die die Zuordnung Buchstabe → Satz aus früheren Bons kam */
  kennzeichenAusKette: boolean;
  datum: { ok: boolean; grund: string | null };
  posten: { gelesen: number | null; gezaehlt: number; ok: boolean | null };
  hinweise: string[];
  /** Kurzer Text für Liste und Prüfliste, z. B. „Positionen 14,45 €, Bon 14,85 €: 0,40 € fehlen“ */
  text: string | null;
}
