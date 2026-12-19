// Einstellungen: Kategorien, Märkte, Steuerkennzeichen je Kette, Schwellwert, Modell, Neuauswertung und CSV-Export.
import { useState } from "react";
import { datumDe } from "../../shared/geld.ts";
import type { Status } from "../App.tsx";
import { api, geaendert, Icon, Laden, useDaten } from "../lib.tsx";

interface Daten {
  einstellungen: Record<string, string>;
  kategorien: Array<{ id: number; name: string; reihenfolge: number; benutzt: number }>;
  steuerkennzeichen: Array<{ kette: string; buchstabe: string; satz: number; bestaetigt_am: string }>;
}
interface Maerkte {
  maerkte: Array<{ id: number; kette: string; filiale: string | null; adresse: string | null; marktart: string; bestaetigt: number; bons: number; zuletzt: string | null }>;
  marktarten: string[];
}

/** Heute als JJJJ-MM-TT, nach lokaler Zeit. */
function heuteIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function Einstellungen({ status }: { status: Status | null }) {
  const { daten: d, fehler, laden } = useDaten<Daten>("/einstellungen");
  const m = useDaten<Maerkte>("/maerkte");
  const [meldung, setMeldung] = useState<string | null>(null);
  const [neueKategorie, setNeueKategorie] = useState("");
  const [exportVon, setExportVon] = useState(`${new Date().getFullYear()}-01-01`);
  const [exportBis, setExportBis] = useState(heuteIso);

  async function tun(f: () => Promise<unknown>, erfolg?: string) {
    setMeldung(null);
    try {
      await f();
      geaendert();
      void laden();
      void m.laden();
      if (erfolg) setMeldung(erfolg);
    } catch (e) {
      setMeldung((e as Error).message);
    }
  }

  if (!d) return <Laden fehler={fehler} />;
  const w = status?.warteschlange;
  const bisParameter = exportBis ? `&bis=${new Date(Date.parse(exportBis) + 86400000).toISOString().slice(0, 10)}` : "";

  return (
    <div className="stapel">
      <h1>Einstellungen</h1>
      {meldung && <div className="meldung">{meldung}</div>}

      <section className="karte stapel">
        <h2>Modell und Erkennung</h2>
        <div className="modellstatus">
          <span className={`punkt ${w?.modellErreichbar ? "an" : w?.modellErreichbar === false ? "aus" : ""}`} />
          {w?.modellErreichbar ? `Bereit: ${w.modell?.split("/").pop()}` : "Modell nicht erreichbar. Auf dem Server vlm/start-vlm.sh starten (oder den systemd-Dienst)."}
        </div>
        {status?.ordner && (
          <div className="klein leise">
            Eingangsordner: <code>{status.ordner.pfad}</code>
            {status.ordner.letzterLauf ? `, zuletzt angesehen ${new Date(status.ordner.letzterLauf).toLocaleTimeString("de-DE")}` : ""}
            {status.ordner.fehler ? ` · Fehler: ${status.ordner.fehler}` : ""}
          </div>
        )}
        <label className="feld" style={{ maxWidth: 420 }}>
          <span>Einzelkäufe ohne Prüfung ab einer Sicherheit des Modells von (0 bis 100)</span>
          <input
            type="number"
            min={0}
            max={101}
            defaultValue={d.einstellungen.schwelle_ohne_pruefung}
            onBlur={(e) => void tun(() => api("/einstellungen", { methode: "PUT", daten: { schwelle_ohne_pruefung: e.target.value } }), "Gespeichert.")}
          />
        </label>
        <p className="klein leise" style={{ margin: 0 }}>
          Gilt nur für Zeilen, die allein die Kategorie betreffen (z. B. ein Einzelkauf im Baumarkt). 101 heißt: alles prüfen.
        </p>
        <label className="feld" style={{ maxWidth: 420 }}>
          <span>Preisindex erst ab so vielen Vergleichsprodukten</span>
          <input
            type="number"
            min={1}
            max={200}
            defaultValue={d.einstellungen.index_mindestens}
            onBlur={(e) => void tun(() => api("/einstellungen", { methode: "PUT", daten: { index_mindestens: e.target.value } }), "Gespeichert.")}
          />
        </label>
        <div className="zeile">
          <button
            className="knopf"
            onClick={() => void tun(async () => setMeldung(`${(await api<{ bons: number }>("/neu-auswerten", { daten: { modell: false } })).bons} Bons werden neu ausgewertet.`))}
            title="Rohantworten des Modells mit dem aktuellen Code neu auswerten. Bestätigte Zuordnungen bleiben."
          >
            <Icon name="neu" /> Alle Bons neu auswerten
          </button>
          <button
            className="knopf"
            onClick={() => {
              if (!window.confirm("Alle Bons vom Modell neu lesen lassen? Das dauert je Bon einige Sekunden. Bestätigte Zuordnungen bleiben, Änderungen von Hand an Zeilen nicht.")) return;
              void tun(async () => setMeldung(`${(await api<{ bons: number }>("/neu-auswerten", { daten: { modell: true } })).bons} Bons kommen in die Warteschlange.`));
            }}
          >
            Alle Bons vom Modell neu lesen
          </button>
        </div>
      </section>

      <section className="karte">
        <h2>Märkte</h2>
        {!m.daten ? (
          <Laden fehler={m.fehler} />
        ) : (
          <div className="tabelle-huelle">
            <table>
              <thead>
                <tr>
                  <th>Kette</th>
                  <th>Filiale</th>
                  <th>Marktart</th>
                  <th className="zahl">Bons</th>
                  <th>zuletzt</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {m.daten.maerkte.map((x) => (
                  <MarktZeile key={x.id} m={x} marktarten={m.daten!.marktarten} alle={m.daten!.maerkte} tun={tun} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="karte stapel">
        <h2>Kategorien</h2>
        <ul className="positionen">
          {d.kategorien.map((k, i) => (
            <li key={k.id}>
              <div className="pos still" style={{ alignItems: "center" }}>
                <input
                  type="text"
                  defaultValue={k.name}
                  aria-label="Name der Kategorie"
                  onBlur={(e) => e.target.value.trim() && e.target.value !== k.name && void tun(() => api(`/kategorien/${k.id}`, { methode: "PATCH", daten: { name: e.target.value } }))}
                />
                <span className="zeile">
                  <button
                    className="knopf klein leer rund"
                    disabled={i === 0}
                    aria-label="nach oben"
                    onClick={() =>
                      void tun(async () => {
                        const vorher = d.kategorien[i - 1]!;
                        await api(`/kategorien/${k.id}`, { methode: "PATCH", daten: { reihenfolge: vorher.reihenfolge } });
                        await api(`/kategorien/${vorher.id}`, { methode: "PATCH", daten: { reihenfolge: k.reihenfolge === vorher.reihenfolge ? k.reihenfolge + 1 : k.reihenfolge } });
                      })
                    }
                  >
                    <Icon name="hoch" />
                  </button>
                  <button
                    className="knopf klein leer gefahr rund"
                    aria-label={`${k.name} löschen`}
                    onClick={() => {
                      const ersatz = k.benutzt ? d.kategorien.find((x) => x.name === "Sonstiges" && x.id !== k.id)?.id : undefined;
                      if (k.benutzt && !window.confirm(`${k.name} wird von ${k.benutzt} Produkten benutzt. Diese kommen nach „Sonstiges“. Löschen?`)) return;
                      void tun(() => api(`/kategorien/${k.id}`, { methode: "DELETE", daten: { ersatz } }));
                    }}
                  >
                    <Icon name="loeschen" />
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="zeile"
          onSubmit={(e) => {
            e.preventDefault();
            void tun(() => api("/kategorien", { daten: { name: neueKategorie } })).then(() => setNeueKategorie(""));
          }}
        >
          <input type="text" className="wachsen" style={{ width: "auto" }} value={neueKategorie} onChange={(e) => setNeueKategorie(e.target.value)} placeholder="Neue Kategorie" />
          <button className="knopf" type="submit" disabled={!neueKategorie.trim()}>
            <Icon name="plus" /> Hinzufügen
          </button>
        </form>
      </section>

      <section className="karte">
        <h2>Steuerkennzeichen je Kette</h2>
        <p className="klein leise" style={{ margin: "-8px 0 12px" }}>
          Gilt, wenn auf einem Bon die MwSt-Tabelle fehlt. Wird aus jedem stimmigen Bon übernommen.
        </p>
        {d.steuerkennzeichen.length ? (
          <div className="tabelle-huelle">
            <table>
              <thead>
                <tr>
                  <th>Kette</th>
                  <th>Kennzeichen</th>
                  <th className="zahl">Satz</th>
                  <th>bestätigt</th>
                </tr>
              </thead>
              <tbody>
                {d.steuerkennzeichen.map((s) => (
                  <tr key={`${s.kette}${s.buchstabe}`}>
                    <td>{s.kette}</td>
                    <td>{s.buchstabe}</td>
                    <td className="zahl">{String(s.satz).replace(".", ",")} %</td>
                    <td className="leise">{datumDe(s.bestaetigt_am)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="leise">Noch keine.</p>
        )}
      </section>

      <section className="karte stapel">
        <h2>Export</h2>
        <p className="klein leise" style={{ margin: 0 }}>
          Positionen und Bons eines Zeitraums als CSV für Excel und LibreOffice. Enthalten sind nur fertige oder prüfungsreife Bons mit Datum.
        </p>
        <div className="zeile">
          <label className="feld">
            <span>Von</span>
            <input type="date" value={exportVon} onChange={(e) => setExportVon(e.target.value)} />
          </label>
          <label className="feld">
            <span>Bis einschließlich</span>
            <input type="date" value={exportBis} onChange={(e) => setExportBis(e.target.value)} />
          </label>
          <a className="knopf" href={`/api/export/positionen.csv?von=${exportVon}${bisParameter}`} download>
            Positionen als CSV
          </a>
          <a className="knopf" href={`/api/export/bons.csv?von=${exportVon}${bisParameter}`} download>
            Bons als CSV
          </a>
        </div>
      </section>
    </div>
  );
}

function MarktZeile({
  m,
  marktarten,
  alle,
  tun,
}: {
  m: Maerkte["maerkte"][number];
  marktarten: string[];
  alle: Maerkte["maerkte"];
  tun: (f: () => Promise<unknown>, erfolg?: string) => Promise<void>;
}) {
  const andere = alle.filter((x) => x.id !== m.id && x.kette === m.kette);
  return (
    <tr>
      <td>
        <input type="text" defaultValue={m.kette} aria-label="Kette" onBlur={(e) => e.target.value.trim() && e.target.value !== m.kette && void tun(() => api(`/maerkte/${m.id}`, { methode: "PATCH", daten: { kette: e.target.value } }))} />
      </td>
      <td>
        <input type="text" defaultValue={m.filiale ?? ""} aria-label="Filiale" onBlur={(e) => e.target.value !== (m.filiale ?? "") && void tun(() => api(`/maerkte/${m.id}`, { methode: "PATCH", daten: { filiale: e.target.value || null } }))} />
      </td>
      <td>
        <select value={m.marktart} aria-label="Marktart" onChange={(e) => void tun(() => api(`/maerkte/${m.id}`, { methode: "PATCH", daten: { marktart: e.target.value, bestaetigt: true } }))}>
          {marktarten.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </td>
      <td className="zahl">{m.bons}</td>
      <td className="leise">{m.zuletzt ? datumDe(m.zuletzt) : "–"}</td>
      <td>
        {!m.bestaetigt && (
          <button className="knopf klein" onClick={() => void tun(() => api(`/maerkte/${m.id}`, { methode: "PATCH", daten: { bestaetigt: true } }))}>
            Bestätigen
          </button>
        )}
        {andere.length > 0 && (
          <select
            aria-label="Mit anderer Filiale zusammenlegen"
            value=""
            onChange={(e) => e.target.value && void tun(() => api(`/maerkte/${e.target.value}/zusammenlegen`, { daten: { mit: m.id } }))}
            style={{ width: "auto", marginTop: 4 }}
          >
            <option value="">zusammenlegen mit …</option>
            {andere.map((a) => (
              <option key={a.id} value={a.id}>
                {a.filiale ?? a.kette} ({a.bons})
              </option>
            ))}
          </select>
        )}
      </td>
    </tr>
  );
}
