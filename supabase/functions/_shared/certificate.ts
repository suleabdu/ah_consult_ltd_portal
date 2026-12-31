// The certificate of completion, drawn like the approved design (portrait A4, V20.31). Measurements are taken from the design at 1240 x 1754.
import { PDFDocument, rgb } from "npm:pdf-lib@1.17.1";
import { brandFonts, bytesOf, drawMark, drawQr, drawSignature, drawSpaced, plain, type Signature, SLOGAN, spacedWidth } from "./brand.ts";
import { DISPLAY, OPEN_ITALIC, OPEN_REGULAR, PAPER, SCRIPT } from "./certificate-assets.ts";

export type CertificateSettings = { display_name: string; heading: string; intro: string; body_text: string; signatory_title: string; show_seal: boolean; show_partner: boolean; seal_image: string | null; partner_image: string | null };
export type CertificateData = { name: string; body: string; grade: string; slogan?: string; signature: Signature; verifyUrl: string; sample?: boolean; logo?: { bytes: ArrayBuffer; mime: string } | null; title: string };

const W = 595.28, H = 841.89, K = W / 1240, CENTRE = 733 * K;
const BLACK = rgb(0.03, 0.03, 0.03), ROSE = rgb(0.753, 0.576, 0.431);

// Lines of letter-spaced text no wider than max.
// deno-lint-ignore no-explicit-any
function lines(text: string, font: any, size: number, gap: number, max: number): string[] {
  const out: string[] = []; let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && spacedWidth(font, next, size, gap) > max) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export async function drawCertificate(pdf: PDFDocument, settings: CertificateSettings, data: CertificateData) {
  const { display, slogan } = await brandFonts(pdf), page = pdf.addPage([W, H]);
  const [regular, italic, script, grade, paper] = await Promise.all([OPEN_REGULAR, OPEN_ITALIC, SCRIPT, DISPLAY].map((f) => pdf.embedFont(bytesOf(f), { subset: false }) as Promise<unknown>).concat([pdf.embedJpg(bytesOf(PAPER))]) as Promise<any>[]);
  const Y = (px: number) => H - px * K;
  // deno-lint-ignore no-explicit-any
  const centred = (text: string, px: number, size: number, font: any, gap: number, color = BLACK, max = 780, shadow = false) => {
    const wide = spacedWidth(font, text, size, gap), fit = Math.min(1, max * K / wide); size *= fit; gap *= fit;
    const x = CENTRE - spacedWidth(font, text, size, gap) / 2;
    if (shadow) drawSpaced(page, text, { x: x + 2.2, y: Y(px) - 2.4, size, font, color: BLACK, gap, opacity: 0.2 });
    drawSpaced(page, text, { x, y: Y(px), size, font, color, gap });
    return { x, width: wide * fit };
  };
  // The word down the side is part of the paper picture: a JPEG goes in as it is, while a PNG has to be unpacked, which costs a server function its time.
  page.drawImage(paper, { x: 0, y: 0, width: W, height: H });
  drawQr(page, data.verifyUrl, 51 * K, Y(203), 157 * K);
  if (data.logo) {
    const logo = data.logo.mime === "image/png" ? await pdf.embedPng(data.logo.bytes) : await pdf.embedJpg(data.logo.bytes), k = Math.min(250 * K / logo.width, 190 * K / logo.height);
    page.drawImage(logo, { x: CENTRE - logo.width * k / 2, y: Y(395), width: logo.width * k, height: logo.height * k });
  } else drawMark(page, CENTRE - 85 * K, Y(222), 170 * K);
  centred(plain(settings.display_name).toUpperCase(), 440, 20.5, display, 2.5, ROSE, 620);
  centred(plain(data.slogan || SLOGAN), 472, 12.3, slogan, 1.15, BLACK, 620);

  const heading = plain(settings.heading).toUpperCase(), cut = heading.search(/\sOF\s/);
  const parts = cut > 0 ? [heading.slice(0, cut), heading.slice(cut + 1)] : lines(heading, display, 30, 4, 640 * K).slice(0, 2);
  parts.forEach((part, i) => centred(part, 640 + i * 80 + (parts.length === 1 ? 40 : 0), 30, display, 4, BLACK, 720, true));

  centred(plain(settings.intro), 823, 11.4, italic, 1.35);
  const name = plain(data.name);
  let size = 45; while (size > 18 && script.widthOfTextAtSize(name, size) > 830 * K) size -= 0.5;
  page.drawLine({ start: { x: 450 * K, y: Y(934) }, end: { x: 1036 * K, y: Y(934) }, thickness: 0.7, color: BLACK });
  page.drawText(name, { x: CENTRE - script.widthOfTextAtSize(name, size) / 2, y: Y(926), size, font: script, color: BLACK });

  let bodySize = 13.6, gap = 1.75, body = lines(plain(data.body), italic, bodySize, gap, 690 * K);
  while (body.length * bodySize * 1.32 > 186 * K && bodySize > 7) { bodySize -= 0.4; gap = bodySize * 0.128; body = lines(plain(data.body), italic, bodySize, gap, 720 * K); }
  body.forEach((line, i) => centred(line, 1007 + i * bodySize * 1.32 / K, bodySize, italic, gap));
  if (data.grade) {
    const g = centred(plain(data.grade).toUpperCase(), 1194, 16, grade, 2.6, BLACK, 600);
    page.drawLine({ start: { x: g.x, y: Y(1199) }, end: { x: g.x + g.width, y: Y(1199) }, thickness: 1.3, color: BLACK });
  }

  await drawSignature(pdf, page, data.signature, 590 * K, Y(1322), 278 * K, 92 * K);
  page.drawLine({ start: { x: 590 * K, y: Y(1324) }, end: { x: 868 * K, y: Y(1324) }, thickness: 0.7, color: BLACK });
  centred(plain(data.signature?.name || "Name of coordinator").toUpperCase(), 1353, 10.6, regular, 1.15, BLACK, 520);
  centred(plain(settings.signatory_title), 1376, 10.6, italic, 1.15, BLACK, 520);

  // The seal and the partner logo belong to other organisations: the pictures are kept in the settings, not in the code.
  const picture = async (image: string | null, top: number, height: number, width: number) => {
    if (!image) return;
    try { const p = await pdf.embedPng(bytesOf(image.split(",")[1] || "")), k = Math.min(width * K / p.width, height * K / p.height); page.drawImage(p, { x: CENTRE + 4 * K - p.width * k / 2, y: Y(top + height) + (height * K - p.height * k) / 2, width: p.width * k, height: p.height * k }); } catch { /* left out */ }
  };
  if (settings.show_seal) await picture(settings.seal_image, 1425, 222, 300);
  if (settings.show_partner) await picture(settings.partner_image, 1660, 48, 290);
  if (data.sample) centred("SAMPLE - NOT A CERTIFICATE", 60, 13, regular, 2, rgb(0.72, 0.11, 0.11));
  pdf.setTitle(data.title);
}
