// Kategorie aus Stichwörtern. Trifft bei üblichen Lebensmitteln sicherer als das 2B-Modell (im Test 11 von 18 richtig).
// Reihenfolge zählt: „Spüli Zitrone“ ist Haushalt, nicht Obst; „Fischstäbchen“ ist Fisch, nicht Tiefkühl.
import { textNormalisieren } from "./erkennung/umrechnen.ts";

const STICHWOERTER: Array<[string, string[]]> = [
  ["Kraftstoff", ["super e10", "super e5", "super plus", "superplus", "e10", "diesel", "benzin", "kraftstoff", "adblue", "autogas", "lpg"]],
  ["Haushalt & Reinigung", ["spuel", "spul", "reiniger", "waschmittel", "weichspuel", "muellbeutel", "muellsack", "kuechenrolle", "kuechentuch", "schwamm", "alufolie", "frischhalte", "backpapier", "batterie", "kerze", "toilettenpapier", "klopapier", "wc ", "entkalker", "geschirr", "tabs", "glasreiniger"]],
  ["Drogerie & Hygiene", ["shampoo", "duschgel", "dusch", "zahnpasta", "zahncreme", "zahnbuerste", "deo", "seife", "handcreme", "bodylotion", "creme", "rasier", "taschentuch", "taschentuecher", "tampon", "binden", "slipeinlage", "wattepad", "wattestaebchen", "pflaster", "sonnencreme", "haarspray", "spuelung", "kosmetik", "make up"]],
  ["Baby", ["windel", "baby", "hipp", "alete", "babybrei", "feuchttuecher", "milupa", "aptamil", "pampers"]],
  ["Tierbedarf", ["hundefutter", "katzenfutter", "katzenstreu", "tierfutter", "pedigree", "whiskas", "felix", "sheba", "frolic", "hund", "katze", "vogelfutter"]],
  ["Baumarkt & Garten", ["schraube", "duebel", "farbe", "pinsel", "werkzeug", "akku", "bohrer", "blumenerde", "erde", "duenger", "pflanze", "blumen", "lampe", "leuchtmittel", "kabel", "kleber", "silikon", "saege", "hammer", "zange", "leiste", "brett", "holz"]],
  ["Alkohol", ["bier", "pils", "weizen", "radler", "helles", "wein", "sekt", "prosecco", "schnaps", "whisky", "wodka", "vodka", "gin ", "rum ", "likoer", "aperol", "korn ", "lambrusco", "riesling", "merlot", "rotwein", "weisswein", "rose "]],
  ["Getränke", ["wasser", "mineral", "sprudel", "saft", "nektar", "cola", "limo", "limonade", "mate", "schorle", "fanta", "sprite", "almdudler", "eistee", "energy", "smoothie", "spezi", "tonic", "bitter lemon", "red bull", "kaffee", "espresso", "tee "]],
  ["Fisch", ["fisch", "lachs", "thunfisch", "hering", "forelle", "garnele", "shrimp", "makrele", "seelachs", "kabeljau", "sardine", "matjes", "surimi"]],
  ["Käse", ["kaese", "gouda", "mozzar", "emmentaler", "camembert", "brie", "feta", "parmesan", "parmigiano", "grana", "cheddar", "frischkaese", "halloumi", "edamer", "bergkaese", "mascarpone", "ricotta", "raclette", "tilsiter", "gorgonzola", "hirtenkaese"]],
  ["Milchprodukte & Eier", ["milch", "vollm", "h milch", "joghurt", "jogurt", "quark", "sahne", "schmand", "creme fraiche", "butter", "eier", "skyr", "kefir", "buttermilch", "margarine", "pudding", "milchreis", "ayran"]],
  ["Fleisch & Wurst", ["fleisch", "hack", "schnitzel", "wurst", "salami", "schinken", "gefluegel", "geflueg", "haehnchen", "huhn", "pute", "rind", "schwein", "bratwurst", "wiener", "leberwurst", "speck", "steak", "frikadelle", "aufschnitt", "kassler", "gulasch", "cordon", "nugget", "chicken", "vegane wurst", "veggie"]],
  ["Tiefkühl", ["tk ", "tiefkuehl", "pizza ", "pommes", "kroketten", "kroket", "roesti", "speiseeis", "eiscreme", "magnum", "spinat tk", "rahmspinat", "gemuesepfanne", "baguette tk", "gustavo"]],
  ["Frühstück & Aufstriche", ["muesli", "musli", "cornflakes", "haferflocken", "knusper", "granola", "marmelade", "konfituere", "honig", "nutella", "nuss nougat", "aufstrich", "erdnussbutter", "kakao", "porridge", "zwergenwiese"]],
  ["Süßes & Snacks", ["schoko", "chips", "keks", "kekse", "gummi", "bonbon", "riegel", "nuesse", "nuss", "nusskern", "kerne", "cracker", "salzstangen", "popcorn", "praline", "lakritz", "waffel", "haribo", "milka", "ritter", "kinder", "snack", "studentenfutter", "brezeln"]],
  ["Brot & Backwaren", ["brot", "broetchen", "bun", "buns", "toast", "baguette", "brezel", "croissant", "semmel", "laugen", "kuchen", "brioche", "wrap", "tortilla", "zwieback", "knaeckebrot", "ciabatta", "fladenbrot", "donut", "berliner", "plunder"]],
  ["Obst & Gemüse", ["banane", "bananen", "apfel", "aepfel", "mandarine", "clementine", "orange", "zitrone", "limette", "tomate", "tomaten", "gurke", "kartoffel", "kartof", "zwiebel", "salat", "paprika", "moehre", "karotte", "obst", "gemuese", "beere", "trauben", "avocado", "pilz", "champignon", "knoblauch", "lauch", "brokkoli", "zucchini", "kohl", "birne", "kiwi", "mango", "ananas", "melone", "spargel", "radieschen", "ingwer", "kraeuter", "petersilie", "basilikum", "rispen"]],
  ["Vorrat", ["nudel", "spaghetti", "penne", "fusilli", "lasagne", "reis", "mehl", "zucker", "oel", "olivenoel", "essig", "konserve", "dose", "tomatenmark", "passata", "linsen", "bohnen", "kichererbsen", "ravioli", "tortellini", "spaetzle", "gnocchi", "bruehe", "gewuerz", "salz", "pfeffer", "backpulver", "hefe", "sosse", "sauce", "ketchup", "senf", "mayo", "pesto", "couscous", "bulgur", "pizzamehl", "pizzam", "suppe"]],
];

/**
 * Trifft ein Stichwort ein Wort des Texts? Am Wortanfang immer („mozzar“ in „mozzarella“), am Wortende ab fünf Zeichen,
 * weil im Deutschen das Grundwort hinten steht („vollkorntoast“, „frischfleisch“). Kürzere würden zu viel treffen („tomate“ endet auf „mate“).
 */
function trifft(woerter: string[], text: string): boolean {
  const t = ` ${textNormalisieren(text).replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ")} `;
  const einzeln = t.trim().split(" ");
  return woerter.some((w) => t.includes(` ${w}`) || (w.length >= 5 && !w.includes(" ") && einzeln.some((x) => x.length > w.length && x.endsWith(w))));
}

/** Kategorie aus Stichwörtern im Text (Bonzeile, dann Produktname), oder null */
export function kategorieAusText(...texte: Array<string | null | undefined>): string | null {
  for (const text of texte) {
    if (!text) continue;
    for (const [kategorie, woerter] of STICHWOERTER) if (trifft(woerter, text)) return kategorie;
  }
  return null;
}

/** Was ohne Stichwort am wahrscheinlichsten ist, je Marktart */
export function kategorieAusMarktart(marktart: string | null | undefined): string | null {
  switch (marktart) {
    case "Bäcker":
      return "Brot & Backwaren";
    case "Metzger":
      return "Fleisch & Wurst";
    case "Drogerie":
      return "Drogerie & Hygiene";
    case "Baumarkt":
      return "Baumarkt & Garten";
    default:
      return null;
  }
}

/**
 * Warenverzeichnis: häufige Waren mit dem Namen, unter dem sie über Märkte verglichen werden. Spezielles vor Allgemeinem.
 * Liefert dem Vorschlag das Vergleichsprodukt, wenn das Modell nur die Abkürzung wiederholt (im Test bei rund der Hälfte der Zeilen).
 */
const PRODUKTE: Array<[string[], string, "kg" | "l" | "stk"]> = [
  [["super e10", "e10"], "Super E10", "l"],
  [["super plus", "superplus", "super 98"], "Super Plus", "l"],
  [["super e5", "super 95"], "Super E5", "l"],
  [["diesel"], "Diesel", "l"],
  [["spuel", "spul"], "Spülmittel", "l"],
  [["waschmittel"], "Waschmittel", "stk"],
  [["toilettenpapier", "klopapier"], "Toilettenpapier", "stk"],
  [["kuechenrolle", "kuechentuch"], "Küchenrolle", "stk"],
  [["zahnpasta", "zahncreme"], "Zahnpasta", "l"],
  [["duschgel"], "Duschgel", "l"],
  [["shampoo"], "Shampoo", "l"],
  [["milchreis"], "Milchreis", "kg"],
  [["buttermilch"], "Buttermilch", "l"],
  [["h milch", "hmilch"], "H-Milch", "l"],
  [["vollm", "frischmilch", "weidemilch"], "Frischmilch", "l"],
  [["milch "], "Milch", "l"],
  [["butter"], "Butter", "kg"],
  [["joghurt", "jogurt"], "Joghurt", "kg"],
  [["skyr"], "Skyr", "kg"],
  [["quark"], "Quark", "kg"],
  [["schlagsahne", "sahne", "schlags"], "Sahne", "l"],
  [["schmand", "creme fraiche"], "Schmand", "kg"],
  [["eier"], "Eier", "stk"],
  [["mozzar"], "Mozzarella", "kg"],
  [["gouda"], "Gouda", "kg"],
  [["emmentaler"], "Emmentaler", "kg"],
  [["feta", "hirtenkaese"], "Feta", "kg"],
  [["frischkaese"], "Frischkäse", "kg"],
  [["parmesan", "parmigiano", "grana"], "Parmesan", "kg"],
  [["camembert", "brie"], "Weichkäse", "kg"],
  [["banane"], "Bananen", "kg"],
  [["mandarine", "clementine"], "Mandarinen", "kg"],
  [["apfel", "aepfel"], "Äpfel", "kg"],
  [["birne"], "Birnen", "kg"],
  [["trauben"], "Weintrauben", "kg"],
  [["tomatenmark"], "Tomatenmark", "kg"],
  [["passata", "passierte"], "Passierte Tomaten", "kg"],
  [["tomate", "rispen"], "Tomaten", "kg"],
  [["gurke"], "Salatgurke", "stk"],
  [["kartoffel", "kartof"], "Kartoffeln", "kg"],
  [["zwiebel"], "Zwiebeln", "kg"],
  [["paprika"], "Paprika", "kg"],
  [["moehre", "karotte"], "Möhren", "kg"],
  [["zitrone"], "Zitronen", "stk"],
  [["avocado"], "Avocado", "stk"],
  [["salat"], "Salat", "stk"],
  [["toast"], "Toastbrot", "kg"],
  [["bun", "buns", "burger broetchen"], "Burger-Brötchen", "stk"],
  [["broetchen", "semmel", "weckle"], "Brötchen", "stk"],
  [["brezel", "breze", "laugen"], "Brezeln", "stk"],
  [["brot", "vollkornbrot", "mischbrot", "roggenbrot", "weissbrot", "dinkelbrot"], "Brot", "kg"],
  [["cola"], "Cola", "l"],
  [["mate"], "Mate-Limonade", "l"],
  [["mineralwasser", "wasser", "sprudel"], "Mineralwasser", "l"],
  [["orangensaft", "o saft"], "Orangensaft", "l"],
  [["apfelsaft", "apfelschorle"], "Apfelsaft", "l"],
  [["bier", "pils", "helles", "weizen"], "Bier", "l"],
  [["spaghetti", "penne", "fusilli", "nudel", "farfalle", "rigatoni"], "Nudeln", "kg"],
  [["reis "], "Reis", "kg"],
  [["pizzamehl", "pizzam", "mehl"], "Mehl", "kg"],
  [["zucker"], "Zucker", "kg"],
  [["olivenoel"], "Olivenöl", "l"],
  [["sonnenblumenoel", "rapsoel"], "Speiseöl", "l"],
  [["spaetzle"], "Spätzle", "kg"],
  [["ravioli"], "Ravioli", "kg"],
  [["tortellini"], "Tortellini", "kg"],
  [["gnocchi"], "Gnocchi", "kg"],
  [["fischstaeb"], "Fischstäbchen", "kg"],
  [["lachs"], "Lachs", "kg"],
  [["thunfisch"], "Thunfisch", "kg"],
  [["pizza "], "Tiefkühlpizza", "stk"],
  [["kroket", "roesti"], "Kartoffelkroketten", "kg"],
  [["pommes"], "Pommes frites", "kg"],
  [["hack"], "Hackfleisch", "kg"],
  [["haehnchen", "huhn", "gefluegel", "geflueg", "chicken"], "Geflügel", "kg"],
  [["schnitzel"], "Schnitzel", "kg"],
  [["salami"], "Salami", "kg"],
  [["schinken"], "Schinken", "kg"],
  [["wiener", "wuerstchen", "bratwurst"], "Würstchen", "kg"],
  [["kaffee"], "Kaffee", "kg"],
  [["tee "], "Tee", "stk"],
  [["muesli", "knusper", "granola", "cornflakes"], "Müsli", "kg"],
  [["haferflocken"], "Haferflocken", "kg"],
  [["nusskern", "nuesse", "nussmisch", "studentenfutter"], "Nüsse", "kg"],
  [["marmelade", "konfituere"], "Konfitüre", "kg"],
  [["honig"], "Honig", "kg"],
  [["schoko"], "Schokolade", "kg"],
  [["chips"], "Chips", "kg"],
  [["gummi", "haribo"], "Fruchtgummi", "kg"],
];

/** Vergleichsprodukt aus dem Warenverzeichnis, oder null */
export function produktAusText(text: string | null | undefined): { name: string; einheit: "kg" | "l" | "stk" } | null {
  if (!text) return null;
  for (const [woerter, name, einheit] of PRODUKTE) if (trifft(woerter, text)) return { name, einheit };
  return null;
}
