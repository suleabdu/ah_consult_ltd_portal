// The AH Consult brand on official PDFs (V20.31): colours, logo, lettering, QR code and signatures.
import { PDFDocument, rgb, setCharacterSpacing } from "npm:pdf-lib@1.17.1";
import fontkit from "npm:@pdf-lib/fontkit@1.1.1";
import qrcode from "npm:qrcode-generator@1.4.4";
import { CRIMSON_BOLD, CRIMSON_ITALIC } from "./brand-fonts.ts";

export const NAVY = rgb(0.082, 0.122, 0.157), BRONZE = rgb(0.698, 0.455, 0.035), BRONZE_TEXT = rgb(0.58, 0.373, 0.031);
export const SLOGAN = "A center for expert-driven solutions.";
export type Signature = { name: string; title: string; image: string; signed_at?: string | null } | null;

// Accents are taken off letters the standard fonts cannot print; curly quotes and dashes become plain ones.
export const plain = (v: unknown) => String(v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-");
export const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// The logo, 297 units wide and high: the ring, the navy A and its bronze stroke (frontend/assets/brand/mark.svg).
export const MARK_SIZE = 297;
const LETTER = "M76.4 33.4 119.9 139.1H93.9L76.6 97 32.1 205.7Q29.6 211.6 23.6 211.6H1.5Q5 209.6 6.6 205.7ZM81.9 163.5H129.8L147.6 207.2Q149 210.2 151.6 211.6H130Q123.6 211.6 121 205.5L115.7 192.1 113.5 187.5H70.8Q67.6 187.6 65.1 189.6L73.7 168.5Q75.8 163.6 81.9 163.5Z";
const STROKE = "M87.4 0.9H109Q115.4 0.9 117.9 7L199.3 205.5Q200.9 209.6 204 211.6H182.6Q176.4 211.6 174 205.6L91.8 5.7Q90.4 2 87.4 0.9Z";
const ringPoint = (deg: number) => `${(96.5 + 145 * Math.cos(deg * Math.PI / 180)).toFixed(2)} ${(118 + 145 * Math.sin(deg * Math.PI / 180)).toFixed(2)}`;
// deno-lint-ignore no-explicit-any
export function drawMark(page: any, x: number, top: number, size: number, opacity = 1) {
  const scale = size / MARK_SIZE, at = { x: x + 52 * scale, y: top - 31 * scale, scale };
  // The ring grows lighter towards its open ends.
  for (const [from, to, color] of [[122, 180, 0.42], [180, 360, 0], [360, 420, 0.42]] as [number, number, number][]) {
    page.drawSvgPath(`M${ringPoint(from)}A145 145 0 0 1 ${ringPoint(to)}`, { ...at, borderColor: rgb(0.80 + 0.1 * color, 0.60 + 0.35 * color, 0.33 + 0.6 * color), borderWidth: 6.5, borderOpacity: opacity });
  }
  page.drawSvgPath(LETTER, { ...at, color: NAVY, opacity }); page.drawSvgPath(STROKE, { ...at, color: BRONZE, opacity });
}

export async function brandFonts(pdf: PDFDocument) {
  // Whole fonts are embedded (the files hold only Latin letters): shrinking them needs Math.LN2, which reads 0 in the Supabase edge runtime (v1.77.1).
  pdf.registerFontkit(fontkit);
  const [display, slogan] = await Promise.all([pdf.embedFont(bytesOf(CRIMSON_BOLD), { subset: false }), pdf.embedFont(bytesOf(CRIMSON_ITALIC), { subset: false })]);
  return { display, slogan };
}

// Letter-spaced text, as in the logo.
// deno-lint-ignore no-explicit-any
export const spacedWidth = (font: any, text: string, size: number, gap: number) => font.widthOfTextAtSize(text, size) + gap * Math.max(0, text.length - 1);
// deno-lint-ignore no-explicit-any
export function drawSpaced(page: any, text: string, opts: { x: number; y: number; size: number; font: any; color: any; gap: number; opacity?: number }) {
  page.pushOperators(setCharacterSpacing(opts.gap)); page.drawText(text, opts); page.pushOperators(setCharacterSpacing(0));
}

// deno-lint-ignore no-explicit-any
export function drawQr(page: any, value: string, x: number, y: number, size: number) {
  const code = qrcode(0, "M"); code.addData(value); code.make();
  const n = code.getModuleCount(), unit = size / (n + 4);
  page.drawRectangle({ x, y, width: size, height: size, color: rgb(1, 1, 1) });
  for (let r = 0; r < n; r++) for (let c = 0; c < n;) { // neighbouring squares are drawn as one bar
    if (!code.isDark(r, c)) { c++; continue; }
    let to = c; while (to < n && code.isDark(r, to)) to++;
    page.drawRectangle({ x: x + (c + 2) * unit, y: y + size - (r + 3) * unit, width: (to - c) * unit, height: unit * 1.02, color: NAVY });
    c = to;
  }
}

// The picture of a signature, fitted above a line. A damaged picture leaves the space empty.
// deno-lint-ignore no-explicit-any
export async function drawSignature(pdf: PDFDocument, page: any, signature: Signature, x: number, lineY: number, width: number, height: number) {
  if (!signature?.image) return;
  try {
    const picture = await pdf.embedPng(bytesOf(signature.image.split(",")[1] || "")), k = Math.min(width / picture.width, height / picture.height);
    page.drawImage(picture, { x: x + (width - picture.width * k) / 2, y: lineY + 1, width: picture.width * k, height: picture.height * k });
  } catch { /* the name below the line still shows who approved it */ }
}
