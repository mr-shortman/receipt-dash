// Bondetail: Foto und erkannte Zeilen nebeneinander, Zeilen direkt korrigierbar, Fotos verbinden und trennen.
import { useEffect, useRef, useState } from "react";
import { datumDe, euro } from "../../shared/geld.ts";
import { bildVorbereiten } from "../bild.ts";
import { api, Dialog, geaendert, Icon, Laden, Link, navigieren, StatusAbzeichen, useDaten } from "../lib.tsx";
import { ZuordnungsDialog, type ZuordnungsZiel } from "../zuordnung.tsx";

interface Position {
  id: number;
  reihenfolge: number;
  rohtext: string;
  text: string;
  zusatz: string | null;
  preis: number;
  kennzeichen: string | null;
  kennzeichen_gedruckt: number;
  satz: number | null;
  art: string;
  menge: number | null;
  einheit: string | null;
  einzelpreis: number | null;
  bezug_id: number | null;
  zuordnung_id: number | null;
  bestaetigt: number | null;
  ohne_pruefung: number | null;
  sicherheit: number | null;
  artikel_id: number | null;
  artikel: string | null;
  marke: string | null;
  vp_id: number | null;
  vp: string | null;
  kategorie: string | null;
  rabatt: number;
  y: number | null;
  foto_id: number | null;
}

interface Pruefung {
  ok: boolean;
  summe: { positionen: number; bon: number | null; differenz: number | null; ok: boolean };
  steuer: Array<{ kennzeichen: string; satz: number | null; positionen: number; brutto: number | null; differenz: number | null; ok: boolean }>;
  hinweise: string[];
  text: string | null;
  posten: { gelesen: number | null; gezaehlt: number; ok: boolean | null };
}

interface BonDaten {
  id: number;
  datum: string | null;
  uhrzeit: string | null;
  summe: number | null;
  zahlart: string | null;
  status: string;
  fortschritt: string | null;
  pruefung: Pruefung | null;
  abweichung_ok: number;
  quelle: string;
  manuell: number;
  versuch: number | null;
  modell: string | null;
  dauer_ms: number | null;
  fehler: string | null;
  markt_id: number | null;
  kette: string | null;
  filiale: string | null;
  marktart: string | null;
  markt_bestaetigt: number | null;
  name_gelesen: string | null;
  fotos: Array<{ id: number; reihenfolge: number; dateiname: string | null; roh: unknown }>;
  positionen: Position[];
  steuer: Array<{ kennzeichen: string; satz: number; netto: number; steuer: number; brutto: number; gelesen: number }>;
  hinweise: Array<{ id: number; art: string; text: string; bon_id: number; anderer_bon_id: number | null }>;
}

const ARTEN: Record<string, string> = { artikel: "Artikel", rabatt: "Rabatt", pfand: "Pfand", pfandrueckgabe: "Pfandrückgabe", bonrabatt: "Bon-Rabatt" };

export function Bondetail({ id }: { id: number }) {
  const { daten: b, fehler, laden } = useDaten<BonDaten>(`/bons/${id}`, { intervall: 4000 });
  const [bearbeiten, setBearbeiten] = useState<number | "neu" | null>(null);
  const [ziel, setZiel] = useState<ZuordnungsZiel | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [erfolg, setErfolg] = useState<string | null>(null);
  const [verbinden, setVerbinden] = useState(false);
  const fotoInput = useRef<HTMLInputElement>(null);

  if (!b) return <Laden fehler={fehler} />;
  const liest = ["aufnahme", "warteschlange", "wird_gelesen"].includes(b.status);

  async function aktion(f: () => Promise<unknown>) {
    setMeldung(null);
    try {
      await f();
      geaendert();
      void laden();
    } catch (e) {
      setMeldung((e as Error).message);
    }
  }

  async function fotoHinzufuegen(dateien: FileList | null) {
    if (!dateien?.length) return;
    await aktion(async () => {
      for (const d of dateien) {
        const form = new FormData();
        form.append("datei", await bildVorbereiten(d), d.name);
        form.append("bonId", String(id));
        await api("/bons/fotos", { form });
      }
    });
  }

  return (
    <div className="stapel">
      <div className="kopf">
        <div className="links">
          <button className="knopf rund" onClick={() => history.back()} aria-label="Zurück">
            <Icon name="zurueck" />
          </button>
          <div style={{ minWidth: 0 }}>
            <h1>{b.kette ?? "Bon"}</h1>
            <div className="unterzeile">
              {b.datum ? `${datumDe(b.datum)}${b.uhrzeit ? `, ${b.uhrzeit} Uhr` : ""}` : "Datum unbekannt"} · Bon {b.id}
            </div>
          </div>
        </div>
        <div className="zeile" style={{ gap: 12 }}>
          <StatusAbzeichen status={b.status} abweichungOk={!!b.abweichung_ok} />
          <span className="betrag-gross">{euro(b.summe)}</span>
        </div>
      </div>

      {meldung && <div className="meldung kritisch">{meldung}</div>}
      {erfolg && <div className="meldung gut">{erfolg}</div>}
      {b.hinweise.map((h) => (
        <Hinweis key={h.id} h={h} bonId={b.id} fertig={() => void laden()} />
      ))}
      {liest && (
        <div className="meldung">
          <span className="spinner" style={{ marginTop: 2 }} />
          <div>
            {b.status === "aufnahme" ? "Wartet auf weitere Fotos." : b.status === "warteschlange" ? "In der Warteschlange." : "Wird gelesen."} {b.fortschritt}
            {b.status === "aufnahme" && (
              <div style={{ marginTop: 6 }}>
                <button className="knopf klein" onClick={() => void aktion(() => api(`/bons/${id}/abschliessen`, { daten: {} }))}>
                  Fertig, jetzt lesen
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {b.status === "fehler" && <div className="meldung kritisch">Fehler beim Lesen: {b.fehler}</div>}

      <div className="bon-detail">
        <section className="fotos stapel" aria-label="Fotos">
          {b.fotos.map((f) => (
            <div key={f.id}>
              <a className="foto" href={`/api/fotos/${f.id}`} target="_blank" rel="noreferrer" title="Originalfoto öffnen">
                <img src={`/api/fotos/${f.id}/vorschau?breite=800`} alt={`Foto ${f.reihenfolge + 1} des Bons`} />
              </a>
              <div className="zeile zwischen foto-unterschrift">
                <span>
                  Foto {f.reihenfolge + 1}
                  {f.dateiname ? ` · ${f.dateiname}` : ""}
                </span>
                {b.fotos.length > 1 && (
                  <button
                    className="knopf klein leer"
                    onClick={() =>
                      void aktion(async () => {
                        const r = await api<{ bonId: number }>(`/fotos/${f.id}/trennen`, { daten: {} });
                        setMeldung(null);
                        navigieren(`/bons/${r.bonId}`);
                      })
                    }
                  >
                    Als eigenen Bon abtrennen
                  </button>
                )}
              </div>
            </div>
          ))}
          <div className="zeile" style={{ marginTop: 14 }}>
            <button className="knopf klein" onClick={() => fotoInput.current?.click()}>
              <Icon name="plus" /> Foto hinzufügen
            </button>
            <button className="knopf klein" onClick={() => setVerbinden(true)}>
              Mit anderem Bon verbinden
            </button>
            <input ref={fotoInput} type="file" accept="image/*" multiple hidden onChange={(e) => void fotoHinzufuegen(e.target.files)} />
          </div>
        </section>

        <div className="stapel">
          {b.pruefung && !liest && <Pruefergebnis b={b} aktion={aktion} />}
          <Kopfdaten b={b} aktion={aktion} />

          <section className="karte">
            <div className="karte-kopf">
              <h2>Zeilen</h2>
              <span className="klein leise">Antippen zum Korrigieren</span>
            </div>
            <ul className="positionen">
              {b.positionen.map((p) => (
                <li key={p.id} className={p.bezug_id ? "nebenzeile" : undefined}>
                  {bearbeiten === p.id ? (
                    <PositionForm p={p} bonId={b.id} fertig={() => setBearbeiten(null)} aktion={aktion} />
                  ) : (
                    <div className="pos" onClick={() => setBearbeiten(p.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setBearbeiten(p.id)}>
                      <span>
                        {p.text}
                        {p.zusatz && <span className="klein leise"> · {p.zusatz}</span>}
                      </span>
                      <span className="preis">
                        {euro(p.preis)} <span className="leise klein">{p.kennzeichen ?? "–"}</span>
                      </span>
                      <span className="produkt">
                        {p.art !== "artikel" ? (
                          <span className="abzeichen">{ARTEN[p.art] ?? p.art}</span>
                        ) : (
                          <ProduktZeile p={p} oeffnen={() => setZiel({ zuordnungId: p.zuordnung_id, positionId: p.id, text: p.text, vorschlag: { name: p.artikel, marke: p.marke, vp: p.vp } })} aktion={aktion} />
                        )}
                        {p.rabatt < 0 && <span className="klein">Rabatt {euro(p.rabatt)}, Ausgabe {euro(p.preis + p.rabatt)}</span>}
                        {!p.kennzeichen_gedruckt && p.kennzeichen && <span className="klein" title="Kennzeichen nicht gedruckt, aus der MwSt-Tabelle abgeleitet">Kennzeichen abgeleitet</span>}
                      </span>
                    </div>
                  )}
                </li>
              ))}
              {bearbeiten === "neu" && (
                <li>
                  <PositionForm p={null} bonId={b.id} fertig={() => setBearbeiten(null)} aktion={aktion} />
                </li>
              )}
            </ul>
            {bearbeiten !== "neu" && !liest && (
              <button className="knopf klein" style={{ marginTop: 12 }} onClick={() => setBearbeiten("neu")}>
                <Icon name="plus" /> Zeile hinzufügen
              </button>
            )}
          </section>

          {b.steuer.length > 0 && (
            <section className="karte">
              <h2>MwSt-Tabelle</h2>
              <div className="tabelle-huelle">
                <table>
                  <thead>
                    <tr>
                      <th>Kz.</th>
                      <th className="zahl">Satz</th>
                      <th className="zahl">Netto</th>
                      <th className="zahl">Steuer</th>
                      <th className="zahl">Brutto</th>
                      <th>Positionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.steuer.map((s) => {
                      const p = b.pruefung?.steuer.find((x) => x.kennzeichen === s.kennzeichen);
                      return (
                        <tr key={s.kennzeichen}>
                          <td>{s.kennzeichen}</td>
                          <td className="zahl">{String(s.satz).replace(".", ",")} %</td>
                          <td className="zahl">{euro(s.netto)}</td>
                          <td className="zahl">{euro(s.steuer)}</td>
                          <td className="zahl">{euro(s.brutto)}</td>
                          <td>
                            {p?.ok ? (
                              <span className="abzeichen gut">
                                <Icon name="ok" className="klein" /> stimmt
                              </span>
                            ) : p ? (
                              <span className="abzeichen warnung">{euro(p.positionen)}</span>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {b.steuer.some((s) => !s.gelesen) && <p className="klein leise">Netto und Steuer teils aus Brutto und Satz berechnet.</p>}
            </section>
          )}

          <section className="karte">
            <h2>Erkennung</h2>
            <p className="klein leise" style={{ margin: "0 0 14px" }}>
              {b.modell ? `${b.modell.split("/").pop()}, ` : ""}
              {b.versuch ? `${b.versuch === 1 ? "erste Lesung" : `Lesung ${b.versuch} von 4`}, ` : ""}
              {b.dauer_ms ? `${(b.dauer_ms / 1000).toFixed(1)} s` : ""}
              {b.name_gelesen ? ` · Markt gelesen als „${b.name_gelesen}“` : ""}
              {b.manuell ? " · von Hand geändert" : ""}
            </p>
            <div className="zeile">
              <button
                className="knopf klein"
                disabled={liest}
                onClick={() => {
                  if (b.manuell && !window.confirm("Änderungen von Hand gehen dabei verloren. Neu auswerten?")) return;
                  void aktion(() => api(`/bons/${id}/neu-lesen`, { daten: { modell: false } }));
                }}
                title="Gespeicherte Antwort des Modells mit dem aktuellen Code neu auswerten"
              >
                <Icon name="neu" /> Neu auswerten
              </button>
              <button
                className="knopf klein"
                disabled={liest}
                onClick={() => {
                  if (b.manuell && !window.confirm("Änderungen von Hand gehen dabei verloren. Neu lesen?")) return;
                  void aktion(() => api(`/bons/${id}/neu-lesen`, { daten: { modell: true } }));
                }}
                title="Das Modell liest die Fotos noch einmal"
              >
                Vom Modell neu lesen
              </button>
              {b.status === "fertig" && (
                <button
                  className="knopf klein"
                  onClick={() => {
                    setErfolg(null);
                    void aktion(async () => {
                      const r = await api<{ name: string }>(`/bons/${id}/goldset`, { daten: {} });
                      setErfolg(`Im Goldset: ${r.name}`);
                    });
                  }}
                  title="Soll-Datei und Fotos des geprüften Bons in den Goldset-Ordner schreiben, messbar mit pnpm eval --ordner"
                >
                  <Icon name="ok" /> Ins Goldset
                </button>
              )}
              <LoeschenKnopf bonId={b.id} />
            </div>
            <details style={{ marginTop: 14 }}>
              <summary>Rohantwort des Modells</summary>
              <pre className="roh">{JSON.stringify(b.fotos.map((f) => f.roh), null, 1)}</pre>
            </details>
          </section>
        </div>
      </div>

      <ZuordnungsDialog ziel={ziel} schliessen={() => setZiel(null)} fertig={() => void laden()} />
      <VerbindenDialog offen={verbinden} schliessen={() => setVerbinden(false)} bon={b} />
    </div>
  );
}

function Pruefergebnis({ b, aktion }: { b: BonDaten; aktion: (f: () => Promise<unknown>) => Promise<void> }) {
  const p = b.pruefung!;
  if (p.ok)
    return (
      <div className="meldung gut">
        <Icon name="ok" />
        <div>
          Summe stimmt{b.steuer.length ? ", MwSt-Gruppen stimmen" : ""}.{p.hinweise.length ? <span className="klein leise"> {p.hinweise.join(". ")}.</span> : null}
        </div>
      </div>
    );
  return (
    <div className={`meldung ${b.abweichung_ok ? "" : "warnung"}`}>
      <Icon name="warnung" />
      <div className="wachsen">
        <div>{p.text ?? "Bitte prüfen"}</div>
        {p.hinweise.length > 0 && <div className="klein leise">{p.hinweise.join(". ")}.</div>}
        <div className="zeile" style={{ marginTop: 10 }}>
          {b.abweichung_ok ? (
            <button className="knopf klein" onClick={() => void aktion(() => api(`/bons/${b.id}`, { methode: "PATCH", daten: { abweichung_ok: false } }))}>
              Wieder als „bitte prüfen“ markieren
            </button>
          ) : (
            <button className="knopf klein" onClick={() => void aktion(() => api(`/bons/${b.id}`, { methode: "PATCH", daten: { abweichung_ok: true } }))}>
              Abweichung ist in Ordnung
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Kopfdaten({ b, aktion }: { b: BonDaten; aktion: (f: () => Promise<unknown>) => Promise<void> }) {
  const [offen, setOffen] = useState(false);
  const maerkte = useDaten<{ maerkte: Array<{ id: number; kette: string; filiale: string | null }> }>(offen ? "/maerkte" : null);
  const [form, setForm] = useState({ markt_id: b.markt_id ?? 0, datum: b.datum ?? "", uhrzeit: b.uhrzeit ?? "", summe: b.summe != null ? (b.summe / 100).toFixed(2).replace(".", ",") : "" });
  useEffect(() => {
    if (!offen) setForm({ markt_id: b.markt_id ?? 0, datum: b.datum ?? "", uhrzeit: b.uhrzeit ?? "", summe: b.summe != null ? (b.summe / 100).toFixed(2).replace(".", ",") : "" });
  }, [b, offen]);
  return (
    <section className="karte">
      <div className="karte-kopf">
        <h2>Bon</h2>
        {!offen && (
          <button className="knopf klein" onClick={() => setOffen(true)}>
            Ändern
          </button>
        )}
      </div>
      {!offen ? (
        <div className="formular zwei klein">
          <div className="angabe">
            <div className="name">Markt</div>
            <div className="wert">
              {b.kette ?? "–"} {b.filiale && <span className="leise">· {b.filiale}</span>} {b.markt_bestaetigt === 0 && <span className="abzeichen warnung">neu</span>}
            </div>
          </div>
          <div className="angabe">
            <div className="name">Datum</div>
            <div className="wert">{b.datum ? `${datumDe(b.datum)} ${b.uhrzeit ?? ""}` : "–"}</div>
          </div>
          <div className="angabe">
            <div className="name">Summe</div>
            <div className="wert zahlen">{euro(b.summe)}</div>
          </div>
          <div className="angabe">
            <div className="name">Zahlart · Quelle</div>
            <div className="wert">
              {b.zahlart ?? "–"} · {b.quelle === "ordner" ? "Ordner" : "Upload"}
            </div>
          </div>
        </div>
      ) : (
        <form
          className="formular zwei"
          onSubmit={(e) => {
            e.preventDefault();
            void aktion(() => api(`/bons/${b.id}`, { methode: "PATCH", daten: { ...form, markt_id: form.markt_id || undefined } })).then(() => setOffen(false));
          }}
        >
          <label className="feld voll">
            <span>Markt</span>
            <select value={form.markt_id} onChange={(e) => setForm({ ...form, markt_id: Number(e.target.value) })}>
              <option value={0}>–</option>
              {maerkte.daten?.maerkte.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.kette}
                  {m.filiale ? ` · ${m.filiale}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="feld">
            <span>Datum</span>
            <input type="date" value={form.datum} onChange={(e) => setForm({ ...form, datum: e.target.value })} />
          </label>
          <label className="feld">
            <span>Uhrzeit</span>
            <input type="time" value={form.uhrzeit} onChange={(e) => setForm({ ...form, uhrzeit: e.target.value })} />
          </label>
          <label className="feld">
            <span>Summe</span>
            <input type="text" inputMode="decimal" value={form.summe} onChange={(e) => setForm({ ...form, summe: e.target.value })} pattern="-?\d{1,5}[,.]\d{2}" />
          </label>
          <div className="zeile voll">
            <button className="knopf primaer" type="submit">
              Speichern
            </button>
            <button className="knopf" type="button" onClick={() => setOffen(false)}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function ProduktZeile({ p, oeffnen, aktion }: { p: Position; oeffnen: () => void; aktion: (f: () => Promise<unknown>) => Promise<void> }) {
  const stopp = (e: React.MouseEvent) => e.stopPropagation();
  if (!p.zuordnung_id || !p.artikel_id)
    return (
      <>
        <span className="abzeichen">noch nicht zugeordnet</span>
        <button
          className="knopf klein"
          onClick={(e) => {
            stopp(e);
            oeffnen();
          }}
        >
          Zuordnen
        </button>
      </>
    );
  // Der Artikelname ist oft die Bonzeile selbst; dann reicht das Vergleichsprodukt
  const artikelAnders = p.artikel && p.artikel.toLowerCase() !== p.text.toLowerCase() && p.artikel !== p.vp;
  return (
    <>
      <Link href={p.vp_id ? `/produkt/vp/${p.vp_id}` : `/produkt/artikel/${p.artikel_id}`}>{p.vp ?? p.artikel}</Link>
      {artikelAnders && (
        <Link href={`/produkt/artikel/${p.artikel_id}`} className="leise">
          {p.artikel}
        </Link>
      )}
      {p.kategorie && <span>· {p.kategorie}</span>}
      {p.bestaetigt ? (
        <span className="abzeichen gut">bestätigt</span>
      ) : p.ohne_pruefung ? (
        <span className="abzeichen">Einzelkauf</span>
      ) : (
        <>
          <span className="abzeichen warnung">vorgeschlagen</span>
          <button
            className="knopf klein"
            onClick={(e) => {
              stopp(e);
              void aktion(() => api(`/zuordnungen/${p.zuordnung_id}/bestaetigen`, { daten: {} }));
            }}
          >
            Stimmt
          </button>
        </>
      )}
      <button
        className="knopf klein leer"
        onClick={(e) => {
          stopp(e);
          oeffnen();
        }}
      >
        Ändern
      </button>
    </>
  );
}

function PositionForm({ p, bonId, fertig, aktion }: { p: Position | null; bonId: number; fertig: () => void; aktion: (f: () => Promise<unknown>) => Promise<void> }) {
  const [form, setForm] = useState({
    text: p?.text ?? "",
    preis: p ? (p.preis / 100).toFixed(2).replace(".", ",") : "",
    kennzeichen: p?.kennzeichen ?? "",
    art: p?.art ?? "artikel",
    menge: p?.menge != null ? String(p.menge).replace(".", ",") : "",
    einheit: p?.einheit ?? "",
  });
  const speichern = () => {
    const daten = {
      text: form.text,
      preis: form.preis,
      kennzeichen: form.kennzeichen || null,
      art: form.art,
      menge: form.menge ? Number(form.menge.replace(",", ".")) : null,
      einheit: form.menge ? form.einheit || "stk" : null,
    };
    void aktion(() => (p ? api(`/positionen/${p.id}`, { methode: "PATCH", daten }) : api(`/bons/${bonId}/positionen`, { daten }))).then(fertig);
  };
  return (
    <form
      className="formular zwei bearbeiten"
      onSubmit={(e) => {
        e.preventDefault();
        speichern();
      }}
    >
      <label className="feld voll">
        <span>Text</span>
        <input type="text" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} required autoFocus />
      </label>
      <label className="feld">
        <span>Betrag</span>
        <input type="text" inputMode="decimal" value={form.preis} onChange={(e) => setForm({ ...form, preis: e.target.value })} required pattern="-?\d{1,5}[,.]\d{2}" placeholder="1,39" />
      </label>
      <label className="feld">
        <span>Kennzeichen</span>
        <input type="text" value={form.kennzeichen} maxLength={1} onChange={(e) => setForm({ ...form, kennzeichen: e.target.value.toUpperCase() })} placeholder="A" />
      </label>
      <label className="feld">
        <span>Art</span>
        <select value={form.art} onChange={(e) => setForm({ ...form, art: e.target.value })}>
          {Object.entries(ARTEN).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <div className="zeile" style={{ alignItems: "end" }}>
        <label className="feld wachsen">
          <span>Menge</span>
          <input type="text" inputMode="decimal" value={form.menge} onChange={(e) => setForm({ ...form, menge: e.target.value })} placeholder="1" />
        </label>
        <label className="feld" style={{ width: 90 }}>
          <span>Einheit</span>
          <select value={form.einheit} onChange={(e) => setForm({ ...form, einheit: e.target.value })}>
            <option value="stk">Stück</option>
            <option value="kg">kg</option>
            <option value="l">l</option>
          </select>
        </label>
      </div>
      {p && p.rohtext !== p.text && <p className="klein leise voll">Gelesen: {p.rohtext}</p>}
      <div className="zeile voll">
        <button className="knopf primaer" type="submit">
          Speichern
        </button>
        <button className="knopf" type="button" onClick={fertig}>
          Abbrechen
        </button>
        {p && (
          <button className="knopf gefahr leer" type="button" onClick={() => void aktion(() => api(`/positionen/${p.id}`, { methode: "DELETE" })).then(fertig)}>
            <Icon name="loeschen" /> Zeile löschen
          </button>
        )}
      </div>
    </form>
  );
}

function LoeschenKnopf({ bonId }: { bonId: number }) {
  const [sicher, setSicher] = useState(false);
  if (!sicher)
    return (
      <button className="knopf klein gefahr leer" onClick={() => setSicher(true)}>
        <Icon name="loeschen" /> Bon löschen
      </button>
    );
  return (
    <span className="zeile">
      <span className="klein">Bon samt Fotos löschen?</span>
      <button
        className="knopf klein gefahr"
        onClick={() =>
          void api(`/bons/${bonId}`, { methode: "DELETE" }).then(() => {
            geaendert();
            navigieren("/bons", true);
          })
        }
      >
        Ja, löschen
      </button>
      <button className="knopf klein" onClick={() => setSicher(false)}>
        Nein
      </button>
    </span>
  );
}

function Hinweis({ h, bonId, fertig }: { h: { id: number; art: string; text: string; bon_id: number; anderer_bon_id: number | null }; bonId: number; fertig: () => void }) {
  const andererBon = h.bon_id === bonId ? h.anderer_bon_id : h.bon_id;
  const tun = (aktion: string) =>
    void api(`/hinweise/${h.id}`, { daten: { aktion } }).then(() => {
      geaendert();
      if (aktion === "loeschen" && h.bon_id === bonId) navigieren("/bons", true);
      else fertig();
    });
  return (
    <div className="meldung warnung">
      <Icon name="warnung" />
      <div className="wachsen">
        <div>
          {h.text}
          {andererBon && (
            <>
              {" "}
              (<Link href={`/bons/${andererBon}`}>Bon {andererBon}</Link>)
            </>
          )}
        </div>
        <div className="zeile" style={{ marginTop: 10 }}>
          {h.art === "verbinden" ? (
            <>
              <button className="knopf klein primaer" onClick={() => tun("verbinden")}>
                Zu einem Bon verbinden
              </button>
              <button className="knopf klein" onClick={() => tun("ignorieren")}>
                Getrennt lassen
              </button>
            </>
          ) : (
            <>
              <button className="knopf klein" onClick={() => tun("behalten")}>
                Beide behalten
              </button>
              {h.bon_id === bonId && (
                <button className="knopf klein gefahr" onClick={() => tun("loeschen")}>
                  Diesen Bon löschen
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function VerbindenDialog({ offen, schliessen, bon }: { offen: boolean; schliessen: () => void; bon: BonDaten }) {
  const tag = bon.datum ?? new Date().toISOString().slice(0, 10);
  const von = new Date(Date.parse(tag) - 3 * 86400000).toISOString().slice(0, 10);
  const bis = new Date(Date.parse(tag) + 4 * 86400000).toISOString().slice(0, 10);
  const liste = useDaten<{ bons: Array<{ id: number; datum: string | null; uhrzeit: string | null; kette: string | null; summe: number | null; foto_id: number | null; angelegt: string }> }>(
    offen ? `/bons?von=${von}&bis=${bis}` : null,
  );
  return (
    <Dialog offen={offen} schliessen={schliessen} titel="Mit anderem Bon verbinden">
      <p className="klein leise" style={{ margin: 0 }}>
        Die Fotos des gewählten Bons kommen zu diesem dazu, in der Reihenfolge der Aufnahme. Danach wird der Bon neu gelesen.
      </p>
      <ul className="trefferliste">
        {liste.daten?.bons
          .filter((x) => x.id !== bon.id)
          .map((x) => (
            <li key={x.id}>
              <button
                onClick={() =>
                  void api(`/bons/${bon.id}/verbinden`, { daten: { mit: x.id } }).then(() => {
                    geaendert();
                    schliessen();
                  })
                }
              >
                <span className="fett">
                  {x.kette ?? "Markt unbekannt"} · {euro(x.summe)}
                </span>
                <span className="klein leise">
                  Bon {x.id} · {x.datum ? datumDe(x.datum) : `hochgeladen ${datumDe(x.angelegt)}`} {x.uhrzeit ?? ""}
                </span>
              </button>
            </li>
          ))}
        {liste.daten && liste.daten.bons.length <= 1 && <li className="leise klein">Keine Bons aus den Tagen um {datumDe(tag)}.</li>}
      </ul>
    </Dialog>
  );
}
