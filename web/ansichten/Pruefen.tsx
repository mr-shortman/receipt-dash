// Prüfliste: zuerst, was die meisten Ausgaben betrifft. Am Handy in Sekunden je Zeile: Bonzeile, Ausschnitt, Vorschlag, „Stimmt“ oder „Ändern“.
import { useState } from "react";
import { datumDe, euro } from "../../shared/geld.ts";
import { api, geaendert, Icon, Laden, Link, useDaten } from "../lib.tsx";
import { ZuordnungsDialog, type ZuordnungsZiel } from "../zuordnung.tsx";

interface Zuordnung {
  id: number;
  kette: string;
  beispieltext: string;
  sicherheit: number | null;
  begruendung: string | null;
  artikel_id: number | null;
  artikel: string | null;
  marke: string | null;
  bio: number | null;
  packung_menge: number | null;
  packung_einheit: string | null;
  vp_id: number | null;
  vp: string | null;
  grundeinheit: string | null;
  kategorie_id: number | null;
  kategorie: string | null;
  anzahl: number;
  ausgabe: number;
  zuletzt: string | null;
  beispiel: { foto_id: number | null; y: number | null; bon_id: number; lage: number | null } | null;
}

interface Daten {
  zuordnungen: Zuordnung[];
  bons: Array<{ id: number; datum: string | null; summe: number | null; status: string; pruef_text: string | null; fehler: string | null; kette: string | null; foto_id: number | null }>;
  maerkte: Array<{ id: number; kette: string; filiale: string | null; adresse: string | null; marktart: string; name_gelesen: string | null; bons: number }>;
  hinweise: Array<{ id: number; art: string; text: string; bon_id: number | null; anderer_bon_id: number | null; kette: string | null; datum: string | null; summe: number | null; anderer_kette: string | null; anderer_datum: string | null; anderer_summe: number | null }>;
  ohneZuordnung: number;
}

const MARKTARTEN = ["Supermarkt", "Discounter", "Drogerie", "Bäcker", "Metzger", "Wochenmarkt", "Tankstelle", "Baumarkt", "Sonstiges"];

function packung(menge: number | null, einheit: string | null) {
  if (!menge || !einheit) return null;
  if (einheit === "kg") return menge < 1 ? `${Math.round(menge * 1000)} g` : `${String(menge).replace(".", ",")} kg`;
  if (einheit === "l") return menge < 1 ? `${Math.round(menge * 1000)} ml` : `${String(menge).replace(".", ",")} l`;
  return `${menge} Stück`;
}

export function Pruefen() {
  const { daten: d, fehler, laden } = useDaten<Daten>("/pruefen");
  const [ziel, setZiel] = useState<ZuordnungsZiel | null>(null);
  const [erledigt, setErledigt] = useState<Set<number>>(new Set());
  const [packungen, setPackungen] = useState<Record<number, string>>({});

  if (!d) return <Laden fehler={fehler} />;
  const offen = d.zuordnungen.filter((z) => !erledigt.has(z.id));
  const leer = !offen.length && !d.bons.length && !d.maerkte.length && !d.hinweise.length;

  async function bestaetigen(z: Zuordnung) {
    const id = z.id;
    setErledigt((s) => new Set(s).add(id));
    try {
      if (packungen[id]?.trim() && z.artikel_id) await api(`/artikel/${z.artikel_id}`, { methode: "PATCH", daten: { packung: packungen[id] } });
      await api(`/zuordnungen/${id}/bestaetigen`, { daten: {} });
      geaendert();
    } catch {
      setErledigt((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  }

  return (
    <div className="stapel">
      <div className="kopf">
        <div>
          <h1>Prüfen</h1>
          {!leer && <div className="unterzeile">Jede Bestätigung gilt dauerhaft für diese Bonzeile in diesem Markt.</div>}
        </div>
      </div>
      {leer && (
        <div className="karte leer-zustand">
          <span className="abzeichen-gross">
            <Icon name="ok" />
          </span>
          <p className="titel">Alles geprüft</p>
          {d.ohneZuordnung > 0 && <p>{d.ohneZuordnung} Zeilen warten noch auf einen Vorschlag des Modells.</p>}
        </div>
      )}

      {d.hinweise.length > 0 && (
        <section className="karte stapel">
          <h2>Hinweise</h2>
          {d.hinweise.map((h) => (
            <HinweisKarte key={h.id} h={h} fertig={() => void laden()} />
          ))}
        </section>
      )}

      {d.maerkte.length > 0 && (
        <section className="karte stapel">
          <h2>Neue Märkte</h2>
          {d.maerkte.map((m) => (
            <MarktKarte key={m.id} m={m} fertig={() => void laden()} />
          ))}
        </section>
      )}

      {d.bons.length > 0 && (
        <section className="karte liste-karte">
          <h2 style={{ margin: "12px 0 6px" }}>Bons mit Abweichung</h2>
          <ul className="bonliste">
            {d.bons.map((b) => (
              <li key={b.id}>
                <Link href={`/bons/${b.id}`}>
                  {b.foto_id ? <img src={`/api/fotos/${b.foto_id}/vorschau?breite=120`} alt="" loading="lazy" /> : <span className="platzhalter" />}
                  <span style={{ minWidth: 0 }}>
                    <span className="titel">
                      {b.kette ?? "Markt unbekannt"} · {b.datum ? datumDe(b.datum) : "ohne Datum"}
                    </span>
                    <span className="klein leise" style={{ display: "block" }}>
                      {b.status === "fehler" ? `Fehler: ${b.fehler}` : b.pruef_text}
                    </span>
                  </span>
                  <span className="betrag fett">{euro(b.summe)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {offen.length > 0 && (
        <section className="stapel">
          <div className="zeile zwischen" style={{ alignItems: "baseline" }}>
            <h2>
              Produkte zuordnen <span className="abzeichen">{offen.length}</span>
            </h2>
            <span className="klein leise">nach Ausgaben sortiert</span>
          </div>
          <div className="pruefliste">
          {offen.map((z, i) => (
            <article key={z.id} className="karte pruefkarte" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
              <div className="zeile zwischen klein leise">
                <span>
                  {z.kette} · {z.anzahl}× gekauft, {euro(z.ausgabe)}
                </span>
                {z.beispiel && <Link href={`/bons/${z.beispiel.bon_id}`}>Bon ansehen</Link>}
              </div>
              <div className="bonzeile">
                <span>{z.beispieltext}</span>
              </div>
              {z.beispiel?.foto_id != null && <Ausschnitt fotoId={z.beispiel.foto_id} lage={z.beispiel.lage} text={z.beispieltext} />}
              <div className="vorschlag">
                {z.artikel ? (
                  <>
                    <span className="fett">{z.artikel}</span>
                    <span className="leise">
                      {[z.marke, z.bio ? "Bio" : null, packung(z.packung_menge, z.packung_einheit)].filter(Boolean).map((t) => ` · ${t}`)}
                    </span>
                    <div className="klein leise">
                      {z.vp ? `Vergleich: ${z.vp} (je ${z.grundeinheit === "stk" ? "Stück" : z.grundeinheit})` : "Einzelkauf ohne Preisvergleich"} · {z.kategorie ?? "ohne Kategorie"}
                      {z.sicherheit != null ? ` · Modell ${Math.round(z.sicherheit)} % sicher` : ""}
                    </div>
                  </>
                ) : (
                  <span className="leise">Kein Vorschlag</span>
                )}
              </div>
              {z.vp && !z.packung_menge && (
                <label className="feld">
                  <span>Packungsgröße, falls bekannt (sonst kein Preisvergleich zwischen Märkten)</span>
                  <input
                    type="text"
                    inputMode="text"
                    placeholder={z.grundeinheit === "kg" ? "z. B. 400 g" : z.grundeinheit === "l" ? "z. B. 1,5 l" : "z. B. 10 St"}
                    value={packungen[z.id] ?? ""}
                    onChange={(e) => setPackungen({ ...packungen, [z.id]: e.target.value })}
                  />
                </label>
              )}
              <div className="aktionen">
                <button className="knopf primaer gross" onClick={() => void bestaetigen(z)} disabled={!z.artikel}>
                  <Icon name="ok" /> Stimmt
                </button>
                <button
                  className="knopf gross"
                  onClick={() =>
                    setZiel({
                      zuordnungId: z.id,
                      text: z.beispieltext,
                      vorschlag: { name: z.artikel, marke: z.marke, vp: z.vp, kategorieId: z.kategorie_id, packung: packung(z.packung_menge, z.packung_einheit) },
                    })
                  }
                >
                  Ändern
                </button>
              </div>
            </article>
          ))}
          </div>
        </section>
      )}
      <ZuordnungsDialog ziel={ziel} schliessen={() => setZiel(null)} fertig={() => void laden()} />
    </div>
  );
}

/**
 * Der Bon im Kasten, zur ungefähren Lage der Zeile gescrollt. Die Lage ist geschätzt: Das Modell liefert keine brauchbaren
 * Koordinaten, und eine Zeilensuche ohne OCR scheiterte an schräg fotografierten Bons. Deshalb lässt sich im Kasten scrollen.
 */
function Ausschnitt({ fotoId, lage, text }: { fotoId: number; lage: number | null; text: string }) {
  return (
    <div className="ausschnitt-huelle" tabIndex={0} aria-label="Foto des Bons, scrollbar">
      <img
        src={`/api/fotos/${fotoId}/bon`}
        alt={`Bon mit der Zeile ${text}`}
        loading="lazy"
        onLoad={(e) => {
          const img = e.currentTarget;
          const kasten = img.parentElement!;
          kasten.scrollTop = Math.max(0, (lage ?? 0.4) * img.clientHeight - kasten.clientHeight / 2);
        }}
      />
    </div>
  );
}

function MarktKarte({ m, fertig }: { m: Daten["maerkte"][number]; fertig: () => void }) {
  const [form, setForm] = useState({ kette: m.kette, filiale: m.filiale ?? "", marktart: m.marktart });
  return (
    <form
      className="formular zwei"
      onSubmit={(e) => {
        e.preventDefault();
        void api(`/maerkte/${m.id}`, { methode: "PATCH", daten: { ...form, bestaetigt: true } }).then(() => {
          geaendert();
          fertig();
        });
      }}
    >
      <p className="voll klein leise" style={{ margin: 0 }}>
        Gelesen: „{m.name_gelesen ?? m.kette}“{m.adresse ? `, ${m.adresse}` : ""} · {m.bons} {m.bons === 1 ? "Bon" : "Bons"}
      </p>
      <label className="feld">
        <span>Kette</span>
        <input type="text" value={form.kette} onChange={(e) => setForm({ ...form, kette: e.target.value })} required />
      </label>
      <label className="feld">
        <span>Marktart</span>
        <select value={form.marktart} onChange={(e) => setForm({ ...form, marktart: e.target.value })}>
          {MARKTARTEN.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <label className="feld voll">
        <span>Filiale</span>
        <input type="text" value={form.filiale} onChange={(e) => setForm({ ...form, filiale: e.target.value })} placeholder="z. B. Hanauer Str. 68, München" />
      </label>
      <div className="voll">
        <button className="knopf primaer" type="submit">
          <Icon name="ok" /> Markt bestätigen
        </button>
      </div>
    </form>
  );
}

function HinweisKarte({ h, fertig }: { h: Daten["hinweise"][number]; fertig: () => void }) {
  const tun = (aktion: string) =>
    void api(`/hinweise/${h.id}`, { daten: { aktion } }).then(() => {
      geaendert();
      fertig();
    });
  const bon = (id: number | null, kette: string | null, datum: string | null, summe: number | null) =>
    id ? (
      <Link href={`/bons/${id}`}>
        Bon {id}
        {kette ? ` · ${kette}` : ""}
        {datum ? ` · ${datumDe(datum)}` : ""}
        {summe != null ? ` · ${euro(summe)}` : ""}
      </Link>
    ) : null;
  return (
    <div className="meldung warnung">
      <Icon name="warnung" />
      <div className="wachsen stapel">
        <div>{h.text}</div>
        {h.bon_id && (
          <div className="klein">
            {bon(h.bon_id, h.kette, h.datum, h.summe)}
            {h.anderer_bon_id && <> und {bon(h.anderer_bon_id, h.anderer_kette, h.anderer_datum, h.anderer_summe)}</>}
          </div>
        )}
        <div className="zeile">
          {h.art === "verbinden" && (
            <>
              <button className="knopf klein primaer" onClick={() => tun("verbinden")}>
                Zu einem Bon verbinden
              </button>
              <button className="knopf klein" onClick={() => tun("ignorieren")}>
                Getrennt lassen
              </button>
            </>
          )}
          {(h.art === "duplikat" || h.art === "doppelt") && (
            <>
              <button className="knopf klein" onClick={() => tun("behalten")}>
                Beide behalten
              </button>
              <button className="knopf klein gefahr" onClick={() => tun("loeschen")}>
                Neueren Bon löschen
              </button>
            </>
          )}
          {h.art === "pdf" && (
            <button className="knopf klein" onClick={() => tun("ignorieren")}>
              Verstanden
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
