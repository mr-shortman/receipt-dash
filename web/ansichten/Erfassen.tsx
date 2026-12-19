// Bons erfassen: Kamera öffnet direkt, mehrere Bons nacheinander ohne Zurückspringen, lange Bons als mehrere Fotos.
import { useEffect, useRef, useState } from "react";
import { bildVorbereiten } from "../bild.ts";
import { api, geaendert, Icon, Link, navigieren } from "../lib.tsx";

interface Aufnahme {
  schluessel: number;
  vorschau: string;
  bonNr: number;
  fotoNr: number;
  zustand: "laedt" | "fertig" | "fehler";
  fehler?: string;
  bonId?: number;
  duplikat?: boolean;
}

type Antwort = Array<{ bonId: number; fotoId: number; duplikatVon: number | null }>;

export function Erfassen() {
  const kamera = useRef<HTMLInputElement>(null);
  const galerie = useRef<HTMLInputElement>(null);
  const modus = useRef<"neu" | "weiteres">("neu");
  const offenerBon = useRef<Promise<number | null> | null>(null);
  const [aufnahmen, setAufnahmen] = useState<Aufnahme[]>([]);
  const [bonNr, setBonNr] = useState(0);
  const [nachFoto, setNachFoto] = useState(false);
  const [einBon, setEinBon] = useState(false);
  const [ziehen, setZiehen] = useState(false);
  const zaehler = useRef(0);

  // Beim Verlassen: offenen Bon abschließen, damit er sofort gelesen wird
  useEffect(
    () => () => {
      void offenerBon.current?.then((id) => {
        if (id) void fetch(`/api/bons/${id}/abschliessen`, { method: "POST", keepalive: true });
      });
    },
    [],
  );

  function abschliessen() {
    const p = offenerBon.current;
    offenerBon.current = null;
    void p?.then((id) => {
      if (id) void api(`/bons/${id}/abschliessen`, { daten: {} }).then(geaendert);
    });
  }

  function aktualisieren(schluessel: number, werte: Partial<Aufnahme>) {
    setAufnahmen((l) => l.map((a) => (a.schluessel === schluessel ? { ...a, ...werte } : a)));
  }

  async function hochladen(dateien: File[], optionen: { offen: boolean; bonId?: Promise<number | null> | null; einBon?: boolean; nr: number }) {
    const eintraege = dateien.map((d, i) => ({
      schluessel: ++zaehler.current,
      vorschau: URL.createObjectURL(d),
      bonNr: optionen.einBon || optionen.offen ? optionen.nr : optionen.nr + i,
      fotoNr: aufnahmen.filter((a) => a.bonNr === optionen.nr).length + i + 1,
      zustand: "laedt" as const,
    }));
    setAufnahmen((l) => [...eintraege, ...l]);
    const form = new FormData();
    for (const d of dateien) form.append("datei", await bildVorbereiten(d), d.name || "foto.jpg");
    const bonId = optionen.bonId ? await optionen.bonId : null;
    if (bonId) form.append("bonId", String(bonId));
    if (optionen.offen) form.append("offen", "1");
    if (optionen.einBon) form.append("einBon", "1");
    try {
      const r = await api<Antwort>("/bons/fotos", { form });
      r.forEach((x, i) => eintraege[i] && aktualisieren(eintraege[i]!.schluessel, { zustand: "fertig", bonId: x.bonId, duplikat: x.duplikatVon != null }));
      geaendert();
      return r[0]?.bonId ?? null;
    } catch (e) {
      for (const x of eintraege) aktualisieren(x.schluessel, { zustand: "fehler", fehler: (e as Error).message });
      return null;
    }
  }

  function fotoAufgenommen(datei: File | undefined) {
    if (!datei) return;
    if (modus.current === "weiteres" && offenerBon.current) {
      const bisher = offenerBon.current;
      offenerBon.current = hochladen([datei], { offen: true, bonId: bisher, nr: bonNr }).then(async (id) => id ?? (await bisher));
    } else {
      const nr = bonNr + 1;
      setBonNr(nr);
      offenerBon.current = hochladen([datei], { offen: true, nr });
    }
    setNachFoto(true);
  }

  function kameraOeffnen(m: "neu" | "weiteres") {
    modus.current = m;
    if (kamera.current) {
      kamera.current.value = "";
      kamera.current.click();
    }
  }

  // Aus der Galerie oder hineingezogen: ein Bon je Bild, außer „alle sind ein Bon“
  function dateienGewaehlt(liste: FileList | null | undefined) {
    const dateien = [...(liste ?? [])].filter((d) => d.type.startsWith("image/") || d.type === "application/pdf" || /\.(heic|heif|pdf)$/i.test(d.name));
    if (!dateien.length) return;
    abschliessen();
    setNachFoto(false);
    const nr = bonNr + 1;
    setBonNr(nr + (einBon ? 0 : dateien.length - 1));
    void hochladen(dateien, { offen: false, einBon, nr });
  }

  const letzte = aufnahmen[0];
  const laedt = aufnahmen.some((a) => a.zustand === "laedt");

  return (
    <div className="studio">
      <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => fotoAufgenommen(e.target.files?.[0])} />
      <input
        ref={galerie}
        type="file"
        accept="image/*,.heic,.heif,application/pdf,.pdf"
        multiple
        hidden
        onChange={(e) => {
          dateienGewaehlt(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="studio-inhalt">
        {!nachFoto ? (
          <>
            <div className="studio-kopf">
              <h1>Bon fotografieren</h1>
              <p>Ein Foto je Bon. Passt ein langer Bon nicht drauf, fotografiere ihn in Stücken mit etwas Überlappung.</p>
            </div>
            <button
              className={`ablage ${ziehen ? "aktiv" : ""}`}
              onClick={() => kameraOeffnen("neu")}
              onDragOver={(e) => {
                e.preventDefault();
                setZiehen(true);
              }}
              onDragLeave={() => setZiehen(false)}
              onDrop={(e) => {
                e.preventDefault();
                setZiehen(false);
                dateienGewaehlt(e.dataTransfer.files);
              }}
            >
              <Icon name="kamera" />
              <span className="ablage-titel">{ziehen ? "Loslassen zum Hochladen" : "Foto aufnehmen"}</span>
              <span className="ablage-text">oder Bilder hierher ziehen</span>
            </button>
            <div className="studio-optionen">
              <button className="knopf klein" onClick={() => galerie.current?.click()}>
                <Icon name="galerie" /> Aus der Galerie
              </button>
              <label>
                <input type="checkbox" checked={einBon} onChange={(e) => setEinBon(e.target.checked)} /> alle gewählten Bilder sind ein Bon
              </label>
            </div>
          </>
        ) : (
          <>
            <div className="studio-kopf">
              <h1>Ist der Bon ganz drauf?</h1>
              <p>Sonst mach ein weiteres Foto vom nächsten Stück, mit etwas Überlappung. Danach geht es mit dem nächsten Bon weiter.</p>
            </div>
            {letzte && (
              <div className="gerade-da">
                <div className="bild">
                  <img src={letzte.vorschau} alt={`Bon ${letzte.bonNr}, Foto ${letzte.fotoNr}`} />
                  <span className="status">
                    {letzte.zustand === "laedt" ? (
                      <>
                        <span className="spinner" /> lädt hoch
                      </>
                    ) : letzte.zustand === "fehler" ? (
                      <span style={{ color: "var(--kritisch)" }}>Fehler</span>
                    ) : (
                      <>
                        <span className="haken">
                          <Icon name="ok" />
                        </span>
                        Bon {letzte.bonNr}
                        {letzte.fotoNr > 1 ? `, Foto ${letzte.fotoNr}` : ""}
                      </>
                    )}
                  </span>
                </div>
              </div>
            )}
          </>
        )}

        {aufnahmen.length > (nachFoto ? 1 : 0) && (
          <section className="sitzung">
            <h2>Diese Sitzung</h2>
            <div className="kacheln">
              {aufnahmen.map((a) => {
                const bild = <img src={a.vorschau} alt={`Bon ${a.bonNr}, Foto ${a.fotoNr}`} />;
                return (
                  <figure key={a.schluessel} className={`kachel ${a.zustand === "laedt" ? "laedt" : ""}`}>
                    {a.bonId ? (
                      <Link href={`/bons/${a.bonId}`} className="rahmen">
                        {bild}
                        <span className="haken">
                          <Icon name="ok" />
                        </span>
                      </Link>
                    ) : (
                      <span className="rahmen">
                        {bild}
                        {a.zustand === "laedt" && <span className="spinner" />}
                      </span>
                    )}
                    <figcaption>
                      <b>
                        Bon {a.bonNr}
                        {a.fotoNr > 1 ? `, Foto ${a.fotoNr}` : ""}
                      </b>
                      <br />
                      {a.zustand === "laedt" ? "lädt hoch …" : a.zustand === "fehler" ? <span className="fehler">{a.fehler}</span> : a.duplikat ? "schon vorhanden?" : "hochgeladen"}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <div className="studio-aktionen">
        {!nachFoto ? (
          <>
            <Link href="/bons" className="knopf leer">
              Zur Bonliste
            </Link>
            <span className="hinweis">Fotos werden verkleinert, Ort und Gerät entfernt.</span>
          </>
        ) : (
          <>
            <button
              className="knopf leer"
              onClick={() => {
                abschliessen();
                navigieren("/bons");
              }}
            >
              Fertig
            </button>
            <span className="hinweis">{laedt ? "Lädt hoch …" : ""}</span>
            <button className="knopf" onClick={() => kameraOeffnen("weiteres")}>
              <Icon name="plus" /> Weiteres Stück
            </button>
            <button
              className="knopf primaer"
              onClick={() => {
                abschliessen();
                kameraOeffnen("neu");
              }}
            >
              <Icon name="kamera" /> Nächster Bon
            </button>
          </>
        )}
      </div>
    </div>
  );
}
