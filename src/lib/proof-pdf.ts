import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { fulfilment, FREQUENCIES } from "@/lib/services";

// Monatlicher Leistungsnachweis als PDF. Das Logo wird als Original-JPEG
// unverändert eingebettet und nur proportional skaliert, auf weißer Seite.

export type ProofPdfRow = {
  name: string; room_name: string | null; frequency: keyof typeof FREQUENCIES;
  due: number; done: number; partial: number; not_possible: number; notes: string[];
};
export type ProofPdfInput = {
  logo: Uint8Array; logoAlt: string; unitName: string;
  customerName: string; siteName: string; siteAddress: string | null;
  month: string; createdAt: Date; rows: ProofPdfRow[];
};

const NAVY = rgb(1 / 255, 32 / 255, 78 / 255);
const GREY = rgb(0.42, 0.42, 0.42);
const LINE = rgb(0.85, 0.85, 0.85);
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 48;

/** Zeichen außerhalb des PDF-Standardzeichensatzes (WinAnsi) ersetzen */
export function pdfSafe(text: string, font: PDFFont) {
  let out = "";
  for (const ch of text.replace(/[\r\n\t]+/g, " ")) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

function wrap(text: string, font: PDFFont, size: number, width: number) {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function monthLabel(month: string) {
  return new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

export async function buildProofPdf(input: ProofPdfInput) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Leistungsnachweis ${input.siteName} ${monthLabel(input.month)}`);
  doc.setAuthor(input.unitName);
  doc.setCreator("R&M CONNECT");
  doc.setCreationDate(input.createdAt);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedJpg(input.logo);
  const t = (s: string) => pdfSafe(s, font);

  const cols = [
    { title: "Leistung", x: MARGIN, w: 170 },
    { title: "Raum", x: MARGIN + 175, w: 95 },
    { title: "Rhythmus", x: MARGIN + 275, w: 60 },
    { title: "Fällig", x: MARGIN + 340, w: 36, right: true },
    { title: "Erledigt", x: MARGIN + 381, w: 40, right: true },
    { title: "Teilw.", x: MARGIN + 426, w: 33, right: true },
    { title: "Ausfall", x: MARGIN + 464, w: 35, right: true },
  ];
  const contentWidth = A4[0] - 2 * MARGIN;
  let page!: PDFPage;
  let y = 0;
  let pageNo = 0;

  const header = () => {
    page = doc.addPage(A4);
    pageNo++;
    // Logo proportional, Breite max. 150 pt, Höhe max. 80 pt
    const scale = Math.min(150 / logo.width, 80 / logo.height);
    const lw = logo.width * scale;
    const lh = logo.height * scale;
    page.drawImage(logo, { x: A4[0] - MARGIN - lw, y: A4[1] - MARGIN - lh, width: lw, height: lh });
    page.drawText("Leistungsnachweis", { x: MARGIN, y: A4[1] - MARGIN - 18, size: 18, font: bold, color: NAVY });
    page.drawText(t(monthLabel(input.month)), { x: MARGIN, y: A4[1] - MARGIN - 38, size: 12, font, color: NAVY });
    y = A4[1] - MARGIN - Math.max(lh, 50) - 20;
    if (pageNo === 1) {
      for (const [label, value] of [
        ["Kunde", input.customerName],
        ["Objekt", input.siteName],
        ["Anschrift", input.siteAddress ?? "–"],
        ["Dienstleister", input.unitName],
      ] as const) {
        page.drawText(label, { x: MARGIN, y, size: 9, font, color: GREY });
        page.drawText(t(value), { x: MARGIN + 80, y, size: 10, font });
        y -= 15;
      }
      y -= 10;
    }
    for (const c of cols) {
      const w = bold.widthOfTextAtSize(t(c.title), 8);
      page.drawText(t(c.title), { x: c.right ? c.x + c.w - w : c.x, y, size: 8, font: bold, color: GREY });
    }
    y -= 6;
    page.drawLine({ start: { x: MARGIN, y }, end: { x: A4[0] - MARGIN, y }, thickness: 0.8, color: NAVY });
    y -= 14;
  };

  const footer = () => {
    const text = t(`${input.siteName} · ${monthLabel(input.month)} · Seite ${pageNo}`);
    page.drawText(text, { x: MARGIN, y: MARGIN - 20, size: 8, font, color: GREY });
    const stamp = t(`Erstellt am ${input.createdAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "short" })} mit R&M CONNECT`);
    page.drawText(stamp, { x: A4[0] - MARGIN - font.widthOfTextAtSize(stamp, 8), y: MARGIN - 20, size: 8, font, color: GREY });
  };

  header();
  let due = 0, done = 0, partial = 0, missing = 0;
  if (input.rows.length === 0) {
    page.drawText("Für diesen Monat sind keine Leistungen hinterlegt.", { x: MARGIN, y, size: 10, font });
    y -= 20;
  }
  for (const r of input.rows) {
    due += r.due; done += r.done; partial += r.partial; missing += r.not_possible;
    const nameLines = wrap(t(r.name), font, 9, cols[0].w);
    const roomLines = wrap(t(r.room_name ?? "ganzes Objekt"), font, 9, cols[1].w);
    const noteLines = r.notes.length ? wrap(t(`Hinweise: ${r.notes.join(" · ")}`), font, 8, contentWidth - 10) : [];
    const height = Math.max(nameLines.length, roomLines.length) * 11 + noteLines.length * 10 + 8;
    if (y - height < MARGIN + 60) {
      footer();
      header();
    }
    const top = y;
    nameLines.forEach((l, i) => page.drawText(l, { x: cols[0].x, y: top - i * 11, size: 9, font }));
    roomLines.forEach((l, i) => page.drawText(l, { x: cols[1].x, y: top - i * 11, size: 9, font }));
    page.drawText(t(FREQUENCIES[r.frequency]), { x: cols[2].x, y: top, size: 9, font });
    [r.due, r.done, r.partial, r.not_possible].forEach((n, i) => {
      const c = cols[3 + i];
      const s = String(n);
      page.drawText(s, { x: c.x + c.w - font.widthOfTextAtSize(s, 9), y: top, size: 9, font });
    });
    y = top - Math.max(nameLines.length, roomLines.length) * 11;
    noteLines.forEach((l) => {
      page.drawText(l, { x: MARGIN + 10, y, size: 8, font, color: GREY });
      y -= 10;
    });
    y -= 2;
    page.drawLine({ start: { x: MARGIN, y: y + 6 }, end: { x: A4[0] - MARGIN, y: y + 6 }, thickness: 0.4, color: LINE });
    y -= 6;
  }

  if (y < MARGIN + 150) {
    footer();
    header();
  }
  y -= 6;
  const quote = fulfilment(due, done, partial);
  const summary = [
    `Fällige Leistungen: ${due}`,
    `Erledigt: ${done} · teilweise: ${partial} · nicht möglich: ${missing} · ohne Nachweis: ${Math.max(0, due - done - partial - missing)}`,
    `Erfüllungsgrad: ${quote === null ? "–" : `${quote} %`}`,
  ];
  page.drawText("Zusammenfassung", { x: MARGIN, y, size: 11, font: bold, color: NAVY });
  y -= 16;
  for (const s of summary) {
    page.drawText(t(s), { x: MARGIN, y, size: 10, font });
    y -= 14;
  }
  y -= 40;
  for (const [i, label] of ["Datum, Unterschrift Dienstleister", "Datum, Unterschrift Kunde"].entries()) {
    const x = MARGIN + i * (contentWidth / 2 + 10);
    page.drawLine({ start: { x, y }, end: { x: x + contentWidth / 2 - 10, y }, thickness: 0.6, color: GREY });
    page.drawText(label, { x, y: y - 12, size: 8, font, color: GREY });
  }
  footer();
  return doc.save();
}
