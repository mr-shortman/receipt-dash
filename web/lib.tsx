// Kleine Helfer für die Oberfläche: Router, Datenabruf, Zahlen mit Link zu ihren Bons, Symbole.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { euro } from "../shared/geld.ts";

// ---------- Router ----------
const ortHoerer = new Set<() => void>();
window.addEventListener("popstate", () => ortHoerer.forEach((h) => h()));

export function navigieren(url: string, ersetzen = false) {
  if (url === location.pathname + location.search) return;
  if (ersetzen) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  ortHoerer.forEach((h) => h());
  if (!ersetzen) window.scrollTo(0, 0);
}

export function useOrt(): { pfad: string; suche: URLSearchParams; href: string } {
  const href = useSyncExternalStore(
    (h) => {
      ortHoerer.add(h);
      return () => ortHoerer.delete(h);
    },
    () => location.pathname + location.search,
  );
  const url = new URL(href, location.origin);
  return { pfad: url.pathname, suche: url.searchParams, href };
}

/** Suchparameter setzen und die Adresse ersetzen (Filter, Monat) */
export function useParameter() {
  const { pfad, suche } = useOrt();
  const setzen = useCallback(
    (werte: Record<string, string | null | undefined>, ersetzen = true) => {
      const neu = new URLSearchParams(location.search);
      for (const [k, v] of Object.entries(werte)) {
        if (v == null || v === "") neu.delete(k);
        else neu.set(k, v);
      }
      const q = neu.toString();
      navigieren(location.pathname + (q ? `?${q}` : ""), ersetzen);
    },
    [pfad],
  );
  return [suche, setzen] as const;
}

export function Link(props: { href: string; className?: string; children: ReactNode; title?: string; "aria-current"?: "page" | undefined }) {
  return (
    <a
      href={props.href}
      className={props.className}
      title={props.title}
      aria-current={props["aria-current"]}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigieren(props.href);
      }}
    >
      {props.children}
    </a>
  );
}

// ---------- Daten ----------
export class ApiFehler extends Error {}

export async function api<T = unknown>(pfad: string, optionen: { methode?: string; daten?: unknown; form?: FormData } = {}): Promise<T> {
  const r = await fetch(`/api${pfad}`, {
    method: optionen.methode ?? (optionen.daten !== undefined || optionen.form ? "POST" : "GET"),
    headers: optionen.daten !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: optionen.form ?? (optionen.daten !== undefined ? JSON.stringify(optionen.daten) : undefined),
  });
  const json = (await r.json().catch(() => ({}))) as T & { fehler?: string };
  if (!r.ok) throw new ApiFehler(json.fehler ?? `Fehler ${r.status}`);
  return json;
}

const aenderungsHoerer = new Set<() => void>();
/** Nach einer Änderung: alle Ansichten laden neu */
export function geaendert() {
  aenderungsHoerer.forEach((h) => h());
}

export function useDaten<T>(pfad: string | null, optionen: { intervall?: number } = {}) {
  const [daten, setDaten] = useState<T | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(true);
  const aktuell = useRef(pfad);
  aktuell.current = pfad;
  const laden = useCallback(async () => {
    if (!pfad) return;
    setLaedt(true);
    try {
      const d = await api<T>(pfad);
      if (aktuell.current === pfad) {
        setDaten(d);
        setFehler(null);
      }
    } catch (e) {
      if (aktuell.current === pfad) setFehler((e as Error).message);
    } finally {
      if (aktuell.current === pfad) setLaedt(false);
    }
  }, [pfad]);
  useEffect(() => {
    void laden();
    aenderungsHoerer.add(laden);
    const fokus = () => document.visibilityState === "visible" && void laden();
    document.addEventListener("visibilitychange", fokus);
    const t = optionen.intervall ? setInterval(() => document.visibilityState === "visible" && void laden(), optionen.intervall) : null;
    return () => {
      aenderungsHoerer.delete(laden);
      document.removeEventListener("visibilitychange", fokus);
      if (t) clearInterval(t);
    };
  }, [laden, optionen.intervall]);
  return { daten, fehler, laedt, laden };
}

// ---------- Zahlen ----------
/** Ein Betrag, der zu den Bons führt, aus denen er stammt. unsicher: enthält unbestätigte Zuordnungen. */
export function Zahl(props: { cent: number | null | undefined; bons?: Record<string, string | number | undefined | null> | null; unsicher?: number; className?: string; children?: ReactNode }) {
  const inhalt = props.children ?? euro(props.cent);
  const markiert = props.unsicher ? (
    <span className="vorgeschlagen" title={`enthält ${euro(props.unsicher)} aus Zuordnungen, die noch nicht bestätigt sind`}>
      {inhalt}
      <span className="vorgeschlagen-mark" aria-label="enthält unbestätigte Zuordnungen">
        ?
      </span>
    </span>
  ) : (
    inhalt
  );
  if (!props.bons) return <span className={props.className}>{markiert}</span>;
  return (
    <Link href={bonsLink(props.bons)} className={`zahl ${props.className ?? ""}`} title="Bons dazu anzeigen">
      {markiert}
    </Link>
  );
}

export function bonsLink(filter: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v != null && v !== "") q.set(k, String(v));
  return `/bons?${q}`;
}

export function UnsicherHinweis() {
  return (
    <p className="klein leise" style={{ margin: "8px 0 0" }}>
      <span className="vorgeschlagen-mark" style={{ verticalAlign: "baseline", marginLeft: 0 }}>
        ?
      </span>{" "}
      enthält Zuordnungen, die noch nicht bestätigt sind. <Link href="/pruefen">Prüfen</Link>
    </p>
  );
}

// ---------- Symbole (eigene, damit nichts von außen geladen wird) ----------
const PFADE: Record<string, string> = {
  kamera: "M4 8h3l2-3h6l2 3h3v11H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  monat: "M4 20V10 M10 20V4 M16 20v-7 M22 20H2",
  bons: "M6 2h12v20l-3-2-3 2-3-2-3 2z M9 7h6 M9 11h6 M9 15h4",
  pruefen: "M9 12l2 2 4-4 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  mehr: "M4 6h16 M4 12h16 M4 18h16",
  zusammenfassung: "M4 4h16v16H4z M8 9h8 M8 13h8 M8 17h5",
  maerkte: "M3 9l2-5h14l2 5 M3 9v11h18V9 M3 9h18 M9 20v-6h6v6",
  preise: "M3 17l6-6 4 4 8-8 M15 7h6v6",
  einstellungen: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  links: "M15 18l-6-6 6-6",
  rechts: "M9 18l6-6-6-6",
  galerie: "M3 5h18v14H3z M3 15l5-5 5 5 3-3 5 5 M15 9h.01",
  warnung: "M12 3l10 18H2z M12 10v5 M12 18h.01",
  ok: "M5 12l5 5 9-10",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 11v6 M12 7h.01",
  zurueck: "M19 12H5 M11 18l-6-6 6-6",
  plus: "M12 5v14 M5 12h14",
  loeschen: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  neu: "M4 4v6h6 M20 20v-6h-6 M5 15a8 8 0 0 0 14 2 M19 9A8 8 0 0 0 5 7",
  suche: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M21 21l-5-5",
  bild: "M3 5h18v14H3z M8 10h.01 M21 15l-5-5-11 11",
  schliessen: "M6 6l12 12 M18 6L6 18",
  hoch: "M12 19V5 M6 11l6-6 6 6",
};

export function Icon(props: { name: keyof typeof PFADE | string; className?: string; titel?: string }) {
  return (
    <svg className={`icon ${props.className ?? ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden={props.titel ? undefined : true} role={props.titel ? "img" : undefined}>
      {props.titel && <title>{props.titel}</title>}
      <path d={PFADE[props.name] ?? ""} />
    </svg>
  );
}

// ---------- Status ----------
export const STATUS_TEXT: Record<string, string> = {
  aufnahme: "Aufnahme läuft",
  warteschlange: "in der Warteschlange",
  wird_gelesen: "wird gelesen",
  fertig: "fertig",
  pruefen: "bitte prüfen",
  fehler: "Fehler",
  duplikat: "doppelt?",
};

export function StatusAbzeichen({ status, abweichungOk }: { status: string; abweichungOk?: boolean }) {
  const art = status === "fertig" ? "gut" : status === "pruefen" || status === "duplikat" ? "warnung" : status === "fehler" ? "kritisch" : "akzent";
  return <span className={`abzeichen ${art}`}>{status === "fertig" && abweichungOk ? "fertig (Abweichung ok)" : (STATUS_TEXT[status] ?? status)}</span>;
}

export function Laden({ fehler }: { fehler?: string | null }) {
  if (fehler)
    return (
      <div className="meldung kritisch">
        <Icon name="warnung" /> {fehler}
      </div>
    );
  return (
    <div className="skelett" aria-busy="true">
      <span className="nur-leser">Lädt …</span>
      <i />
      <i />
      <i />
    </div>
  );
}

/** Modaler Dialog mit dem nativen dialog-Element */
export function Dialog(props: { offen: boolean; schliessen: () => void; titel: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.offen && !d.open) d.showModal();
    if (!props.offen && d.open) d.close();
  }, [props.offen]);
  return (
    <dialog ref={ref} onClose={props.schliessen} onClick={(e) => e.target === ref.current && props.schliessen()} aria-label={props.titel}>
      {props.offen && (
        <div className="dialog-inhalt">
          <div className="dialog-kopf">
            <h2>{props.titel}</h2>
            <button className="knopf leer rund" onClick={props.schliessen} aria-label="Schließen">
              <Icon name="schliessen" />
            </button>
          </div>
          {props.children}
        </div>
      )}
    </dialog>
  );
}

/** Kategorischer Farbslot je Kette, fest nach Name sortiert: dieselbe Kette hat in einer Ansicht immer dieselbe Farbe. */
export function farbenFuer(namen: string[]): Map<string, string> {
  const sortiert = [...new Set(namen)].sort((a, b) => a.localeCompare(b, "de"));
  return new Map(sortiert.map((n, i) => [n, i < 8 ? `var(--serie-${i + 1})` : "var(--achse)"]));
}
