# 002 SPEC.md: dreifache Entscheidungstabelle zusammenführen

Status: offen
Hängt ab von: Änderungen eines anderen Agenten an `SPEC.md` müssen auf `origin/main` sein. Prüfen: `git log origin/main -1 -- SPEC.md`
muss neuer sein als der 19.12.2026, 16:37. Sonst `blockiert`.

## Ziel

Die Tabelle „Entschieden bei der Umsetzung am 19.12.2026“ (Bon im Foto klein, Zeilenkoordinaten, Produktzuordnung, Sicherheit,
Zuordnung je Kette, Grundpreis, Preisindex, Einzelkauf) steht in `SPEC.md` dreimal wortgleich: im Kopf, in Abschnitt 12 in einer
Tabellenzelle von M6 und in Abschnitt 13. Danach steht sie nur noch in Abschnitt 13.

## Hintergrund

In Abschnitt 12 hat die Tabelle die Meilenstein-Tabelle zerbrochen: Die Zeile M6 enthält eine ganze Tabelle und endet mit
„Offen: Einrichtung auf dem Server …“ als eigener Zeile.

## Dateien

- `SPEC.md`: nur Kopf (vor „## 1. Ziel“) und Abschnitt 12

## Abnahmekriterien

- [ ] Die Zeile „| Bon im Foto klein |“ kommt in `SPEC.md` genau einmal vor, in Abschnitt 13 (`grep -c` = 1)
- [ ] Der Kopf sagt in einem Satz, dass die Entscheidungen in Abschnitt 13 stehen, und behält Stand, Status und die Absätze zu Abschnitt 15, „Offen:“ und Abschnitt 14
- [ ] Abschnitt 12 ist eine gültige Tabelle: jede Zeile `| Mx | Inhalt |`, M6 in einer Zeile: „PWA ✓, Docker mit `setup.sh` und Simulation ✓ (Abschnitt 14), systemd-Dienste unter `deploy/`. Offen: Einrichtung und Messung auf dem Server mit der GTX 1060“
- [ ] Sonst ändert sich nichts: `git diff origin/main -- SPEC.md` zeigt nur Kopf und Abschnitt 12
- [ ] `pnpm typecheck` grün (Kontrolle, dass sonst nichts berührt wurde)

## Prüfbefehle

```sh
grep -c "| Bon im Foto klein |" SPEC.md
git diff --stat origin/main
pnpm typecheck
```

## Nicht tun

- Keine Umformulierungen in anderen Abschnitten, keine neue Gliederung.

## Bericht

(schreibt der Umsetzer)

## Prüfung

(schreibt der Prüfer)
