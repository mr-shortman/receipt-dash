// Zuordnung ändern: „gleiches Produkt wie …“ suchen oder einen neuen Artikel anlegen.
import { useEffect, useState } from "react";
import { api, Dialog, geaendert, Icon, useDaten } from "./lib.tsx";

interface Treffer {
  typ: "artikel" | "vp";
  id: number;
  name: string;
  beschreibung: string;
}

export interface ZuordnungsZiel {
  zuordnungId?: number | null;
  positionId?: number | null;
  text: string;
  vorschlag?: { name?: string | null; marke?: string | null; vp?: string | null; kategorieId?: number | null; packung?: string | null } | null;
}

export function ZuordnungsDialog(props: { ziel: ZuordnungsZiel | null; schliessen: () => void; fertig?: () => void }) {
  const ziel = props.ziel;
  const [suche, setSuche] = useState("");
  const [treffer, setTreffer] = useState<Treffer[]>([]);
  const [neu, setNeu] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", marke: "", bio: false, packung: "", vergleichsprodukt: "", grundeinheit: "stk", kategorieId: 0 });
  const kategorien = useDaten<Array<{ id: number; name: string }>>(ziel ? "/kategorien" : null);
  const vps = useDaten<Array<{ id: number; name: string; grundeinheit: string }>>(ziel ? "/vergleichsprodukte" : null);

  useEffect(() => {
    if (!ziel) return;
    const start = ziel.vorschlag?.vp ?? ziel.vorschlag?.name ?? ziel.text;
    setSuche(start);
    setNeu(false);
    setFehler(null);
    setForm({
      name: ziel.vorschlag?.name ?? ziel.text,
      marke: ziel.vorschlag?.marke ?? "",
      bio: /\bbio\b/i.test(ziel.text),
      packung: ziel.vorschlag?.packung ?? "",
      vergleichsprodukt: ziel.vorschlag?.vp ?? "",
      grundeinheit: "stk",
      kategorieId: ziel.vorschlag?.kategorieId ?? 0,
    });
  }, [ziel]);

  useEffect(() => {
    if (!ziel || suche.trim().length < 2) {
      setTreffer([]);
      return;
    }
    const t = setTimeout(() => {
      api<Treffer[]>(`/suche?q=${encodeURIComponent(suche)}`).then(setTreffer, () => setTreffer([]));
    }, 200);
    return () => clearTimeout(t);
  }, [suche, ziel]);

  useEffect(() => {
    if (!form.kategorieId && kategorien.daten?.length) setForm((f) => ({ ...f, kategorieId: kategorien.daten!.find((k) => k.name === "Sonstiges")?.id ?? kategorien.daten![0]!.id }));
  }, [kategorien.daten, form.kategorieId]);

  async function senden(daten: unknown) {
    if (!ziel) return;
    setFehler(null);
    try {
      if (ziel.zuordnungId) await api(`/zuordnungen/${ziel.zuordnungId}/aendern`, { daten });
      else if (ziel.positionId) await api(`/positionen/${ziel.positionId}/zuordnen`, { daten });
      geaendert();
      props.fertig?.();
      props.schliessen();
    } catch (e) {
      setFehler((e as Error).message);
    }
  }

  const vpGewaehlt = vps.daten?.find((v) => v.name.toLowerCase() === form.vergleichsprodukt.trim().toLowerCase());

  return (
    <Dialog offen={!!ziel} schliessen={props.schliessen} titel="Produkt zuordnen">
      {ziel && (
        <>
          <div className="pruefkarte">
            <div className="bonzeile">
              <span>{ziel.text}</span>
            </div>
          </div>
          {!neu ? (
            <>
              <label className="feld">
                <span>Gleiches Produkt wie …</span>
                <input type="search" value={suche} onChange={(e) => setSuche(e.target.value)} autoFocus placeholder="Name, Marke oder Vergleichsprodukt" />
              </label>
              <ul className="trefferliste">
                {treffer.map((t) => (
                  <li key={`${t.typ}${t.id}`}>
                    <button onClick={() => void senden(t.typ === "artikel" ? { artikelId: t.id } : { vpId: t.id, neu: { name: form.name, marke: form.marke || null, kategorieId: form.kategorieId } })}>
                      <span className="fett">{t.name}</span>
                      <span className="klein leise">
                        {t.typ === "artikel" ? "Artikel" : "Vergleichsprodukt: neuer Artikel darunter"}
                        {t.beschreibung ? ` · ${t.beschreibung}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
                {suche.trim().length >= 2 && !treffer.length && <li className="leise klein">Nichts gefunden.</li>}
              </ul>
              <button className="knopf" onClick={() => setNeu(true)}>
                <Icon name="plus" /> Neuer Artikel
              </button>
            </>
          ) : (
            <form
              className="formular zwei"
              onSubmit={(e) => {
                e.preventDefault();
                void senden({
                  neu: {
                    name: form.name,
                    marke: form.marke || null,
                    bio: form.bio,
                    packung: form.packung || null,
                    vergleichsprodukt: form.vergleichsprodukt || null,
                    grundeinheit: vpGewaehlt?.grundeinheit ?? form.grundeinheit,
                    kategorieId: form.kategorieId,
                  },
                });
              }}
            >
              <label className="feld voll">
                <span>Name</span>
                <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="feld">
                <span>Marke</span>
                <input type="text" value={form.marke} onChange={(e) => setForm({ ...form, marke: e.target.value })} placeholder="leer bei loser Ware" />
              </label>
              <label className="feld">
                <span>Packung</span>
                <input type="text" value={form.packung} onChange={(e) => setForm({ ...form, packung: e.target.value })} placeholder="z. B. 500 g, 1,5 l, 10 St" />
              </label>
              <label className="feld voll">
                <span>Vergleichsprodukt (für den Preisvergleich zwischen Märkten)</span>
                <input type="text" list="vp-liste" value={form.vergleichsprodukt} onChange={(e) => setForm({ ...form, vergleichsprodukt: e.target.value })} placeholder="z. B. H-Milch 1,5 %; leer bei Einzelkauf" />
                <datalist id="vp-liste">
                  {vps.daten?.map((v) => <option key={v.id} value={v.name} />)}
                </datalist>
              </label>
              {!vpGewaehlt && form.vergleichsprodukt.trim() && (
                <label className="feld">
                  <span>Preis je</span>
                  <select value={form.grundeinheit} onChange={(e) => setForm({ ...form, grundeinheit: e.target.value })}>
                    <option value="kg">Kilogramm</option>
                    <option value="l">Liter</option>
                    <option value="stk">Stück</option>
                  </select>
                </label>
              )}
              <label className="feld">
                <span>Kategorie</span>
                <select value={form.kategorieId} onChange={(e) => setForm({ ...form, kategorieId: Number(e.target.value) })}>
                  {kategorien.daten?.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="zeile voll">
                <input type="checkbox" checked={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.checked })} /> Bio
              </label>
              <div className="zeile voll">
                <button type="submit" className="knopf primaer">
                  Speichern
                </button>
                <button type="button" className="knopf" onClick={() => setNeu(false)}>
                  Zurück zur Suche
                </button>
              </div>
            </form>
          )}
          {fehler && <div className="meldung kritisch">{fehler}</div>}
        </>
      )}
    </Dialog>
  );
}
