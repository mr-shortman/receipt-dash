// Produkt: Preisverlauf je Markt als Linien, alle Käufe, Grundpreis, zugeordnete Bonzeilen. Für Vergleichsprodukte und Artikel.
import { useState } from "react";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { datumDe, euro, grundpreis } from "../../shared/geld.ts";
import { api, farbenFuer, geaendert, Icon, Laden, Link, useDaten } from "../lib.tsx";
import { ZuordnungsDialog, type ZuordnungsZiel } from "../zuordnung.tsx";

interface Daten {
  typ: "vp" | "artikel";
  info: Record<string, unknown> & { id: number; name: string; kategorie: string | null };
  artikel: Array<{ id: number; name: string; marke: string | null; bio: number; packung_menge: number | null; packung_einheit: string | null }>;
  zuordnungen: Array<{ id: number; kette: string; beispieltext: string; bestaetigt: number; ohne_pruefung: number; artikel: string; artikel_id: number; anzahl: number }>;
  einheit: string | null;
  mitGrundpreis: boolean;
  verlauf: Array<{ kette: string; punkte: Array<{ datum: string; preis: number; bestaetigt: boolean; bonId: number }>; median: number | null }>;
  kaeufe: Array<{ positionId: number; bonId: number; datum: string; kette: string; text: string; ausgabe: number; rabatt: number; menge: number | null; einheit: string | null; anzahl: number; grundpreis: number | null; bestaetigt: boolean; artikel: string | null }>;
  ausgabe: number;
}

export function Produkt({ typ, id }: { typ: "vp" | "artikel"; id: number }) {
  const { daten: d, fehler, laden } = useDaten<Daten>(`/produkte/${typ}/${id}`);
  const [bearbeiten, setBearbeiten] = useState(false);
  const [ziel, setZiel] = useState<ZuordnungsZiel | null>(null);
  if (!d) return <Laden fehler={fehler} />;
  const info = d.info;
  const farben = farbenFuer(d.verlauf.map((v) => v.kette));
  const einheitText = d.einheit === "stk" ? "Stück" : d.einheit;
  const zeiten = d.verlauf.flatMap((v) => v.punkte.map((p) => Date.parse(p.datum)));
  // Kurzer Zeitraum: Tage an der Achse, sonst Monate
  const kurz = zeiten.length ? Math.max(...zeiten) - Math.min(...zeiten) < 62 * 86400000 : true;
  const unbestaetigt = d.verlauf.some((v) => v.punkte.some((p) => !p.bestaetigt));

  return (
    <div className="stapel">
      <div className="kopf">
        <div className="links">
          <button className="knopf rund" onClick={() => history.back()} aria-label="Zurück">
            <Icon name="zurueck" />
          </button>
          <div style={{ minWidth: 0 }}>
            <h1>{info.name}</h1>
            <div className="unterzeile">
              {typ === "vp" ? "Vergleichsprodukt" : "Artikel"}
              {info.marke ? ` · ${String(info.marke)}` : ""}
              {info.bio ? " · Bio" : ""}
              {typ === "artikel" && info.vp ? (
                <>
                  {" · Vergleich: "}
                  <Link href={`/produkt/vp/${String(info.vergleichsprodukt_id)}`}>{String(info.vp)}</Link>
                </>
              ) : null}
              {info.kategorie ? ` · ${info.kategorie}` : ""}
            </div>
          </div>
        </div>
        <button className={`knopf klein ${bearbeiten ? "primaer" : ""}`} onClick={() => setBearbeiten(!bearbeiten)}>
          {bearbeiten ? "Schließen" : "Bearbeiten"}
        </button>
      </div>

      {bearbeiten && <Bearbeiten d={d} fertig={() => (setBearbeiten(false), void laden())} />}

      <section className="karte">
        <div className="karte-kopf">
          <h2>Preisverlauf {d.mitGrundpreis ? `je ${einheitText}` : "je Stück"}</h2>
          <span className="klein leise">
            {d.kaeufe.length} Käufe, zusammen {euro(d.ausgabe)}
          </span>
        </div>
        {!d.mitGrundpreis && typ === "vp" && <p className="klein leise">Ohne Packungsgröße wird nur innerhalb desselben Artikels verglichen.</p>}
        {d.verlauf.length > 1 && (
          <div className="legende" style={{ marginBottom: 12 }}>
            {d.verlauf.map((v) => (
              <span key={v.kette}>
                <i style={{ background: farben.get(v.kette) }} /> {v.kette}
                {v.median != null && <span className="zahlen"> · Median {grundpreis(v.median, d.mitGrundpreis ? d.einheit : "stk")}</span>}
              </span>
            ))}
          </div>
        )}
        {d.verlauf.some((v) => v.punkte.length) ? (
          <div className="diagramm">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
                <CartesianGrid stroke="var(--linie)" vertical={false} />
                <XAxis
                  dataKey="t"
                  type="number"
                  domain={["dataMin", "dataMax"]}
                  scale="time"
                  tickFormatter={(t: number) => new Date(t).toLocaleDateString("de-DE", kurz ? { day: "numeric", month: "numeric" } : { month: "short", year: "2-digit" })}
                  padding={{ left: 12, right: 12 }}
                  stroke="var(--achse)"
                  tick={{ fill: "var(--text-2)", fontSize: 12 }}
                  tickLine={false}
                />
                <YAxis
                  dataKey="preis"
                  type="number"
                  domain={["auto", "auto"]}
                  tickFormatter={(c: number) => (c / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  stroke="var(--achse)"
                  tick={{ fill: "var(--text-2)", fontSize: 12 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                />
                <Tooltip
                  cursor={false}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as { datum: string; preis: number; kette: string; bestaetigt: boolean } | undefined;
                    if (!active || !p) return null;
                    return (
                      <div className="diagramm-tooltip">
                        <div className="fett">{grundpreis(p.preis, d.mitGrundpreis ? d.einheit : "stk")}</div>
                        <div className="reihe">
                          <i style={{ background: farben.get(p.kette) }} /> {p.kette}, {datumDe(p.datum)}
                        </div>
                        {!p.bestaetigt && <div className="klein leise">Zuordnung noch nicht bestätigt</div>}
                      </div>
                    );
                  }}
                />
                {d.verlauf.map((v) => (
                  <Scatter
                    key={v.kette}
                    name={v.kette}
                    data={v.punkte.map((p) => ({ ...p, kette: v.kette, t: Date.parse(p.datum) }))}
                    fill={farben.get(v.kette)}
                    line={{ stroke: farben.get(v.kette), strokeWidth: 2 }}
                    lineJointType="linear"
                    shape={(props: { cx?: number; cy?: number; payload?: { bestaetigt: boolean } }) => (
                      <circle cx={props.cx} cy={props.cy} r={4.5} fill={props.payload?.bestaetigt ? farben.get(v.kette) : "var(--flaeche)"} stroke={props.payload?.bestaetigt ? "var(--flaeche)" : farben.get(v.kette)} strokeWidth={2} />
                    )}
                    isAnimationActive={false}
                  />
                ))}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="leise">Noch keine Käufe mit Preis.</p>
        )}
        {unbestaetigt && (
          <p className="klein leise" style={{ margin: "6px 0 0" }}>
            Hohle Punkte: Zuordnung noch nicht bestätigt, zählt nicht im Preisvergleich.
          </p>
        )}
      </section>

      <section className="karte">
        <h2>Alle Käufe</h2>
        <div className="tabelle-huelle">
          <table>
            <thead>
              <tr>
                <th>Datum</th>
                <th>Markt</th>
                <th>Bonzeile</th>
                <th className="zahl">Menge</th>
                <th className="zahl">Ausgabe</th>
                <th className="zahl">Grundpreis</th>
              </tr>
            </thead>
            <tbody>
              {d.kaeufe.map((k) => (
                <tr key={k.positionId}>
                  <td>
                    <Link href={`/bons/${k.bonId}`}>{datumDe(k.datum)}</Link>
                  </td>
                  <td>{k.kette}</td>
                  <td>
                    {k.text}
                    {typ === "vp" && k.artikel && <div className="klein leise">{k.artikel}</div>}
                    {!k.bestaetigt && <span className="vorgeschlagen-mark" title="Zuordnung noch nicht bestätigt">?</span>}
                  </td>
                  <td className="zahl">{k.einheit === "kg" || k.einheit === "l" ? `${String(k.menge).replace(".", ",")} ${k.einheit}` : `${k.anzahl}×`}</td>
                  <td className="zahl">
                    {euro(k.ausgabe)}
                    {k.rabatt < 0 && <div className="klein leise">Rabatt {euro(k.rabatt)}</div>}
                  </td>
                  <td className="zahl">{k.grundpreis != null ? grundpreis(k.grundpreis, d.einheit) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="raster zwei">
        {typ === "vp" && (
          <section className="karte">
            <h2>Artikel</h2>
            <ul className="einfach">
              {d.artikel.map((a) => (
                <li key={a.id}>
                  <Link href={`/produkt/artikel/${a.id}`}>{a.name}</Link>
                  <span className="leise">
                    {a.marke ? ` · ${a.marke}` : ""}
                    {a.packung_menge ? ` · ${grundpreisText(a.packung_menge, a.packung_einheit)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="karte">
          <h2>Zugeordnete Bonzeilen</h2>
          <ul className="positionen">
            {d.zuordnungen.map((z) => (
              <li key={z.id}>
                <div className="pos still">
                  <span>
                    <code>{z.beispieltext}</code>
                  </span>
                  <span className="preis leise klein">{z.anzahl}×</span>
                  <span className="produkt">
                    {z.kette}
                    {typ === "vp" && ` · ${z.artikel}`}
                    {z.bestaetigt ? <span className="abzeichen gut">bestätigt</span> : z.ohne_pruefung ? <span className="abzeichen">Einzelkauf</span> : <span className="abzeichen warnung">vorgeschlagen</span>}
                    {!z.bestaetigt && (
                      <button className="knopf klein" onClick={() => void api(`/zuordnungen/${z.id}/bestaetigen`, { daten: {} }).then(() => (geaendert(), void laden()))}>
                        Stimmt
                      </button>
                    )}
                    <button className="knopf klein leer" onClick={() => setZiel({ zuordnungId: z.id, text: z.beispieltext, vorschlag: { name: z.artikel } })}>
                      Ändern
                    </button>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <ZuordnungsDialog ziel={ziel} schliessen={() => setZiel(null)} fertig={() => void laden()} />
    </div>
  );
}

function grundpreisText(menge: number, einheit: string | null) {
  if (einheit === "kg") return menge < 1 ? `${Math.round(menge * 1000)} g` : `${String(menge).replace(".", ",")} kg`;
  if (einheit === "l") return menge < 1 ? `${Math.round(menge * 1000)} ml` : `${String(menge).replace(".", ",")} l`;
  return `${menge} Stück`;
}

function Bearbeiten({ d, fertig }: { d: Daten; fertig: () => void }) {
  const info = d.info;
  const kategorien = useDaten<Array<{ id: number; name: string }>>("/kategorien");
  const vps = useDaten<Array<{ id: number; name: string }>>(d.typ === "artikel" ? "/vergleichsprodukte" : null);
  const [form, setForm] = useState({
    name: String(info.name ?? ""),
    marke: String(info.marke ?? ""),
    bio: !!info.bio,
    packung: info.packung_menge ? grundpreisText(Number(info.packung_menge), info.packung_einheit as string) : "",
    vergleichsprodukt_id: (info.vergleichsprodukt_id as number | null) ?? 0,
    kategorie_id: Number(info.kategorie_id ?? info.kat_id ?? 0),
    grundeinheit: String(info.grundeinheit ?? "stk"),
  });
  const [fehler, setFehler] = useState<string | null>(null);
  return (
    <form
      className="karte formular zwei"
      style={{ animation: "aufsteigen .3s var(--kurve)" }}
      onSubmit={(e) => {
        e.preventDefault();
        const anfrage =
          d.typ === "vp"
            ? api(`/vergleichsprodukte/${info.id}`, { methode: "PATCH", daten: { name: form.name, grundeinheit: form.grundeinheit, kategorie_id: form.kategorie_id } })
            : api(`/artikel/${info.id}`, {
                methode: "PATCH",
                daten: {
                  name: form.name,
                  marke: form.marke || null,
                  bio: form.bio,
                  packung: form.packung || null,
                  vergleichsprodukt_id: form.vergleichsprodukt_id || null,
                  kategorie_id: form.vergleichsprodukt_id ? null : form.kategorie_id,
                },
              });
        anfrage.then(() => (geaendert(), fertig()), (e: Error) => setFehler(e.message));
      }}
    >
      <label className="feld voll">
        <span>Name</span>
        <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
      </label>
      {d.typ === "artikel" ? (
        <>
          <label className="feld">
            <span>Marke</span>
            <input type="text" value={form.marke} onChange={(e) => setForm({ ...form, marke: e.target.value })} />
          </label>
          <label className="feld">
            <span>Packung</span>
            <input type="text" value={form.packung} onChange={(e) => setForm({ ...form, packung: e.target.value })} placeholder="500 g" />
          </label>
          <label className="feld">
            <span>Vergleichsprodukt</span>
            <select value={form.vergleichsprodukt_id} onChange={(e) => setForm({ ...form, vergleichsprodukt_id: Number(e.target.value) })}>
              <option value={0}>keins (Einzelkauf)</option>
              {vps.daten?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          {!form.vergleichsprodukt_id && (
            <label className="feld">
              <span>Kategorie</span>
              <select value={form.kategorie_id} onChange={(e) => setForm({ ...form, kategorie_id: Number(e.target.value) })}>
                {kategorien.daten?.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="zeile voll">
            <input type="checkbox" checked={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.checked })} /> Bio
          </label>
        </>
      ) : (
        <>
          <label className="feld">
            <span>Preis je</span>
            <select value={form.grundeinheit} onChange={(e) => setForm({ ...form, grundeinheit: e.target.value })}>
              <option value="kg">Kilogramm</option>
              <option value="l">Liter</option>
              <option value="stk">Stück</option>
            </select>
          </label>
          <label className="feld">
            <span>Kategorie</span>
            <select value={form.kategorie_id} onChange={(e) => setForm({ ...form, kategorie_id: Number(e.target.value) })}>
              {kategorien.daten?.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <div className="zeile voll">
        <button className="knopf primaer" type="submit">
          Speichern
        </button>
      </div>
      {fehler && <div className="meldung kritisch voll">{fehler}</div>}
    </form>
  );
}
