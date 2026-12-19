// Märkte vergleichen: je Marktart der Grundpreis jedes Vergleichsprodukts je Kette, der günstigste markiert, dazu der eigene Warenkorb.
import { euro, grundpreis, prozent } from "../../shared/geld.ts";
import { Laden, Link, useDaten, useParameter } from "../lib.tsx";
import { aktuellerMonat } from "../zeitraum.tsx";

interface Gruppe {
  marktart: string;
  ketten: Array<{ kette: string; ausgabe: number; produkte: number }>;
  produkte: Array<{ vpId: number; name: string; einheit: string; kategorie: string | null; preise: Record<string, { median: number; n: number }>; guenstigste: string | null }>;
  warenkorb: { gewaehlt: string[]; kosten: Array<{ kette: string; kosten: number }>; bezahlt: number; abdeckung: number; produkte: number; produkteGesamt: number };
}

interface Daten {
  zeitraum: { text: string; preisText: string };
  gruppen: Gruppe[];
  marken: Array<{ artikelId: number; name: string; marke: string | null; preise: Record<string, { median: number; n: number }>; guenstigste: string | null }>;
}

export function Maerkte() {
  const [suche, setzen] = useParameter();
  const auswahl = suche.get("auswahl");
  const { daten: d, fehler } = useDaten<Daten>(`/auswertung/maerkte?bis=${aktuellerMonat()}${auswahl ? `&auswahl=${encodeURIComponent(auswahl)}` : ""}`);
  const auswahlObjekt = auswahl ? (JSON.parse(auswahl) as Record<string, string[]>) : {};

  function umschalten(g: Gruppe, kette: string) {
    const jetzt = new Set(g.warenkorb.gewaehlt);
    if (jetzt.has(kette)) jetzt.delete(kette);
    else jetzt.add(kette);
    setzen({ auswahl: JSON.stringify({ ...auswahlObjekt, [g.marktart]: [...jetzt] }) });
  }

  return (
    <div className="stapel">
      <div className="kopf">
        <div>
          <h1>Märkte vergleichen</h1>
          {d && <div className="unterzeile">Preise: Median {d.zeitraum.preisText}, nur bestätigte Zuordnungen</div>}
        </div>
      </div>
      {!d ? (
        <Laden fehler={fehler} />
      ) : !d.gruppen.length ? (
        <div className="karte leer-zustand">Noch keine Einkäufe in den letzten Monaten.</div>
      ) : (
        <>
          {d.gruppen.map((g) => {
            const ketten = g.ketten.filter((k) => k.produkte > 0);
            const mehrere = g.produkte.filter((p) => Object.keys(p.preise).length > 1);
            return (
              <section key={g.marktart} className="karte stapel">
                <div className="karte-kopf" style={{ marginBottom: 0 }}>
                  <h2>{g.marktart}</h2>
                  <span className="klein leise">{g.ketten.map((k) => k.kette).join(", ")}</span>
                </div>

                {ketten.length >= 2 && (
                  <div className="stapel">
                    <div className="chips" aria-label="Ketten im Warenkorbvergleich">
                      {ketten.map((k) => (
                        <button key={k.kette} className="chip" aria-pressed={g.warenkorb.gewaehlt.includes(k.kette)} onClick={() => umschalten(g, k.kette)}>
                          {k.kette}
                        </button>
                      ))}
                    </div>
                    {g.warenkorb.produkte > 0 && g.warenkorb.kosten.length >= 2 ? (
                      <div>
                        <p style={{ margin: 0 }}>
                          Dein Warenkorb aus {d.zeitraum.text} ({g.warenkorb.produkte} von {g.warenkorb.produkteGesamt} Produkten, bezahlt {euro(g.warenkorb.bezahlt)}) hätte gekostet:
                        </p>
                        <ul className="balkenliste" style={{ marginTop: 8 }}>
                          {g.warenkorb.kosten.map((k, i) => {
                            const max = Math.max(...g.warenkorb.kosten.map((x) => x.kosten));
                            return (
                              <li key={k.kette}>
                                <div>
                                  <span className="name">
                                    {k.kette} {i === 0 && <span className="abzeichen gut">am günstigsten</span>}
                                  </span>
                                  <span className="wert">{euro(k.kosten)}</span>
                                  <span className="balken" aria-hidden="true">
                                    <i style={{ width: `${(k.kosten / max) * 100}%` }} />
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                        <p className="klein leise" style={{ margin: "6px 0 0" }}>
                          Abdeckung: {prozent(g.warenkorb.abdeckung)} deiner Ausgaben für vergleichbare Produkte in dieser Marktart. Gezählt sind nur Produkte mit Preisen in allen gewählten Märkten.
                        </p>
                      </div>
                    ) : (
                      <p className="klein leise" style={{ margin: 0 }}>
                        Für einen Warenkorbvergleich braucht es Produkte, die in allen gewählten Märkten gekauft und bestätigt wurden.
                      </p>
                    )}
                  </div>
                )}

                {g.produkte.length > 0 ? (
                  <div className="tabelle-huelle">
                    <table>
                      <thead>
                        <tr>
                          <th>Vergleichsprodukt</th>
                          {ketten.map((k) => (
                            <th key={k.kette} className="zahl">
                              {k.kette}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(mehrere.length ? [...mehrere, ...g.produkte.filter((p) => Object.keys(p.preise).length <= 1)] : g.produkte).map((p) => (
                          <tr key={p.vpId}>
                            <td>
                              <Link href={`/produkt/vp/${p.vpId}`}>{p.name}</Link>
                            </td>
                            {ketten.map((k) => {
                              const preis = p.preise[k.kette];
                              return (
                                <td key={k.kette} className={`zahl ${p.guenstigste === k.kette ? "guenstigst" : ""}`} title={preis ? `${preis.n} ${preis.n === 1 ? "Kauf" : "Käufe"}` : undefined}>
                                  {preis ? grundpreis(preis.median, p.einheit) : <span className="leise">–</span>}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="leise klein" style={{ margin: 0 }}>
                    Noch keine bestätigten Vergleichsprodukte mit Grundpreis. Bestätige Zuordnungen unter <Link href="/pruefen">Prüfen</Link>.
                  </p>
                )}
                {mehrere.length > 0 && <p className="klein leise" style={{ margin: 0 }}>✓ günstigster Markt für dieses Produkt</p>}
              </section>
            );
          })}

          {d.marken.length > 0 && (
            <section className="karte">
              <h2>Markenartikel direkt verglichen</h2>
              <div className="tabelle-huelle">
                <table>
                  <thead>
                    <tr>
                      <th>Artikel</th>
                      <th>Preise je Stück</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.marken.map((m) => (
                      <tr key={m.artikelId}>
                        <td>
                          <Link href={`/produkt/artikel/${m.artikelId}`}>{m.name}</Link>
                        </td>
                        <td>
                          {Object.entries(m.preise)
                            .sort((a, b) => a[1].median - b[1].median)
                            .map(([k, p], i) => (
                              <span key={k} className={i === 0 ? "fett" : "leise"}>
                                {i > 0 && " · "}
                                {k} {euro(Math.round(p.median))}
                                {i === 0 && " ✓"}
                              </span>
                            ))}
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
