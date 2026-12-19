// Liste aller Bons. Mit Filter aus einer angeklickten Zahl: zeigt, welche Bons sie ergeben und mit welchem Anteil.
import { useEffect, useRef, useState } from "react";
import { datumDe, euro } from "../../shared/geld.ts";
import type { Status } from "../App.tsx";
import { Icon, Laden, Link, StatusAbzeichen, useDaten, useParameter } from "../lib.tsx";

interface BonZeile {
  id: number;
  datum: string | null;
  uhrzeit: string | null;
  summe: number | null;
  status: string;
  fortschritt: string | null;
  pruef_text: string | null;
  abweichung_ok: number;
  kette: string | null;
  filiale: string | null;
  marktart: string | null;
  fotos: number;
  foto_id: number | null;
  positionen: number;
  unbestaetigt: number;
  anteil: number | null;
  treffer?: string | null;
  angelegt: string;
  fehler: string | null;
}

const FILTERNAMEN: Record<string, string> = {
  q: "Suche",
  kette: "Markt",
  marktart: "Marktart",
  ohne: "ohne",
  kategorie: "Kategorie",
  satz: "Steuersatz",
  vp: "Vergleichsprodukt",
  artikel: "Artikel",
  offen: "nicht zugeordnet",
  bonrabatt: "bonweite Rabatte",
  pfand: "mit Pfand",
  status: "Status",
  unbestaetigt: "unbestätigt",
};

export function Bons({ status }: { status: Status | null }) {
  const [suche, setzen] = useParameter();
  const [suchtext, setText] = useState(suche.get("q") ?? "");
  const geschrieben = useRef(suche.get("q"));
  // Der Suchbegriff erreicht die Adresse 300 ms nach der letzten Eingabe, ohne neuen Verlaufseintrag
  useEffect(() => {
    const t = setTimeout(() => {
      const wert = suchtext.trim();
      geschrieben.current = wert;
      setzen({ q: wert });
    }, 300);
    return () => clearTimeout(t);
  }, [suchtext, setzen]);
  // Ändert sich die Adresse von anderer Seite (zum Beispiel „Alle Bons“), folgt das Feld
  useEffect(() => {
    const q = suche.get("q") ?? "";
    if (q !== (geschrieben.current ?? "")) setText(q);
  });
  const abfrage = suche.toString();
  const aktiv = !!status?.warteschlange.aktiv || (status?.warteschlange.wartend ?? 0) > 0;
  const { daten, fehler } = useDaten<{ bons: BonZeile[] }>(`/bons${abfrage ? `?${abfrage}` : ""}`, { intervall: aktiv ? 3000 : 20000 });
  const kategorien = useDaten<Array<{ id: number; name: string }>>(suche.get("kategorie") ? "/kategorien" : null);

  const fehlerMeldung = suche.get("fehler");
  const filter = [...suche.entries()].filter(([k]) => k !== "von" && k !== "bis" && k !== "monat" && k !== "fehler");
  const zeitraum = suche.get("von") && suche.get("bis") ? `${datumDe(suche.get("von"))} bis ${datumDe(new Date(Date.parse(suche.get("bis")!) - 86400000).toISOString())}` : null;
  const wert = (k: string, v: string) =>
    k === "kategorie" ? (v === "0" ? "noch nicht zugeordnet" : (kategorien.daten?.find((x) => String(x.id) === v)?.name ?? v)) : k === "satz" ? `${v} %` : ["offen", "bonrabatt", "pfand", "unbestaetigt"].includes(k) ? "" : v;
  const summeAnteil = daten?.bons.reduce((a, b) => a + (b.anteil ?? 0), 0) ?? 0;

  return (
    <div className="stapel">
      <div className="kopf">
        <h1>Bons</h1>
        <Link href="/erfassen" className="knopf primaer">
          <Icon name="kamera" /> Bon fotografieren
        </Link>
      </div>
      {fehlerMeldung && (
        <div className="meldung kritisch" style={{ alignItems: "center" }}>
          <Icon name="warnung" />
          <div className="wachsen">{fehlerMeldung}</div>
          <button className="knopf klein" onClick={() => setzen({ fehler: null })}>
            Ausblenden
          </button>
        </div>
      )}
      {(filter.length > 0 || zeitraum) && (
        <div className="meldung" style={{ alignItems: "center" }}>
          <Icon name="info" />
          <div className="wachsen">
            <div>
              {zeitraum && <span>{zeitraum}</span>}
              {filter.map(([k, v]) => (
                <span key={k}>
                  {" · "}
                  {FILTERNAMEN[k] ?? k}
                  {wert(k, v) ? `: ${wert(k, v)}` : ""}
                </span>
              ))}
            </div>
            {daten && daten.bons.some((b) => b.anteil != null) && <div className="klein leise">Zusammen {euro(summeAnteil)} aus {daten.bons.length} Bons</div>}
          </div>
          <button className="knopf klein" onClick={() => setzen({ von: null, bis: null, monat: null, ...Object.fromEntries(filter.map(([k]) => [k, null])) }, false)}>
            Alle Bons
          </button>
        </div>
      )}
      <input
        type="search"
        value={suchtext}
        onChange={(e) => setText(e.target.value)}
        placeholder="Artikel, Marke oder Markt suchen"
        aria-label="Bons durchsuchen"
      />
      {!daten ? (
        <Laden fehler={fehler} />
      ) : !daten.bons.length ? (
        <div className="karte leer-zustand">
          <span className="abzeichen-gross leise">
            <Icon name="bons" />
          </span>
          <p className="titel">Keine Bons{filter.length || zeitraum ? " für diesen Filter" : ""}</p>
          <Link href="/erfassen" className="knopf primaer">
            <Icon name="kamera" /> Bon fotografieren
          </Link>
        </div>
      ) : (
        <div className="karte liste-karte">
          <ul className="bonliste">
            {daten.bons.map((b) => (
              <li key={b.id}>
                <Link href={`/bons/${b.id}`}>
                  {b.foto_id ? <img src={`/api/fotos/${b.foto_id}/vorschau?breite=120`} alt="" loading="lazy" /> : <span className="platzhalter" />}
                  <span style={{ minWidth: 0 }}>
                    <span className="titel">{b.kette ?? (b.status === "fertig" || b.status === "pruefen" ? "Markt unbekannt" : "Neuer Bon")}</span>
                    <span className="klein leise" style={{ display: "block" }}>
                      {b.datum ? `${datumDe(b.datum)}${b.uhrzeit ? `, ${b.uhrzeit}` : ""}` : `hochgeladen ${datumDe(b.angelegt)}`}
                      {b.fotos > 1 ? ` · ${b.fotos} Fotos` : ""}
                      {b.unbestaetigt > 0 && b.status === "fertig" ? ` · ${b.unbestaetigt} ${b.unbestaetigt === 1 ? "Zeile" : "Zeilen"} unbestätigt` : ""}
                    </span>
                    {b.treffer && (
                      <span className="klein leise" style={{ display: "block" }}>
                        {b.treffer}
                      </span>
                    )}
                    <span className="zeile" style={{ marginTop: 6 }}>
                      <StatusAbzeichen status={b.status} abweichungOk={!!b.abweichung_ok} />
                      {b.fortschritt && <span className="klein leise">{b.fortschritt}</span>}
                      {b.status === "pruefen" && b.pruef_text && <span className="klein leise">{b.pruef_text}</span>}
                      {b.status === "fehler" && b.fehler && <span className="klein leise">{b.fehler}</span>}
                    </span>
                  </span>
                  <span className="betrag">
                    <span className="fett">{euro(b.summe)}</span>
                    {b.anteil != null && <span className="klein leise zahlen" style={{ display: "block" }}>davon {euro(b.anteil)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
