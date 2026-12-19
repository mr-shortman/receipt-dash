// Zeitraum der Auswertung: Monat mit Pfeilen oder Wischen, oder frei gewählt. Steht in der Adresse, damit Links und Zurück funktionieren.
import { useEffect, useRef, useState } from "react";
import { monatsgrenzen, monatVerschieben } from "../shared/geld.ts";
import { Icon, useParameter } from "./lib.tsx";

export function aktuellerMonat() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function useZeitraum() {
  const [suche, setzen] = useParameter();
  const von = suche.get("von");
  const bis = suche.get("bis");
  const frei = !!(von && bis);
  const monat = suche.get("monat") ?? aktuellerMonat();
  const grenzen = frei ? { von: von!, bis: bis! } : monatsgrenzen(monat);
  const ohne = suche.get("ohne") ?? "";
  return {
    frei,
    monat,
    ...grenzen,
    ohne,
    /** Für API-Aufrufe und Links zu den Bons */
    abfrage: new URLSearchParams({ von: grenzen.von, bis: grenzen.bis, ...(ohne ? { ohne } : {}) }).toString(),
    setzen,
  };
}

export function Zeitraumwahl({ titel }: { titel: string }) {
  const z = useZeitraum();
  const [frei, setFrei] = useState(false);
  const [von, setVon] = useState(z.von);
  const [bis, setBis] = useState(new Date(Date.parse(z.bis) - 86400000).toISOString().slice(0, 10));
  const blaettern = (d: number) => z.setzen({ monat: monatVerschieben(z.monat, d), von: null, bis: null });
  const naechsterGesperrt = !z.frei && z.monat >= aktuellerMonat();

  // Wischen nach links oder rechts wechselt den Monat
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (z.frei) return;
    const anfang = (e: TouchEvent) => {
      const t = e.touches[0]!;
      const ziel = e.target as HTMLElement;
      start.current = ziel.closest("input, select, textarea, .tabelle-huelle, .diagramm, dialog") ? null : { x: t.clientX, y: t.clientY };
    };
    const ende = (e: TouchEvent) => {
      if (!start.current) return;
      const t = e.changedTouches[0]!;
      const dx = t.clientX - start.current.x;
      const dy = t.clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) {
        if (dx < 0 && !naechsterGesperrt) blaettern(1);
        if (dx > 0) blaettern(-1);
      }
    };
    window.addEventListener("touchstart", anfang, { passive: true });
    window.addEventListener("touchend", ende, { passive: true });
    return () => {
      window.removeEventListener("touchstart", anfang);
      window.removeEventListener("touchend", ende);
    };
  });

  return (
    <div className="stapel">
      <div className="kopf" style={{ marginBottom: 0 }}>
        {z.frei ? (
          <div className="links">
            <h1>{titel}</h1>
            <button className="knopf klein" onClick={() => z.setzen({ von: null, bis: null })}>
              Zurück zum Monat
            </button>
          </div>
        ) : (
          <div className="monatswahl">
            <h1>{titel}</h1>
            <span className="pfeile">
              <button className="knopf leer" onClick={() => blaettern(-1)} aria-label="Vormonat">
                <Icon name="links" />
              </button>
              <button className="knopf leer" onClick={() => blaettern(1)} aria-label="Nächster Monat" disabled={naechsterGesperrt}>
                <Icon name="rechts" />
              </button>
            </span>
          </div>
        )}
        <button className={`knopf klein ${frei ? "primaer" : ""}`} onClick={() => setFrei(!frei)} aria-expanded={frei}>
          Zeitraum wählen
        </button>
      </div>
      {frei && (
        <form
          className="karte zeitraum-form"
          style={{ animation: "aufsteigen .3s var(--kurve)" }}
          onSubmit={(e) => {
            e.preventDefault();
            const ende = new Date(Date.parse(bis) + 86400000).toISOString().slice(0, 10);
            z.setzen({ von, bis: ende, monat: null });
            setFrei(false);
          }}
        >
          <label className="feld">
            <span>Von</span>
            <input type="date" value={von} onChange={(e) => setVon(e.target.value)} required />
          </label>
          <label className="feld">
            <span>Bis einschließlich</span>
            <input type="date" value={bis} onChange={(e) => setBis(e.target.value)} required />
          </label>
          <button className="knopf primaer" type="submit">
            Anzeigen
          </button>
          <div style={{ flexBasis: "100%" }}>
          <div className="segmente" aria-label="Schnellwahl">
            {[3, 6, 12].map((n) => (
              <button
                type="button"
                key={n}
                className="segment"
                onClick={() => {
                  const m = aktuellerMonat();
                  z.setzen({ von: `${monatVerschieben(m, -n + 1)}-01`, bis: monatsgrenzen(m).bis, monat: null });
                  setFrei(false);
                }}
              >
                letzte {n} Monate
              </button>
            ))}
          </div>
          </div>
        </form>
      )}
    </div>
  );
}

/** Marktarten ausblenden, z. B. „ohne Tankstelle“ */
export function MarktartFilter({ marktarten }: { marktarten: string[] }) {
  const z = useZeitraum();
  const aus = new Set(z.ohne.split(",").filter(Boolean));
  if (marktarten.length < 2) return null;
  return (
    <div className="chips" aria-label="Marktarten ausblenden">
      {marktarten.map((m) => (
        <button
          key={m}
          className="chip aus"
          aria-pressed={aus.has(m)}
          title={aus.has(m) ? `${m} wieder einbeziehen` : `ohne ${m}`}
          onClick={() => {
            const neu = new Set(aus);
            if (neu.has(m)) neu.delete(m);
            else neu.add(m);
            z.setzen({ ohne: [...neu].join(",") || null });
          }}
        >
          {aus.has(m) ? `ohne ${m}` : m}
        </button>
      ))}
    </div>
  );
}
