// Gerüst: Navigation (unten am Handy, links am großen Bildschirm), Statuszeile der Warteschlange, Ansichten.
import { lazy, Suspense, type ReactNode } from "react";
import { Bondetail } from "./ansichten/Bondetail.tsx";
import { Bons } from "./ansichten/Bons.tsx";
import { Einstellungen } from "./ansichten/Einstellungen.tsx";
import { Erfassen } from "./ansichten/Erfassen.tsx";
import { Maerkte } from "./ansichten/Maerkte.tsx";
import { Mehr } from "./ansichten/Mehr.tsx";
import { Monat } from "./ansichten/Monat.tsx";
import { Pruefen } from "./ansichten/Pruefen.tsx";
import { Zusammenfassung } from "./ansichten/Zusammenfassung.tsx";
import { Icon, Laden, Link, useDaten, useOrt } from "./lib.tsx";

// Die Ansichten mit Diagrammen laden erst bei Bedarf: das Diagramm-Paket ist größer als der Rest der App
const Produkt = lazy(() => import("./ansichten/Produkt.tsx").then((m) => ({ default: m.Produkt })));
const Inflation = lazy(() => import("./ansichten/Inflation.tsx").then((m) => ({ default: m.Inflation })));

export interface Status {
  warteschlange: { aktiv: { bonId: number; fortschritt: string } | null; modellErreichbar: boolean | null; modell: string | null; wartend: number; meldung: string | null };
  pruefen: number;
  ordner: { pfad: string; letzterLauf: string | null; fehler: string | null } | null;
}

const NAV: Array<{ href: string; name: string; icon: string; nurGross?: boolean }> = [
  { href: "/", name: "Monat", icon: "monat" },
  { href: "/zusammenfassung", name: "Zusammenfassung", icon: "zusammenfassung", nurGross: true },
  { href: "/maerkte", name: "Märkte", icon: "maerkte", nurGross: true },
  { href: "/preise", name: "Preise & Inflation", icon: "preise", nurGross: true },
  { href: "/bons", name: "Bons", icon: "bons" },
  { href: "/pruefen", name: "Prüfen", icon: "pruefen" },
  { href: "/einstellungen", name: "Einstellungen", icon: "einstellungen", nurGross: true },
];

function aktiv(pfad: string, href: string) {
  if (href === "/") return pfad === "/";
  return pfad === href || pfad.startsWith(`${href}/`);
}

export function App() {
  const { pfad } = useOrt();
  const status = useDaten<Status>("/status", { intervall: 4000 });
  const s = status.daten;
  const zaehler = s?.pruefen ? <span className="zaehler">{s.pruefen > 99 ? "99+" : s.pruefen}</span> : null;

  let ansicht: ReactNode;
  let m: RegExpMatchArray | null;
  if (pfad === "/") ansicht = <Monat />;
  else if (pfad === "/zusammenfassung") ansicht = <Zusammenfassung />;
  else if (pfad === "/maerkte") ansicht = <Maerkte />;
  else if (pfad === "/preise") ansicht = <Inflation />;
  else if (pfad === "/bons") ansicht = <Bons status={s} />;
  else if ((m = pfad.match(/^\/bons\/(\d+)$/))) ansicht = <Bondetail id={Number(m[1])} />;
  else if ((m = pfad.match(/^\/produkt\/(vp|artikel)\/(\d+)$/))) ansicht = <Produkt typ={m[1] as "vp" | "artikel"} id={Number(m[2])} />;
  else if (pfad === "/pruefen") ansicht = <Pruefen />;
  else if (pfad === "/erfassen") ansicht = <Erfassen />;
  else if (pfad === "/einstellungen") ansicht = <Einstellungen status={s} />;
  else if (pfad === "/mehr") ansicht = <Mehr />;
  else ansicht = <p>Diese Seite gibt es nicht. <Link href="/">Zur Monatsansicht</Link></p>;

  return (
    <div className="app">
      <nav className="seitenleiste" aria-label="Hauptnavigation">
        <div className="marke">
          <span className="marke-zeichen">
            <Icon name="bons" />
          </span>
          receipt-dash
        </div>
        <Link href="/erfassen" className="knopf primaer">
          <Icon name="kamera" /> Bon fotografieren
        </Link>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} aria-current={aktiv(pfad, n.href) ? "page" : undefined}>
            <Icon name={n.icon} /> {n.name} {n.href === "/pruefen" && zaehler}
          </Link>
        ))}
        <div className="unten">
          <Modellstatus status={s} />
        </div>
      </nav>
      <main className="inhalt">
        <Warteschlangenzeile status={s} />
        <Suspense fallback={<Laden />}>
          <div className="ansicht" key={pfad}>
            {ansicht}
          </div>
        </Suspense>
      </main>
      <nav className="unten-nav" aria-label="Navigation">
        <Link href="/" aria-current={pfad === "/" ? "page" : undefined}>
          <Icon name="monat" /> Monat
        </Link>
        <Link href="/bons" aria-current={aktiv(pfad, "/bons") ? "page" : undefined}>
          <Icon name="bons" /> Bons
        </Link>
        <Link href="/erfassen" className="kamera">
          <span className="kreis">
            <Icon name="kamera" />
          </span>
          <small>Foto</small>
        </Link>
        <Link href="/pruefen" aria-current={aktiv(pfad, "/pruefen") ? "page" : undefined}>
          <Icon name="pruefen" /> Prüfen {zaehler}
        </Link>
        <Link href="/mehr" aria-current={["/mehr", "/zusammenfassung", "/maerkte", "/preise", "/einstellungen"].some((h) => aktiv(pfad, h)) || pfad.startsWith("/produkt") ? "page" : undefined}>
          <Icon name="mehr" /> Mehr
        </Link>
      </nav>
    </div>
  );
}

function Modellstatus({ status }: { status: Status | null }) {
  const w = status?.warteschlange;
  if (!w) return null;
  return (
    <span className="modellstatus" title={w.modell ?? undefined}>
      <span className={`punkt ${w.modellErreichbar ? "an" : w.modellErreichbar === false ? "aus" : ""}`} />
      {w.modellErreichbar ? "Modell bereit" : w.modellErreichbar === false ? "Modell nicht erreichbar" : "Modell unbekannt"}
    </span>
  );
}

function Warteschlangenzeile({ status }: { status: Status | null }) {
  const w = status?.warteschlange;
  if (!w || (!w.aktiv && !w.wartend && w.modellErreichbar !== false)) return null;
  const weitere = w.wartend - (w.aktiv ? 1 : 0);
  return (
    <div className="statuszeile" role="status">
      {w.aktiv ? (
        <span className="status">
          <span className="spinner" />
          <span>
            <Link href={`/bons/${w.aktiv.bonId}`}>Bon {w.aktiv.bonId}</Link> <span className="leise">{w.aktiv.fortschritt}</span>
          </span>
        </span>
      ) : null}
      {weitere > 0 && (
        <span className="status">
          <span className="punkt" /> {weitere} in der Warteschlange
        </span>
      )}
      {w.modellErreichbar === false && (
        <span className="status aus">
          <span className="punkt aus" /> Modell nicht erreichbar: neue Bons warten, bis es läuft
        </span>
      )}
    </div>
  );
}
