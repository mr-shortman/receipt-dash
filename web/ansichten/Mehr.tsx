// „Mehr“ am Handy: die Ansichten, die nicht in die untere Leiste passen.
import { Icon, Link } from "../lib.tsx";

const EINTRAEGE = [
  { href: "/zusammenfassung", name: "Zusammenfassung", text: "Was wurde wie oft gekauft, was ist neu, was teurer", icon: "zusammenfassung" },
  { href: "/maerkte", name: "Märkte vergleichen", text: "Welcher Markt ist bei welchem Produkt günstiger", icon: "maerkte" },
  { href: "/preise", name: "Preise & Inflation", text: "Persönlicher Preisindex und stärkste Änderungen", icon: "preise" },
  { href: "/einstellungen", name: "Einstellungen", text: "Kategorien, Märkte, Modell", icon: "einstellungen" },
];

export function Mehr() {
  return (
    <div className="stapel">
      <h1>Mehr</h1>
      <div className="karte liste-karte">
        <ul className="menue">
          {EINTRAEGE.map((e) => (
            <li key={e.href}>
              <Link href={e.href}>
                <span className="symbol">
                  <Icon name={e.icon} />
                </span>
                <span>
                  <span className="titel">{e.name}</span>
                  <span className="klein leise">{e.text}</span>
                </span>
                <Icon name="rechts" />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
