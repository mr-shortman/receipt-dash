// Persönlicher Preisindex (Laspeyres) über die Produkte, die dieser Haushalt wirklich kauft.
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { grundpreis, monatsname, monatVerschieben, prozentMitVorzeichen } from "../../shared/geld.ts";
import { Icon, Laden, Link, useDaten, useParameter } from "../lib.tsx";
import { aktuellerMonat } from "../zeitraum.tsx";

interface Index {
  index: number;
  n: number;
}
interface Daten {
  monat: string;
  mindestens: number;
  vergleichsprodukte: number;
  mom: Index | null;
  yoy: Index | null;
  momN: number;
  yoyN: number;
  kurve: Array<{ monat: string; index: number | null; n: number }>;
  kategorien: Array<{ name: string; mom: Index | null; yoy: Index | null; momN: number; yoyN: number }>;
  aenderungen: Array<{ vpId: number; name: string; kette: string; einheit: string; vorher: number; jetzt: number; aenderung: number }>;
}

export function Inflation() {
  const [suche, setzen] = useParameter();
  const monat = suche.get("monat") ?? aktuellerMonat();
  const { daten: d, fehler } = useDaten<Daten>(`/auswertung/inflation?monat=${monat}`);
  const blaettern = (n: number) => setzen({ monat: monatVerschieben(monat, n) });

  return (
    <div className="stapel">
      <div className="kopf">
        <div className="monatswahl">
          <h1>Preise & Inflation · {monatsname(monat)}</h1>
          <span className="pfeile">
            <button className="knopf leer" onClick={() => blaettern(-1)} aria-label="Vormonat">
              <Icon name="links" />
            </button>
            <button className="knopf leer" onClick={() => blaettern(1)} aria-label="Nächster Monat" disabled={monat >= aktuellerMonat()}>
              <Icon name="rechts" />
            </button>
          </span>
        </div>
      </div>
      {!d ? (
        <Laden fehler={fehler} />
      ) : (
        <>
          <div className="kennzahlen" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <Kachel titel={`gegenüber ${monatsname(monatVerschieben(monat, -1))}`} index={d.mom} n={d.momN} mindestens={d.mindestens} />
            <Kachel titel={`gegenüber ${monatsname(monatVerschieben(monat, -12))}`} index={d.yoy} n={d.yoyN} mindestens={d.mindestens} />
          </div>
          {!d.mom && !d.yoy && (
            <div className="meldung">
              <Icon name="info" />
              <div>
                Der Index erscheint, sobald mindestens {d.mindestens} bestätigte Vergleichsprodukte in beiden Zeiträumen im selben Markt gekauft wurden. Bisher sind es {Math.max(d.momN, d.yoyN)},
                es fehlen noch {d.mindestens - Math.max(d.momN, d.yoyN)}. Insgesamt gibt es {d.vergleichsprodukte} bestätigte Vergleichsprodukte mit Grundpreis.
              </div>
            </div>
          )}

          <section className="karte">
            <div className="karte-kopf">
              <h2>Persönlicher Preisindex</h2>
              <span className="klein leise">gleitend über 3 Monate, verkettet, Start = 100</span>
            </div>
            {d.kurve.some((k) => k.index != null) ? (
              <div className="diagramm">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={d.kurve} margin={{ top: 8, right: 16, bottom: 4, left: 4 }}>
                    <CartesianGrid stroke="var(--linie)" vertical={false} />
                    <XAxis dataKey="monat" tickFormatter={(m: string) => monatsname(m, false).slice(0, 3) + " " + m.slice(2, 4)} stroke="var(--achse)" tick={{ fill: "var(--text-2)", fontSize: 12 }} tickLine={false} />
                    <YAxis domain={["auto", "auto"]} stroke="var(--achse)" tick={{ fill: "var(--text-2)", fontSize: 12 }} tickLine={false} axisLine={false} width={40} />
                    <ReferenceLine y={100} stroke="var(--achse)" strokeDasharray="6 4" strokeWidth={1.5} label={{ value: "Start 100", position: "insideTopLeft", fill: "var(--text-2)", fontSize: 12 }} />
                    <Tooltip
                      content={({ active, payload }) => {
                        const p = payload?.[0]?.payload as Daten["kurve"][number] | undefined;
                        if (!active || !p) return null;
                        return (
                          <div className="diagramm-tooltip">
                            <div className="fett">{p.index != null ? p.index.toLocaleString("de-DE", { maximumFractionDigits: 1 }) : "zu wenig Daten"}</div>
                            <div>{monatsname(p.monat)}</div>
                            <div className="klein leise">{p.n} Vergleichsprodukte</div>
                          </div>
                        );
                      }}
                    />
                    <Line dataKey="index" stroke="var(--akzent)" strokeWidth={2} dot={{ r: 4, fill: "var(--akzent)", stroke: "var(--flaeche)", strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="leise">Noch zu wenig Daten für eine Kurve.</p>
            )}
          </section>

          <div className="raster zwei">
            <section className="karte">
              <h2>Je Kategorie</h2>
              <div className="tabelle-huelle">
                <table>
                  <thead>
                    <tr>
                      <th>Kategorie</th>
                      <th className="zahl">Vormonat</th>
                      <th className="zahl">Vorjahr</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.kategorien.map((k) => (
                      <tr key={k.name}>
                        <td>{k.name}</td>
                        <td className="zahl">{k.mom ? <Aenderung index={k.mom} /> : <span className="leise">{k.momN ? `${k.momN} Prod.` : "–"}</span>}</td>
                        <td className="zahl">{k.yoy ? <Aenderung index={k.yoy} /> : <span className="leise">{k.yoyN ? `${k.yoyN} Prod.` : "–"}</span>}</td>
                      </tr>
                    ))}
                    {!d.kategorien.length && (
                      <tr>
                        <td colSpan={3} className="leise">
                          Noch keine bestätigten Vergleichsprodukte.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="klein leise" style={{ margin: "12px 0 0" }}>
                Je Kategorie ab 3 Vergleichsprodukten. Sonst steht die Zahl der Produkte da.
              </p>
            </section>
            <section className="karte">
              <h2>Stärkste Preisänderungen</h2>
              <p className="klein leise" style={{ margin: "-8px 0 10px" }}>
                Letzte 3 Monate gegen die 3 Monate davor, je Markt
              </p>
              {d.aenderungen.length ? (
                <div className="tabelle-huelle">
                  <table>
                    <tbody>
                      {d.aenderungen.map((a) => (
                        <tr key={`${a.vpId}${a.kette}`}>
                          <td>
                            <Link href={`/produkt/vp/${a.vpId}`}>{a.name}</Link>
                            <div className="klein leise">
                              {a.kette}: {grundpreis(a.vorher, a.einheit)} → {grundpreis(a.jetzt, a.einheit)}
                            </div>
                          </td>
                          <td className={`zahl delta ${a.aenderung > 0 ? "hoch" : "runter"}`}>
                            {a.aenderung > 0 ? "▲" : "▼"} {prozentMitVorzeichen(a.aenderung)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="leise">Noch keine Produkte, die in beiden Zeiträumen gekauft wurden.</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Aenderung({ index }: { index: Index }) {
  const a = index.index / 100 - 1;
  return (
    <span className={`delta ${a > 0.0005 ? "hoch" : a < -0.0005 ? "runter" : ""}`} title={`${index.n} Vergleichsprodukte`}>
      {prozentMitVorzeichen(a, 1)}
    </span>
  );
}

function Kachel({ titel, index, n, mindestens }: { titel: string; index: Index | null; n: number; mindestens: number }) {
  return (
    <div className="kennzahl">
      <div className="wert">{index ? <Aenderung index={index} /> : <span className="leise">–</span>}</div>
      <div className="name">{titel}</div>
      <div className="name">{index ? `${index.n} Vergleichsprodukte` : `${n} von ${mindestens} nötigen Produkten`}</div>
    </div>
  );
}
