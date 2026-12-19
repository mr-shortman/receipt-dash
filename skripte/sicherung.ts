// Sichert daten/ (Datenbank und Fotos) in einen Zielordner. Aufruf: pnpm sicherung --ziel <Ordner>
import { parseArgs } from "node:util";
import { sichern } from "../server/sicherung.ts";

const { values } = parseArgs({
  options: {
    ziel: { type: "string" },
    // Standard wie in server/konfig.ts: Umgebungsvariable DATEN oder "daten"
    daten: { type: "string", default: process.env.DATEN ?? "daten" },
    behalten: { type: "string" },
  },
});

if (!values.ziel) {
  console.error("Fehlt --ziel <Ordner>: in welchen Ordner sollen die Sicherungen?");
  process.exit(1);
}
const ziel = values.ziel!;

let behalten: number | undefined;
if (values.behalten !== undefined) {
  behalten = Number(values.behalten);
  if (!Number.isInteger(behalten) || behalten < 0) {
    console.error(`--behalten erwartet eine ganze Zahl, bekommen: ${values.behalten}`);
    process.exit(1);
  }
}

const ergebnis = sichern({ daten: values.daten!, ziel, behalten });
console.log(`${ergebnis.ordner}: ${ergebnis.bons} Bons, ${ergebnis.fotos} Fotos, ${ergebnis.neueFotos} neue Fotos`);