// Startansicht: Ausgaben des Monats gesamt, nach Kategorie, Markt und Steuersatz, Einkäufe, durchschnittlicher Bon, Pfand offen.
import { euro, prozent, prozentMitVorzeichen } from "../../shared/geld.ts";
import { Icon, Laden, Link, UnsicherHinweis, useDaten, Zahl } from "../lib.tsx";
import { MarktartFilter, useZeitraum, Zeitraumwahl } from "../zeitraum.tsx";

interface MonatDaten {
  zeitraum: { von: string; bis: string; text: string };
  vergleich: { von: string; bis: string; text: string };
  gesamt: number;
  unbestaetigt: number;
  vorher: number;
  einkaeufe: number;
  einkaeufeVorher: number;
  durchschnitt: number;
  kategorien: Array<{ id: number; name: string; cent: number; unbestaetigt: number; vorher: number }>;
  maerkte: Array<{ kette: string; marktart: string; cent: number; bons: number; neu: boolean }>;
  marktarten: Array<{ marktart: string; cent: number }>;
  steuer: Array<{ satz: number | null; cent: number; steuer: number }>;
  pfand: { gezahlt: number; zurueck: number; offen: number };
  alleMarktarten: string[];
}

export function Monat() {
  const z = useZeitraum();
  const { daten: d, fehler } = useDaten<MonatDaten>(`/auswertung/monat?${z.abfrage}`);
  const basis = { von: z.von, bis: z.bis, ohne: z.ohne || undefined };

  return (
    <div className="stapel">
      <Zeitraumwahl titel={d?.zeitraum.text ?? "…"} />
      <Link href="/erfassen" className="knopf primaer gross breit nur-handy">
        <Icon name="kamera" /> Bon fotografieren
      </Link>
      {d && <MarktartFilter marktarten={d.alleMarktarten} />}
      {!d ? (
        <Laden fehler={fehler} />
      ) : d.einkaeufe === 0 && d.gesamt === 0 ? (
        <div className="karte leer-zustand">
          <span className="abzeichen-gross leise">
            <Icon name="bons" />
          </span>
          <p className="titel">Noch keine Bons</p>
          <p>Für {d.zeitraum.text} sind noch keine Bons erfasst.</p>
          <Link href="/erfassen" className="knopf primaer">
            <Icon name="kamera" /> Ersten Bon fotografieren
          </Link>
        </div>
      ) : (
        <>
          <section className="karte" aria-label="Ausgaben gesamt">
            <div className="held-titel">Ausgaben {d.zeitraum.text}</div>
            <div className="held">
              <Zahl cent={d.gesamt} bons={basis} />
            </div>
            <Vergleich jetzt={d.gesamt} vorher={d.vorher} text={d.vergleich.text} />
          </section>

          <div className="kennzahlen">
            <div className="kennzahl">
              <div className="wert">
                <Zahl cent={null} bons={basis}>
                  {d.einkaeufe}
                </Zahl>
              </div>
              <div className="name">Einkäufe</div>
            </div>
            <div className="kennzahl">
              <div className="wert">{euro(d.durchschnitt)}</div>
              <div className="name">je Einkauf</div>
            </div>
            <div className="kennzahl" title={`gezahlt ${euro(d.pfand.gezahlt)}, zurück ${euro(d.pfand.zurueck)} in ${d.zeitraum.text}`}>
              <div className="wert">
                <Zahl cent={d.pfand.offen} bons={{ pfand: 1, von: z.von, bis: z.bis }} />
              </div>
              <div className="name">Pfand offen</div>
            </div>
          </div>

          <div className="raster zwei">
            <section className="karte">
              <h2>Nach Kategorie</h2>
              <Balkenliste
                eintraege={d.kategorien.map((k) => ({
                  schluessel: String(k.id),
                  name: k.name,
                  cent: k.cent,
                  unsicher: k.unbestaetigt,
                  unterzeile: k.vorher ? `${d.vergleich.text}: ${euro(k.vorher)}` : undefined,
                  bons: k.id === -1 ? { ...basis, bonrabatt: 1 } : k.id === 0 ? { ...basis, offen: 1 } : { ...basis, kategorie: k.id },
                }))}
              />
              {d.unbestaetigt > 0 && <UnsicherHinweis />}
            </section>

            <section className="karte">
              <h2>Nach Markt</h2>
              <Balkenliste
                eintraege={d.maerkte.map((m) => ({
                  schluessel: m.kette,
                  name: m.kette,
                  cent: m.cent,
                  unterzeile: `${m.marktart} · ${m.bons} ${m.bons === 1 ? "Einkauf" : "Einkäufe"}${m.neu ? " · neuer Markt, noch nicht bestätigt" : ""}`,
                  bons: { ...basis, kette: m.kette },
                }))}
              />
              {d.marktarten.length > 1 && (
                <>
                  <hr className="trenner" />
                  <h3 style={{ marginBottom: 6 }}>Nach Marktart</h3>
                  <Balkenliste eintraege={d.marktarten.map((m) => ({ schluessel: m.marktart, name: m.marktart, cent: m.cent, bons: { ...basis, marktart: m.marktart } }))} />
                </>
              )}
            </section>
          </div>

          <section className="karte">
            <h2>Nach Steuersatz</h2>
            <div className="tabelle-huelle">
              <table>
                <thead>
                  <tr>
                    <th>Steuersatz</th>
                    <th className="zahl">Ausgaben</th>
                    <th className="zahl">darin Steuer</th>
                    <th className="zahl">Anteil</th>
                  </tr>
                </thead>
                <tbody>
                  {d.steuer.map((s) => (
                    <tr key={String(s.satz)}>
                      <td>{s.satz == null ? "ohne Satz" : `${String(s.satz).replace(".", ",")} %`}</td>
                      <td className="zahl">
                        <Zahl cent={s.cent} bons={s.satz == null ? null : { ...basis, satz: s.satz }} />
                      </td>
                      <td className="zahl">{euro(s.steuer)}</td>
                      <td className="zahl">{d.gesamt ? prozent(s.cent / d.gesamt) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="klein leise" style={{ margin: "12px 0 0" }}>
              Ohne Pfand. Rabatte mindern die Steuergruppe ihres Artikels. Die Steuer kommt aus der MwSt-Tabelle jedes Bons.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Vergleich({ jetzt, vorher, text }: { jetzt: number; vorher: number; text: string }) {
  if (!vorher) return <div className="leise klein">Keine Ausgaben im Zeitraum davor ({text})</div>;
  const anteil = (jetzt - vorher) / vorher;
  const richtung = anteil > 0.005 ? "hoch" : anteil < -0.005 ? "runter" : "";
  return (
    <div className="zeile klein">
      <span className={`delta delta-pille ${richtung}`}>
        {anteil > 0.005 ? "▲" : anteil < -0.005 ? "▼" : "="} {prozentMitVorzeichen(anteil)}
      </span>
      <span className="leise">
        gegenüber {text} ({euro(vorher)})
      </span>
    </div>
  );
}

export function Balkenliste(props: {
  eintraege: Array<{ schluessel: string; name: string; cent: number; unsicher?: number; unterzeile?: string; bons?: Record<string, string | number | undefined> }>;
}) {
  const max = Math.max(1, ...props.eintraege.map((e) => Math.abs(e.cent)));
  if (!props.eintraege.length) return <p className="leise">Keine Daten.</p>;
  return (
    <ul className="balkenliste">
      {props.eintraege.map((e) => {
        const breite = Math.max(0, (e.cent / max) * 100);
        const unsicher = e.unsicher ? Math.min(breite, (e.unsicher / max) * 100) : 0;
        const inhalt = (
          <>
            <span className="name">{e.name}</span>
            <span className="wert">
              <Zahl cent={e.cent} unsicher={e.unsicher} />
            </span>
            <span className="balken" aria-hidden="true">
              <i style={{ width: `${breite - unsicher}%`, borderRadius: unsicher ? 0 : undefined }} />
              {unsicher > 0 && <i className="unsicher" style={{ width: `${unsicher}%` }} />}
            </span>
            {e.unterzeile && <span className="unterzeile">{e.unterzeile}</span>}
          </>
        );
        return <li key={e.schluessel}>{e.bons ? <Link href={bonsHref(e.bons)}>{inhalt}</Link> : <div>{inhalt}</div>}</li>;
      })}
    </ul>
  );
}

function bonsHref(f: Record<string, string | number | undefined>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v != null && v !== "") q.set(k, String(v));
  return `/bons?${q}`;
}
