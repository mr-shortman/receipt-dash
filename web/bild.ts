// Foto im Browser vorbereiten: nach EXIF drehen, auf höchstens 2048 px verkleinern, als JPEG neu kodieren.
// Das Neukodieren entfernt alle Metadaten (auch GPS). Kann der Browser das Bild nicht lesen (HEIC außerhalb von Safari),
// geht das Original hoch; der Server macht dann dasselbe.
const MAX = 2048;

export async function bildVorbereiten(datei: File): Promise<Blob> {
  // Gescannte PDFs löst der Server auf
  if (datei.type === "application/pdf" || /\.pdf$/i.test(datei.name)) return datei;
  try {
    const bitmap = await createImageBitmap(datei, { imageOrientation: "from-image" });
    const skala = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const breite = Math.round(bitmap.width * skala);
    const hoehe = Math.round(bitmap.height * skala);
    const canvas = document.createElement("canvas");
    canvas.width = breite;
    canvas.height = hoehe;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("kein Canvas");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, breite, hoehe);
    bitmap.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.9));
    if (!blob) throw new Error("JPEG fehlgeschlagen");
    return blob;
  } catch {
    return datei;
  }
}
