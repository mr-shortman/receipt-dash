// Monatszusammenfassung: Sätze aus festen Vorlagen, alle gekauften Produkte sortierbar, Neues und nicht mehr Gekauftes.
import { useState } from "react";
import { datumDe, euro, zahl } from "../../shared/geld.ts";
import { Laden, Link, useDaten, Zahl } from "../lib.tsx";
import { MarktartFilter, useZeitraum, Zeitraumwahl } from "../zeitraum.tsx";

interface Produkt {
  schluessel: string;
  artikelId: number | null;
  vpId: number | null;
  name: string;
  kategorie: string | null;
  kaeufe: number;
  menge: number;
  einheit: string | null;
  ausgabe: number;
  maerkte: string[];
  bestaetigt: boolean;
  zugeordnet: boolean;
}

interface Daten {
  zeitraum: { text: string };
  saetze: string[];
  produkte: Produkt[];
  neu: Produkt[];
  nichtMehr: Array<{ artikelId: number; name: string; letzterKauf: string; kaeufe: number }>;
  aenderungen: Array<{ artikelId: number; name: string; vorher: number; jetzt: number; differenz: number; einheit: string | null }>;
}

type Spalte = "name" | "kaeufe" | "ausgabe" | "kategorie";

export function Zusammenfassung() {
  const z = useZeitraum();
  const { daten: d, fehler } = useDaten<Daten>(`/auswertung/zusammenfassung?${z.abfrage}`);
  const marktarten = useDaten<{ alleMarktarten: string[] }>(`/auswertung/monat?${z.abfrage}`);
  const [sortierung, setSortierung] = useState<{ spalte: Spalte; ab: boolean }>({ spalte: "ausgabe", ab: true });

  const produkte = [...(d?.produkte ?? [])].sort((a, b) => {
    const r =
      sortierung.spalte === "name"
        ? a.name.localeCompare(b.name, "de")
        : sortierung.spalte === "kategorie"
          ? (a.kategorie ?? "~").localeCompare(b.kategorie ?? "~", "de")
          : sortierung.spalte === "kaeufe"
            ? a.kaeufe - b.kaeufe
            : a.ausgabe - b.ausgabe;
    return sortierung.ab ? -r : r;
  });
  const kopf = (spalte: Spalte, text: string, zahlSpalte = false) => (
    <th className={zahlSpalte ? "zahl" : undefined} aria-sort={sortierung.spalte === spalte ? (sortierung.ab ? "descending" : "ascending") : undefined}>
      <button onClick={() => setSortierung({ spalte, ab: sortierung.spalte === spalte ? !sortierung.ab : spalte !== "name" && spalte !== "kategorie" })}>
        {text} {sortierung.spalte === spalte ? (sortierung.ab ? "↓" : "↑") : ""}
      </button>
    </th>
  );

  return (
    <div className="stapel">
      <Zeitraumwahl titel={`Zusammenfassung ${d?.zeitraum.text ?? ""}`} />
      {marktarten.daten && <MarktartFilter marktarten={marktarten.daten.alleMarktarten} />}
      {!d ? (
        <Laden fehler={fehler} />
      ) : (
        <>
          <section className="karte saetze">
            {d.saetze.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </section>

          {d.produkte.length > 0 && (
            <section className="karte">
              <div className="karte-kopf">
                <h2>Gekaufte Produkte</h2>
                <span className="klein leise">{d.produkte.length} Produkte</span>
              </div>
              <div className="tabelle-huelle">
                <table>
                  <thead>
                    <tr>
                      {kopf("name", "Produkt")}
                      {kopf("kategorie", "Kategorie")}
                      {kopf("kaeufe", "Käufe", true)}
                      <th className="zahl">Menge</th>
                      {kopf("ausgabe", "Ausgabe", true)}
                      <th>Markt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {produkte.map((p) => (
                      <tr key={p.schluessel}>
                        <td>
                          {p.artikelId ? <Link href={p.vpId ? `/produkt/vp/${p.vpId}` : `/produkt/artikel/${p.artikelId}`}>{p.name}</Link> : <span className="leise">{p.name}</span>}
                          {!p.zugeordnet ? <span className="abzeichen" style={{ marginLeft: 6 }}>nicht zugeordnet</span> : !p.bestaetigt ? <span className="vorgeschlagen-mark" title="Zuordnung noch nicht bestätigt">?</span> : null}
                        </td>
                        <td className="leise">{p.kategorie ?? "–"}</td>
                        <td className="zahl">{p.kaeufe}</td>
                        <td className="zahl">{p.einheit === "stk" ? `${zahl(p.menge)}×` : `${zahl(Math.round(p.menge * 1000) / 1000)} ${p.einheit}`}</td>
                        <td className="zahl">
                          <Zahl cent={p.ausgabe} bons={p.artikelId ? { artikel: p.artikelId, von: z.von, bis: z.bis, ohne: z.ohne || undefined } : null} />
                        </td>
                        <td className="leise">{p.maerkte.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="raster zwei">
            <section className="karte">
              <h2>Zum ersten Mal gekauft</h2>
              {d.neu.length ? (
                <ul className="einfach">
                  {d.neu.map((p) => (
                    <li key={p.schluessel}>
                      <Link href={p.vpId ? `/produkt/vp/${p.vpId}` : `/produkt/artikel/${p.artikelId}`}>{p.name}</Link> <span className="leise">· {euro(p.ausgabe)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="leise">Nichts Neues.</p>
              )}
            </section>
            <section className="karte">
              <h2>Diesmal nicht gekauft</h2>
              <p className="klein leise" style={{ margin: "-8px 0 12px" }}>
                In mindestens zwei der drei Monate davor gekauft
              </p>
              {d.nichtMehr.length ? (
                <ul className="einfach">
                  {d.nichtMehr.map((p) => (
                    <li key={p.artikelId}>
                      <Link href={`/produkt/artikel/${p.artikelId}`}>{p.name}</Link> <span className="leise">· zuletzt {datumDe(p.letzterKauf)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="leise">Nichts weggefallen.</p>
              )}
            </section>
          </div>

          {d.aenderungen.length > 0 && (
            <section className="karte">
              <h2>Preisänderungen gegenüber dem letzten Kauf</h2>
              <div className="tabelle-huelle">
                <table>
                  <thead>
                    <tr>
                      <th>Produkt</th>
                      <th className="zahl">vorher</th>
                      <th className="zahl">jetzt</th>
                      <th className="zahl">Änderung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.aenderungen.map((a) => (
                      <tr key={a.artikelId}>
                        <td>
                          <Link href={`/produkt/artikel/${a.artikelId}`}>{a.name}</Link>
                          {a.einheit && <span className="leise"> je {a.einheit}</span>}
                        </td>
                        <td className="zahl">{euro(a.vorher)}</td>
                        <td className="zahl">{euro(a.jetzt)}</td>
                        <td className={`zahl delta ${a.differenz > 0 ? "hoch" : "runter"}`}>
                          {a.differenz > 0 ? "▲ +" : "▼ "}
                          {euro(a.differenz)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
