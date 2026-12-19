import base64, json, sys, time, urllib.request
img, port = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "8091"
BETRAG = {"type": "string", "pattern": "^-?[0-9]{1,4},[0-9]{2}$"}
schema = {"type": "object", "required": ["markt", "datum", "positionen", "summe"], "properties": {
  "markt": {"type": "string"}, "adresse": {"type": "string"},
  "datum": {"type": "string", "description": "wie gedruckt"}, "uhrzeit": {"type": "string"},
  "positionen": {"type": "array", "items": {"type": "object", "required": ["text", "preis", "art"], "properties": {
     "text": {"type": "string"}, "zusatz": {"type": "string", "description": "Zusatzzeile wie '1,152 kg x 1,49 EUR/kg'"},
     "preis": BETRAG, "mwst": {"type": "string", "description": "Steuerkennzeichen hinter dem Preis, z. B. A oder B"},
     "art": {"type": "string", "enum": ["artikel", "rabatt", "pfand", "pfandrueckgabe", "sonstiges"]}}}},
  "summe": BETRAG, "zahlart": {"type": "string"},
  "mwst_tabelle": {"type": "array", "items": {"type": "object", "required": ["kennzeichen", "satz", "brutto"], "properties": {
     "kennzeichen": {"type": "string"}, "satz": {"type": "string", "pattern": "^[0-9]{1,2}(,[0-9])?$"},
     "netto": BETRAG, "steuer": BETRAG, "brutto": BETRAG}}}}}
prompt = ("Lies diesen deutschen Kassenbon ab. positionen sind nur die gekauften Zeilen OBERHALB der Zeile SUMME, "
          "jede Zeile mit Preis als eigene Position, Text genau wie gedruckt. Eine Zeile ohne Preis direkt unter einem Artikel "
          "(z. B. Gewicht x Kilopreis) gehört als zusatz zu der Position, deren Preis in dieser Zusatzzeile steht. "
          "Rabatte mit art=rabatt, Pfand mit art=pfand. Beträge genau wie gedruckt mit Komma. "
          "Zu jeder Position das Steuerkennzeichen hinter dem Preis (z. B. A oder B) als mwst. "
          "SUMME, Zahlung, MwSt-Tabelle und Fußzeile sind keine Positionen. Die MwSt-Tabelle unter der Summe gehört "
          "Zeile für Zeile in mwst_tabelle (Kennzeichen, Satz in Prozent ohne %-Zeichen, Netto, Steuer, Brutto).")
body = {"messages": [{"role": "user", "content": [
          {"type": "image_url", "image_url": {"url": "data:image/png;base64," + base64.b64encode(open(img, "rb").read()).decode()}},
          {"type": "text", "text": prompt}]}],
        "temperature": 0, "max_tokens": 2000,
        "response_format": {"type": "json_schema", "json_schema": {"name": "bon", "schema": schema}}}
t = time.time()
r = json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})))
d = json.loads(r["choices"][0]["message"]["content"])
eur = lambda s: int(s.replace(",", "").replace("-", "")) * (-1 if s.startswith("-") else 1)  # Cent
for p in d["positionen"]: print(f"  {p['preis']:>7} {p.get('mwst','?'):<2} {p['art']:<8} {p['text']}" + (f"  [{p['zusatz']}]" if p.get("zusatz") else ""))
for z in d.get("mwst_tabelle", []):
    kz = [eur(p["preis"]) for p in d["positionen"] if p.get("mwst") == z["kennzeichen"]]
    print(f"  MwSt {z['kennzeichen']} {z['satz']} %: netto {z.get('netto')} steuer {z.get('steuer')} brutto {z['brutto']}"
          f" | Positionen mit {z['kennzeichen']}: {sum(kz)/100:.2f} -> {'OK' if sum(kz) == eur(z['brutto']) else 'ABWEICHUNG'}")
print(f"  markt={d['markt']!r} datum={d['datum']!r} uhrzeit={d.get('uhrzeit')!r} summe={d['summe']} zahlart={d.get('zahlart')!r}")
s = sum(eur(p["preis"]) for p in d["positionen"])
print(f"# {len(d['positionen'])} Pos, Summe Pos {s/100:.2f} vs Bon {eur(d['summe'])/100:.2f} -> {'OK' if s == eur(d['summe']) else 'ABWEICHUNG'}"
      f" | {time.time()-t:.1f}s, prompt {r['usage']['prompt_tokens']} tok, out {r['usage']['completion_tokens']} tok")
