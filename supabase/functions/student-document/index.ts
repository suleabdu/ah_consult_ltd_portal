import { PDFDocument, StandardFonts, degrees, rgb } from "npm:pdf-lib@1.17.1";
import { admin, corsHeaders, json, safe, userFrom } from "../_shared/lib.ts";
import { brandFonts, BRONZE_TEXT, drawMark, drawQr, drawSignature, drawSpaced, NAVY, plain, type Signature, SLOGAN, spacedWidth } from "../_shared/brand.ts";
import { type CertificateSettings, drawCertificate } from "../_shared/certificate.ts";

// Accent colour chosen by the super administrator in Document Designer (migration 077).
const ACCENT_RGB: Record<string, ReturnType<typeof rgb>> = {
  brand_orange: BRONZE_TEXT, navy: rgb(0.12, 0.23, 0.54), emerald: rgb(0.02, 0.47, 0.34),
  burgundy: rgb(0.53, 0.07, 0.22), charcoal: rgb(0.22, 0.25, 0.32), royal_blue: rgb(0.11, 0.31, 0.85),
};
let ORANGE = ACCENT_RGB.brand_orange;
// The letterhead name (AH Student Hub unless an administrator changes it), in the lettering and bronze of the logo in every design and accent colour.
const letterheadName = (identity: { letterhead_name?: string }) => textSafe(identity.letterhead_name || "AH Student Hub").trim().slice(0, 40) || "AH Student Hub";
type BrandFonts = Awaited<ReturnType<typeof brandFonts>> | null;
const INK = NAVY;
// Dark enough to stay clear on an ordinary office printer.
const MUTED = rgb(0.22, 0.25, 0.32);
const LINE = rgb(0.88, 0.89, 0.91);
const PAPER = rgb(0.98, 0.98, 0.98);
const escFile = (v: unknown) => String(v ?? "document").normalize("NFKD").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "document";
// pdf-lib's standard fonts support WinAnsi. Convert unsupported glyphs rather than failing a document request.
const textSafe = (v: unknown) => plain(v ?? "-").replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim() || "-";
const money = (v: unknown) => `NGN ${Number(v || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (v: unknown) => v ? new Date(String(v)).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }) : "-";
const stripDocumentSubject = (value: unknown): string => String(value ?? "")
  .split(/\r?\n/)
  .filter(line => !/^\s*subject\s*[:：-]\s*\S/i.test(line))
  .join("\n").replace(/^\s*\n+/, "").trim();

type Draw = {
  pdf: PDFDocument; page: any; regular: any; bold: any; y: number; width: number; height: number; floor: number;
  newPage: () => void; ensure: (height: number) => void; wrap: (text: string, size: number, font?: any, maxWidth?: number) => string[];
  write: (text: string, size?: number, opts?: { bold?: boolean; color?: any; x?: number; maxWidth?: number; leading?: number; align?: "left" | "center" | "right" }) => void;
  heading: (text: string) => void; rule: () => void;
  row: (label: string, value: unknown, compact?: boolean) => void; paragraph: (text: string, size?: number) => void;
  footer: (name: string, id: string, website: string, custom?: string) => void;
};

type InstitutionIdentity = {
  letterhead_name?: string; organisation_name: string; registration_no?: string; organisation_tagline: string; postal_address: string;
  programme_name?: string; phone: string; email: string; website: string; header_alignment: "left" | "center";
  stationery_style?: "native" | "ah_consult_diagonal" | "classic_frame" | "modern_band" | "executive_sidebar" | "minimal_corner";
  accent_color?: string; show_watermark?: boolean; watermark_size?: number; watermark_opacity?: number; contact_size?: number; registration_align?: string; contact_align?: string; contact_layout?: string; contact_hidden?: string[];
  revision: number; logo_path?: string | null; logo_mime?: string | null; watermark_path?: string | null; watermark_mime?: string | null;
};
function makeDraw(pdf: PDFDocument, regular: any, bold: any, identity: InstitutionIdentity, logo: any = null, brand: BrandFonts = null, ownMark: any = null): Draw {
  const width = 595.28, height = 841.89, margin = 52;
  const contentWidth = width - margin * 2;
  const bottomSafe = 3 * 72 / 25.4; // physical edge only; footer remains above the print-safe zone
  const footerBaseline = Math.max(20, bottomSafe + 12);
  const contentFloor = footerBaseline + 69;
  let page = pdf.addPage([width, height]);
  let y = height - 150;
  // AH Consult's approved stationery is intentionally vector-native: it scales
  // cleanly, remains accessible to the renderer, and does not turn a full-page
  // scanned letterhead into an ungoverned document background.
  ORANGE = ACCENT_RGB[identity.accent_color || "brand_orange"] || ACCENT_RGB.brand_orange;
  const design = identity.stationery_style || "ah_consult_diagonal";
  const useAhConsultStationery = design === "ah_consult_diagonal";
  const drawWatermark = (target: any) => {
    if (identity.show_watermark === false || design === "native") return;
    // Size (part of the page width) and strength as chosen in Settings > Documents. It stays in the middle of the page.
    const side = width * Math.min(100, Math.max(10, Number(identity.watermark_size) || 30)) / 100, strength = Math.min(25, Math.max(1, Number(identity.watermark_opacity) || 5)) / 100;
    // A picture of its own, or else the logo.
    const picture = ownMark || logo;
    if (picture) {
      const ratio = Math.min(side / picture.width, side / picture.height);
      const w = picture.width * ratio, h = picture.height * ratio;
      target.drawImage(picture, { x: (width - w) / 2, y: (height - h) / 2 - 22, width: w, height: h, opacity: strength });
    } else {
      drawMark(target, (width - side) / 2, height / 2 - 22 + side / 2, side, strength);
    }
  };
  const drawStationery = (target: any) => {
    // Alternative vector-native designs. None enters the logo or content-safe areas.
    if (design === "classic_frame") {
      target.drawRectangle({ x: 16, y: 16, width: width - 32, height: height - 32, borderColor: ORANGE, borderWidth: 1.6 });
      target.drawRectangle({ x: 21, y: 21, width: width - 42, height: height - 42, borderColor: INK, borderWidth: 0.5 });
      drawWatermark(target); return;
    }
    if (design === "modern_band") {
      target.drawRectangle({ x: 0, y: height - 12, width, height: 12, color: ORANGE });
      target.drawRectangle({ x: 0, y: height - 15, width, height: 3, color: INK });
      target.drawRectangle({ x: 0, y: 0, width, height: 7, color: ORANGE });
      drawWatermark(target); return;
    }
    if (design === "executive_sidebar") {
      target.drawRectangle({ x: 0, y: 0, width: 14, height, color: ORANGE });
      target.drawRectangle({ x: 14, y: 0, width: 3, height, color: INK });
      drawWatermark(target); return;
    }
    if (design === "minimal_corner") {
      target.drawSvgPath("M 0 0 L 96 0 L 96 96 Z", { x: width - 96, y: height, color: ORANGE });
      target.drawSvgPath("M 0 0 L 0 -60 L 60 0 Z", { x: 0, y: 0, color: INK, opacity: 0.9 });
      drawWatermark(target); return;
    }
    if (!useAhConsultStationery) return;
    // The two restrained diagonal bands echo the approved stationery without
    // entering the logo or content-safe areas. Lines are clipped by the A4 page.
    target.drawLine({ start: { x: width - 176, y: height + 6 }, end: { x: width + 8, y: height - 86 }, thickness: 19, color: INK });
    target.drawLine({ start: { x: width - 137, y: height + 6 }, end: { x: width + 8, y: height - 66 }, thickness: 9, color: ORANGE });
    target.drawLine({ start: { x: -8, y: 16 }, end: { x: 139, y: -57 }, thickness: 17, color: INK });
    target.drawLine({ start: { x: -8, y: -4 }, end: { x: 115, y: -65 }, thickness: 8, color: ORANGE });
    // A deliberately faint watermark sits beneath document content. It carries
    // no data, so it never obscures grades, amounts, or issued-document text.
    drawWatermark(target);
  };

  // The masthead is vector text, a small optional logo, and a rule — never an A4 background image.
  // Address, telephone, email and website: the size chosen in Settings > Documents, in points. The footer is a little smaller, so its single lines still fit.
  const contactSize = Math.min(10, Math.max(6, Number(identity.contact_size) || 7)), footSize = Math.min(7, Math.max(5.5, contactSize * 0.9));
  // What the administrator chose to leave out, and where the company number and contact details stand (auto = with the logo and name).
  const shown = (key: "registration_no" | "organisation_tagline" | "postal_address" | "phone" | "email" | "website") => (identity.contact_hidden || []).includes(key) ? "" : textSafe(identity[key] || "").trim();
  const bareSite = (value: string) => value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  // It is drawn on EVERY page. No user-set letterhead margin is required.
  const drawMasthead = (target: any): number => {
    drawStationery(target);
    const centered = identity.header_alignment === "center";
    const tagline = (identity.contact_hidden || []).includes("organisation_tagline") ? "" : textSafe(identity.organisation_tagline || SLOGAN).slice(0, 130);
    // The company number stands alone under the name; the slogan follows on its own line.
    const companyNumber = shown('registration_no').slice(0, 60);
    // Or in its own place at the top of the page, clear of the corner marks; the letterhead then starts a little lower.
    const place = companyNumber && /^top_(left|center|right)$/.exec(identity.registration_align || '')?.[1], registration = place ? '' : companyNumber;
    const top = height - (place ? 56 : 42);
    if (place) {
      const edge = Math.max(margin, useAhConsultStationery ? 142 : design === 'minimal_corner' ? 86 : 0), room = place === 'center' ? width - 2 * edge : width - margin - edge;
      const size = Math.min(8.5, 8.5 * room / bold.widthOfTextAtSize(companyNumber, 8.5)), long = bold.widthOfTextAtSize(companyNumber, size);
      target.drawText(companyNumber, { x: place === 'left' ? margin : place === 'center' ? (width - long) / 2 : width - edge - long, y: height - 34, size, font: bold, color: MUTED });
    }
    const address = shown('postal_address').slice(0, 170);
    const reach = [shown('phone'),shown('email'),bareSite(shown('website'))].filter(Boolean);
    const details = [address,...(identity.contact_layout==='separate'?reach:[reach.join('  |  ')])].filter(Boolean);
    const side = ['left','center','right'].includes(identity.contact_align||'')?identity.contact_align!:centered?'center':'left';
    // On another side than the name, the company number goes with the contact details instead of standing alone.
    const apart = side!==(centered?'center':'left');
    const logoSize = 54;
    const drawLogo = (x: number, y0: number) => {
      if (logo) {
        const ratio = Math.min(logoSize / logo.width, logoSize / logo.height);
        const w=logo.width*ratio,h=logo.height*ratio;
        target.drawImage(logo,{x:x+(logoSize-w)/2,y:y0+(logoSize-h)/2,width:w,height:h});
      } else {
        drawMark(target,x,y0+logoSize,logoSize);
      }
    };
    // Wrap official addresses instead of silently cropping them. The native header
    // grows to fit; content starts below the resulting rule on each page.
    const intoLines = (value:string,size:number,font:any,maxWidth:number): string[] => {
      if(!value||value==='-')return [];
      const lines:string[]=[];let line='';
      for(const raw of value.split(/\s+/).filter(Boolean)){
        let rest=raw;
        while(rest){
          let word=rest,cut=word.length;
          while(cut>1&&font.widthOfTextAtSize(word.slice(0,cut),size)>maxWidth)cut--;
          word=rest.slice(0,cut);rest=rest.slice(cut);
          const candidate=line?`${line} ${word}`:word;
          if(line&&font.widthOfTextAtSize(candidate,size)>maxWidth){lines.push(line);line=word;}
          else line=candidate;
          if(rest&&line){lines.push(line);line='';}
        }
      }
      if(line)lines.push(line);
      return lines;
    };
    const drawGroup = (value:string,baseline:number,size:number,font:any,color:any,x:number,available:number,at:string,leading:number):number => {
      const lines=intoLines(value,size,font,available);
      for(const line of lines){
        const spare=available-font.widthOfTextAtSize(line,size),xx=at==='center'?x+spare/2:at==='right'?x+spare:x;
        target.drawText(line,{x:xx,y:baseline,size,font,color});baseline-=leading;
      }
      return baseline;
    };
    // Capitals spaced as in the logo; a long name is made smaller to fit.
    const wordmark = (baseline:number,size:number,x:number,available:number,center:boolean):number => {
      const word=letterheadName(identity).toUpperCase(),font=brand?.display||bold;
      size=Math.max(9,Math.min(size,size*available/spacedWidth(font,word,size,size*0.07)));
      const total=spacedWidth(font,word,size,size*0.07);
      drawSpaced(target,word,{x:center?x+(available-total)/2:x,y:baseline,size,font,color:BRONZE_TEXT,gap:size*0.07});
      return baseline-16;
    };
    const sloganFont=brand?.slogan||regular,sloganSize=brand?11.5:8.5;
    if(centered){
      drawLogo((width-logoSize)/2,top-44);
      let cursor=top-63;
      cursor=wordmark(cursor,20,margin,contentWidth,true);
      if(!apart)cursor=drawGroup(registration,cursor,8.5,bold,MUTED,margin,contentWidth,side,14);
      cursor=drawGroup(tagline,cursor,sloganSize,sloganFont,INK,margin,contentWidth,'center',13);
      if(apart)cursor=drawGroup(registration,cursor-2,8.5,bold,MUTED,margin,contentWidth,side,13);
      cursor-=contactSize-7; // larger letters need more room under the slogan
      for(const line of details)cursor=drawGroup(line,cursor,contactSize,regular,MUTED,margin,contentWidth,side,contactSize+3);
      const ruleY=Math.min(top-84,cursor-6);
      target.drawLine({start:{x:margin,y:ruleY},end:{x:width-margin,y:ruleY},thickness:1.7,color:ORANGE});
      return ruleY-20;
    }
    drawLogo(margin,top-49);
    const x=margin+67,available=contentWidth-67;
    let cursor=top-8;
    cursor=wordmark(cursor,21,x,available-60,false); // a long name stays clear of the corner bands
    if(!apart)cursor=drawGroup(registration,cursor,8.5,bold,MUTED,x,available,side,14);
    cursor=drawGroup(tagline,cursor,sloganSize,sloganFont,INK,x,available,'left',13);
    if(apart)cursor=drawGroup(registration,cursor-2,8.5,bold,MUTED,x,available,side,13);
    cursor-=contactSize-7;
    for(const line of details)cursor=drawGroup(line,cursor,contactSize,regular,MUTED,x,available,side,contactSize+3);
    const ruleY=Math.min(top-68,cursor-7);
    target.drawLine({start:{x:margin,y:ruleY},end:{x:width-margin,y:ruleY},thickness:1.7,color:ORANGE});
    return ruleY-23;
  };
  y = drawMasthead(page);

  // Standard PDF fonts do not wrap by themselves. Split long tokens so applicant
  // names / references cannot escape the printable column.
  const wrap = (value: string, size: number, font: any = regular, maxWidth = contentWidth): string[] => {
    const lines: string[] = [];
    let line = "";
    for (const original of textSafe(value).split(/\s+/)) {
      let pending = original;
      while (pending) {
        let word = pending;
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let cut = 1;
          while (cut < pending.length && font.widthOfTextAtSize(pending.slice(0, cut + 1), size) <= maxWidth) cut++;
          word = pending.slice(0, cut);
        }
        const candidate = line ? `${line} ${word}` : word;
        if (line && font.widthOfTextAtSize(candidate, size) > maxWidth) {
          lines.push(line);
          line = word;
        } else line = candidate;
        pending = pending.slice(word.length);
        if (pending && line) { lines.push(line); line = ""; }
      }
    }
    if (line) lines.push(line);
    return lines;
  };
  const rightText = (target: any, value: string, baseline: number, size: number, font: any = regular, color: any = MUTED) => {
    const safe = wrap(textSafe(value), size, font, contentWidth)[0] || "-";
    const x = width - margin - font.widthOfTextAtSize(safe, size);
    target.drawText(safe, { x, y: baseline, size, font, color });
  };
  const draw: Draw = {
    pdf, page, regular, bold, get y() { return y; }, set y(value: number) { y = value; }, width, height, floor: contentFloor,
    newPage() {
      page = pdf.addPage([width, height]);
      y = drawMasthead(page);
      draw.page = page; draw.y = y;
    },
    ensure(h) { if (y - h < contentFloor) draw.newPage(); },
    wrap,
    write(value, size = 11, opts = {}) {
      const font = opts.bold ? bold : regular;
      const x = opts.x ?? margin, maxWidth = opts.maxWidth ?? contentWidth;
      const leading = opts.leading ?? size * 1.45;
      const lines = draw.wrap(value, size, font, maxWidth);
      for (const line of lines) {
        draw.ensure(leading + 2);
        const lineWidth = font.widthOfTextAtSize(line, size);
        const lineX = opts.align === "center" ? (width - lineWidth) / 2
          : opts.align === "right" ? width - margin - lineWidth : x;
        page.drawText(line, { x: lineX, y, size, font, color: opts.color ?? INK });
        y -= leading;
      }
      draw.y = y;
    },
    heading(value) {
      y -= 2;
      draw.write(textSafe(value).toUpperCase(), 18, { bold: true, align: "center", leading: 24 });
      y -= 9; draw.y = y;
    },
    rule() { draw.ensure(24); page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 2.4, color: ORANGE }); y -= 22; draw.y = y; },
    row(label, value, compact = false) {
      // Receipts have a one-page A4 requirement. Their verified payment rows
      // use reduced vertical padding to fit beneath a tall company masthead;
      // academic transcripts retain the more spacious table style.
      const left = margin + 12, totalW = contentWidth - 24, rightX = left + 142, rightW = totalW - 142;
      const labelSize = compact ? 8.25 : 9, valueSize = compact ? 9.25 : 10.5;
      const lineHeight = compact ? 10 : 14, inset = compact ? 8 : 12;
      const labelLines = draw.wrap(textSafe(label), labelSize, bold, 130);
      const valLines = draw.wrap(textSafe(value), valueSize, regular, rightW);
      const rh = compact ? Math.max(19, Math.max(labelLines.length, valLines.length) * lineHeight + 7)
        : Math.max(30, Math.max(labelLines.length, valLines.length) * 14 + 14);
      draw.ensure(rh + 2);
      page.drawRectangle({ x: margin, y: y - rh + 6, width: contentWidth, height: rh, color: INK, opacity: 0.022 });
      labelLines.forEach((line, i) => page.drawText(line, { x: left, y: y - inset - i * lineHeight, size: labelSize, font: bold, color: MUTED }));
      valLines.forEach((line, i) => page.drawText(line, { x: rightX, y: y - inset - i * lineHeight, size: valueSize, font: regular, color: INK }));
      y -= rh; page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.5, color: LINE }); y -= 2; draw.y = y;
    },
    paragraph(value, size = 11) {
      const leading = size * 1.55;
      // Preserve editor-authored paragraph boundaries, rather than flattening
      // line breaks into one block. Only intermediate lines are justified.
      const paragraphs = String(value ?? "").split(/\r?\n+/).filter(s => s.trim());
      for (const part of paragraphs) {
        const lines = draw.wrap(part, size, regular, contentWidth);
        for (let i = 0; i < lines.length; i++) {
          draw.ensure(leading + 2);
          const line = lines[i], words = line.split(" ");
          const natural = regular.widthOfTextAtSize(line, size);
          const gap = words.length > 1 ? (contentWidth - natural) / (words.length - 1) : 0;
          // Avoid very wide rivers on short/near-final lines.
          const justify = i < lines.length - 1 && words.length >= 4 && gap >= 0 && gap <= size * 0.85;
          if (justify) {
            let wordX = margin;
            for (const word of words) {
              page.drawText(word, { x: wordX, y, size, font: regular, color: INK });
              wordX += regular.widthOfTextAtSize(word, size) + regular.widthOfTextAtSize(" ", size) + gap;
            }
          } else page.drawText(line, { x: margin, y, size, font: regular, color: INK });
          y -= leading;
        }
        y -= 7;
      }
      draw.y = y;
    },
    footer(name, id, website, custom = "") {
      // Native footer is drawn on every page; no uploaded stationery or background overlays.
      const footId = textSafe(id);
      const docName = textSafe(name);
      const web = (identity.contact_hidden || []).includes("website") ? "" : textSafe(website);
      for (const target of pdf.getPages()) {
        const ruleY = footerBaseline + 55;
        target.drawLine({ start: { x: margin, y: ruleY }, end: { x: width - margin, y: ruleY }, thickness: 0.5, color: LINE });
        if (useAhConsultStationery) {
          // The source stationery's lower contact block, rebuilt from approved
          // identity fields rather than hard-coded or image-baked contact data.
          const address = shown("postal_address");
          const contacts = [shown("phone"), shown("email")].filter(Boolean).join("  |  ");
          const leftWidth = 264, rightWidth = 205;
          const leftText = (value: string, baseline: number, size: number) => {
            const line = draw.wrap(value, size, regular, leftWidth)[0];
            if (line) target.drawText(line, { x: margin, y: baseline, size, font: regular, color: MUTED });
          };
          const rightFooter = (value: string, baseline: number, size: number, font: any = regular, room = rightWidth) => {
            const line = draw.wrap(value, size, font, room)[0] || "-";
            target.drawText(line, { x: width - margin - font.widthOfTextAtSize(line, size), y: baseline, size, font, color: MUTED });
          };
          if (address) leftText(address, footerBaseline + 43, footSize);
          if (contacts) leftText(contacts, footerBaseline + 31, footSize);
          const customLine = String(custom || "").trim();
          if (customLine) rightFooter(customLine, footerBaseline + 43, 7.2);
          if (web) rightFooter(web, footerBaseline + 30, footSize);
          rightFooter(`${docName}  |  Document ID: ${footId}`, footerBaseline + 18, 7, regular, contentWidth); // the whole ID: it is needed to check the document
          continue;
        }
        if (custom.trim()) {
          const lines = draw.wrap(custom, 7.5, regular, contentWidth);
          // Two restrained lines for the administrator-authored contact text.
          for (const [i, line] of lines.slice(0, 2).entries()) {
            const last = i === 1 && lines.length > 2;
            const fitted = last ? `${line.slice(0, Math.max(0, line.length - 4))} ...` : line;
            rightText(target, fitted, footerBaseline + 43 - i * 10, 7.5);
          }
        }
        rightText(target, `${docName}  |  Document ID: ${footId}`, footerBaseline + 9, 7.5);
      }
    }
  };
  return draw;
}

// "Revit Beginner": the course with its level, unless the name already says it.
const courseTitle = (c: any): string => { const n = String(c.name || c.course_code || ""), l = String(c.category || ""); return l && !n.toLowerCase().includes(l.toLowerCase()) ? `${n} ${l}` : n; };
type Band = { name: string; min: number; pass: boolean; letter?: string };
const STANDARD_BANDS: Band[] = [{ name: "Distinction", min: 70, pass: true }, { name: "Credit", min: 60, pass: true }, { name: "Pass", min: 50, pass: true }, { name: "Fail", min: 0, pass: false }];
const bandsOf = (r: any): Band[] => Array.isArray(r.grading_schemes?.bands) && r.grading_schemes.bands.length ? r.grading_schemes.bands : STANDARD_BANDS;
// The whole grade follows the newest rules among the courses, as in the database (my_full_result, verify_document_code).
const newestBands = (rows: any[]): Band[] => bandsOf(rows.reduce((a: any, r: any) => Number(r.scheme_id || 0) > Number(a?.scheme_id || 0) ? r : a, rows[0]) || {});
// The same letters as grading_letter in the database.
const letterOf = (r: any): string => { const all = bandsOf(r), i = all.findIndex((b) => b.name === r.band); return i < 0 ? "-" : all[i].letter || (!all[i].pass && i === all.length - 1 ? "F" : String.fromCharCode(65 + Math.min(i, 25))); };
const birthDate = (v: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : textSafe(v || "-"); };
const score = (v: unknown) => v == null || v === "" ? "-" : String(Math.round(Number(v) * 100) / 100);

async function passportBytes(db: ReturnType<typeof admin>, path: string): Promise<Uint8Array | null> {
  try { const { data } = await db.storage.from("passports").download(path); return data ? new Uint8Array(await data.arrayBuffer()) : null; } catch { return null; }
}
// Who the result belongs to: two columns of details beside the passport photograph.
async function identityBlock(d: Draw, pdf: PDFDocument, fields: [string, string][], photo: Uint8Array | null) {
  const left = 52, top = d.y + 8, w = 82, h = 98, x = d.width - left - w, column = (x - left - 16) / 2;
  d.page.drawRectangle({ x, y: top - h, width: w, height: h, color: PAPER, borderColor: LINE, borderWidth: 1 });
  let picture: any = null;
  try { if (photo) picture = photo[0] === 0x89 ? await pdf.embedPng(photo) : photo[0] === 0xff ? await pdf.embedJpg(photo) : null; } catch { picture = null; }
  if (picture) { const k = Math.min((w - 4) / picture.width, (h - 4) / picture.height); d.page.drawImage(picture, { x: x + (w - picture.width * k) / 2, y: top - h + (h - picture.height * k) / 2, width: picture.width * k, height: picture.height * k }); }
  else ["Passport", "photograph"].forEach((t, i) => d.page.drawText(t, { x: x + (w - d.regular.widthOfTextAtSize(t, 8)) / 2, y: top - h / 2 + 4 - i * 11, size: 8, font: d.regular, color: MUTED }));
  fields.forEach(([label, value], i) => {
    const fx = left + (i % 2) * column, fy = top - 9 - Math.floor(i / 2) * 34;
    d.page.drawText(label.toUpperCase(), { x: fx, y: fy, size: 7, font: d.bold, color: MUTED });
    let size = 10.5; while (size > 7 && d.bold.widthOfTextAtSize(value, size) > column - 10) size -= 0.5;
    d.page.drawText(d.wrap(value, size, d.bold, column - 10)[0] || "-", { x: fx, y: fy - 13, size, font: d.bold, color: INK });
  });
  d.y = top - h - 26;
}
type ResultPart = { name: string; exam: boolean; mark: unknown; max: unknown };
type ResultRow = { course: string; level: string; code: string; parts: ResultPart[]; total: number; grade: string; remark: string };
// The assessments of one result, named as on the result slip. Results marked before V20.35 have the three usual ones.
const resultParts = (r: any): ResultPart[] => {
  const rules = r.grading_model === "attendance_ca_exams_40_30_30" ? r.grading_schemes : null;
  const list: any[] = Array.isArray(rules?.parts) && rules.parts.length ? rules.parts : [{ key: "attendance", label: "Attendance", max: rules?.attendance_max }, { key: "ca", label: "CA", max: rules?.ca_max }, { key: "exams", label: "Exams", max: rules?.exams_max }];
  const test = list.some((p) => String(p.label).toLowerCase() === "test");
  return list.map((p) => ({ name: p.label === "CA" && !test ? "Test" : p.label === "Exams" ? "Exam" : textSafe(p.label), exam: p.key === "exams", mark: ["attendance", "ca", "exams"].includes(p.key) ? r[p.key] : r.extra?.[p.key], max: p.max }));
};
// SN, Course, Code, a column for each assessment, Score, Grade and Remarks, with the total and how the average is reached.
function resultsTable(d: Draw, rows: ResultRow[]) {
  const all = new Map<string, ResultPart>(); rows.forEach((r) => r.parts.forEach((p) => { if (!all.has(p.name.toLowerCase())) all.set(p.name.toLowerCase(), p); }));
  const names = [...all.values()].sort((a, b) => Number(a.exam) - Number(b.exam)).map((p) => p.name), k = names.length, at = 3 + k;
  // Each column gets the room its longest word needs.
  const words = names.map((n) => Math.max(6, ...n.split(" ").map((w) => w.length))), share = (room: number) => words.map((w) => room * w / words.reduce((a, b) => a + b, 0));
  const left = 52, widths = k === 3 ? [24, 112, 52, 58, 42, 42, 44, 38, 79.28] : [22, 104 - (k > 4 ? 14 : 0), 48, ...share(k < 3 ? 142 : k > 4 ? 200 : 172), 40, 36, 491.28 - 250 - (k < 3 ? 142 : k > 4 ? 186 : 172)];
  const own = (r: ResultRow, i: number) => r.parts.find((p) => p.name.toLowerCase() === names[i].toLowerCase());
  const shared = names.map((_, i) => rows.length && own(rows[0], i)?.max != null && rows.every((r) => own(r, i)?.max === own(rows[0], i)?.max) ? own(rows[0], i)?.max : null);
  const heads = ["SN", "Course", "Code", ...names.map((n, i) => shared[i] != null ? `${n}|/${shared[i]}` : `${n}|`), "Score|/100", "Grade", "Remarks"];
  const cell = (i: number) => left + widths.slice(0, i).reduce((a, b) => a + b, 0), middle = (i: number) => i === 0 || (i > 2 && i < at + 2);
  const put = (text: string, i: number, y: number, size: number, font: any, color: any) => {
    let fit = size; while (fit > 5.5 && font.widthOfTextAtSize(text, fit) > widths[i] - 6) fit -= 0.25;
    while (text.length > 3 && font.widthOfTextAtSize(text, fit) > widths[i] - 2) text = text.slice(0, -2) + ".";
    d.page.drawText(text, { x: middle(i) ? cell(i) + (widths[i] - font.widthOfTextAtSize(text, fit)) / 2 : cell(i) + 5, y, size: fit, font, color });
  };
  const total = widths.reduce((a, b) => a + b, 0), white = rgb(1, 1, 1);
  const grid = (y: number, h: number) => {
    d.page.drawRectangle({ x: left, y: y - h, width: total, height: h, borderColor: LINE, borderWidth: 0.7 });
    for (let i = 1; i < widths.length; i++) d.page.drawLine({ start: { x: cell(i), y }, end: { x: cell(i), y: y - h }, thickness: 0.5, color: LINE });
  };
  // A long name takes two lines of the heading.
  const split = (name: string, i: number) => { const w = name.split(" "); if (w.length < 2 || d.bold.widthOfTextAtSize(name, 8.25) <= widths[i] - 6) return [name]; const cut = Math.ceil(w.length / 2); return [w.slice(0, cut).join(" "), w.slice(cut).join(" ")]; };
  const titles = heads.map((t, i) => { const [a, b] = t.split("|"); return { lines: i > 2 && i < at ? split(a, i) : [a], b }; }), tall = titles.some((x) => x.lines.length > 1) ? 38 : 28;
  const header = () => {
    d.page.drawRectangle({ x: left, y: d.y - tall, width: total, height: tall, color: ORANGE });
    titles.forEach(({ lines, b }, i) => { const n = lines.length + (b ? 1 : 0), top = d.y - (tall - n * 10) / 2 - 7.6; lines.forEach((l, j) => put(l, i, top - j * 10, 8.25, d.bold, white)); if (b) put(b, i, top - lines.length * 10, 7.5, d.regular, white); });
    d.y -= tall;
  };
  header();
  rows.forEach((r, n) => {
    const lines = d.wrap(r.course, 8.75, d.bold, widths[1] - 10), h = Math.max(24, lines.length * 10.5 + (r.level ? 10 : 0) + 9), before = d.page;
    d.ensure(h); if (d.page !== before) header();
    const y = d.y, base = y - h / 2 - 3;
    grid(y, h);
    put(String(n + 1), 0, base, 9, d.regular, INK);
    const block = lines.length * 10.5 + (r.level ? 10 : 0);
    lines.forEach((l, i) => d.page.drawText(l, { x: cell(1) + 5, y: y - (h - block) / 2 - 8 - i * 10.5, size: 8.75, font: d.bold, color: INK }));
    if (r.level) d.page.drawText(r.level, { x: cell(1) + 5, y: y - (h - block) / 2 - 8 - lines.length * 10.5 + 0.5, size: 7.5, font: d.regular, color: MUTED });
    put(r.code, 2, base, 8.5, d.regular, INK);
    names.forEach((_, i) => { const p = own(r, i); put(score(p?.mark) + (p?.mark != null && shared[i] == null && p.max != null ? `/${p.max}` : ""), 3 + i, base, 9, d.regular, INK); });
    put(score(r.total), at, base, 9.5, d.bold, INK); put(r.grade, at + 1, base, 9.5, d.bold, INK); put(r.remark, at + 2, base, 8.75, d.regular, INK);
    d.y = y - h;
  });
  d.ensure(56);
  const sum = rows.reduce((n, r) => n + r.total, 0), end = cell(at), y = d.y;
  d.page.drawRectangle({ x: left, y: y - 22, width: total, height: 22, color: INK, opacity: 0.022, borderColor: LINE, borderWidth: 0.7 });
  d.page.drawText("Total score", { x: end - 8 - d.bold.widthOfTextAtSize("Total score", 9), y: y - 14, size: 9, font: d.bold, color: INK });
  put(score(sum), at, y - 14, 9.5, d.bold, INK);
  d.y = y - 38;
  d.write(`Score = ${names.join(" + ")}. Average = ${score(sum)} / ${rows.length} ${rows.length === 1 ? "course" : "courses"} = ${(Math.round(sum / Math.max(1, rows.length) * 10) / 10)}%.`, 9, { color: MUTED });
}
// The end of a document: who signed it, and the code that opens its public check.
async function closing(d: Draw, pdf: PDFDocument, signatures: Signature[], verifyUrl: string, note: string, seal = false) {
  const height = 82, size = 66, left = 52, right = d.width - 52;
  d.ensure(height + 4);
  // On a result the signatures stand in the middle, at the foot of the page, above the closing line.
  const floor = seal ? d.floor : d.y - height;
  drawQr(d.page, verifyUrl, right - size, floor + 13, size);
  const caption = "Scan to check"; d.page.drawText(caption, { x: right - size / 2 - d.regular.widthOfTextAtSize(caption, 7) / 2, y: floor + 5, size: 7, font: d.regular, color: MUTED });
  if (note) d.wrap(note, 9, d.regular, right - left - size - 30).forEach((line, i) => d.page.drawText(line, { x: left, y: floor + 62 - i * 13, size: 9, font: d.regular, color: MUTED }));
  const list = signatures.filter(Boolean).slice(0, 2), across = list.length * 200 - 22;
  let x = seal ? Math.min((d.width - across) / 2, right - size - 16 - across) : left;
  for (const s of list) {
    const width = 178, lineY = floor + 35;
    await drawSignature(pdf, d.page, s, x, lineY, width, 44);
    d.page.drawLine({ start: { x, y: lineY }, end: { x: x + width, y: lineY }, thickness: 0.8, color: INK });
    let size = 10; const name = textSafe(s!.name); while (size > 7 && d.bold.widthOfTextAtSize(name, size) > width) size -= 0.5;
    const middle = (text: string, size: number, font: any) => seal ? x + (width - font.widthOfTextAtSize(text, size)) / 2 : x;
    d.page.drawText(name, { x: middle(name, size, d.bold), y: lineY - 12, size, font: d.bold, color: INK });
    const under = d.wrap([s!.title, s!.signed_at ? `signed ${date(s!.signed_at)}` : ""].filter(Boolean).join(", ") || " ", 8, d.regular, width)[0] || "";
    d.page.drawText(under, { x: middle(under, 8, d.regular), y: lineY - 23, size: 8, font: d.regular, color: MUTED });
    x += width + 22;
  }
  d.y = floor;
}

// The published logo rarely changes, and each upload has its own path: keep the last ones in memory between requests.
const lastPictures=new Map<string,ArrayBuffer>();
async function sha256(bytes:BufferSource):Promise<string>{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function logoBytes(db:ReturnType<typeof admin>,path:string):Promise<ArrayBuffer|null>{
  const had=lastPictures.get(path);if(had)return had;
  const {data,error}=await db.storage.from('institution-document-logos').download(path);
  if(error||!data)return null;
  const bytes=await data.arrayBuffer();if(lastPictures.size>3)lastPictures.clear();lastPictures.set(path,bytes);
  return bytes;
}

// A receipt for test money (migration 111) is stamped as it is handed over. The archived PDF is never changed, so the
// stamp disappears if finance marks the payment as real again.
async function stampTest(response: Response): Promise<Response> {
  if (response.status !== 200 || !(response.headers.get("Content-Type") || "").startsWith("application/pdf")) return response;
  const pdf = await PDFDocument.load(await response.arrayBuffer()), bold = await pdf.embedFont(StandardFonts.HelveticaBold), red = rgb(0.72, 0.11, 0.11);
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize(), text = "TEST - NOT A PAYMENT", size = 44, w = bold.widthOfTextAtSize(text, size), a = Math.PI / 6;
    page.drawText(text, { x: width / 2 - (w / 2) * Math.cos(a), y: height / 2 - (w / 2) * Math.sin(a), size, font: bold, color: red, opacity: 0.32, rotate: degrees(30) });
    page.drawRectangle({ x: 0, y: height - 20, width, height: 20, color: red });
    page.drawText(text, { x: (width - bold.widthOfTextAtSize(text, 11)) / 2, y: height - 14, size: 11, font: bold, color: rgb(1, 1, 1) });
  }
  const headers = new Headers(response.headers); headers.delete("X-Document-SHA256"); headers.set("X-Test-Payment", "1");
  return new Response(await pdf.save() as unknown as BodyInit, { headers });
}

// Raise this when the drawing itself changes, so that documents already issued are drawn again.
const DRAWING = "44";
type Ask = { test: boolean; original?: () => Promise<Response | null> };
// An issued document opens in the latest design and wording. If that copy cannot be made, the PDF first issued is given instead.
Deno.serve(safe(async (req) => {
  const ask: Ask = { test: false }; let response: Response;
  try { response = await prepare(req, ask); if (response.status >= 400 && ask.original) { console.warn("Latest look not made:", (await response.clone().json().catch(() => ({})))?.error || response.status); response = (await ask.original()) || response; } }
  catch (e) { const first = ask.original ? await ask.original() : null; if (!first) throw e; console.warn("Latest look not made:", (e as Error)?.message); response = first; }
  return ask.test ? await stampTest(response) : response;
}));

async function prepare(req: Request, receipt: Ask): Promise<Response> {
  if (req.method !== "POST") return json({ error: "POST required" }, 405);
  const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  const token=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  const internal=!!serviceKey && token===serviceKey;
  const user=internal?null:await userFrom(req);
  if (!user && !internal) return json({ error: "Please sign in again." }, 401);
  const body = await req.json().catch(() => ({}));
  const preview=body?.preview===true;
  const realPreview=preview&&typeof body?.application_id==='string'&&/^[0-9a-f-]{36}$/i.test(body.application_id);
  const db=admin();
  if(realPreview&&String(body?.document_key??'').startsWith('certificate'))return json({error:'A certificate can be seen only as a sample. The coordinator approves and downloads real ones.'},403);
  if(preview){
    if(!user || internal) return json({error:'Administrator sign-in required for previews.'},403);
    const {data:staff}=await db.from('staff').select('role,status').eq('id',user.id).maybeSingle();
    if(staff?.status!=='approved'||staff?.role!=='administrator') return json({error:'Document preview is administrator-only.'},403);
  }
  const documentId = String(body?.document_id ?? "");
  const requestedKey = String(body?.document_key ?? "");
  if (!preview && (!documentId || !/^[0-9a-f-]{36}$/i.test(documentId))) return json({ error: "A valid document ID is required." }, 400);

  // A document must already have been formally issued by an authorised staff workflow.
  // The staff check and the record are looked up together; ownership is enforced on the record below.
  const [{data:staffAccess},found]=await Promise.all([
    !internal&&user?db.from('staff').select('role,status').eq('id',user.id).maybeSingle():Promise.resolve({data:null}),
    preview?Promise.resolve({data:null,error:null}):db.from("student_documents").select("id,user_id,application_id,title,document_type,status,document_key,issued_at,metadata,file_url").eq("id", documentId).maybeSingle()
  ]);
  const staffCanView=staffAccess?.status==='approved'&&['administrator','finance','academic'].includes(staffAccess.role);
  const { data: doc, error: docError } = preview
    ? {data:{id:'00000000-0000-4000-8000-000000000000',user_id:user!.id,application_id:realPreview?body.application_id:'00000000-0000-4000-8000-000000000001',title:'SAMPLE DOCUMENT',document_type:requestedKey,status:'available',document_key:requestedKey,issued_at:null,metadata:{},file_url:null},error:null}
    : found.data&&!internal&&!staffCanView&&found.data.user_id!==user!.id ? {data:null,error:null} : found;
  if (docError || !doc) return json({ error: "Document not found for this account." }, 404);
  const rawDocumentKey=String(doc.document_key||"");
  // A certificate is opened by its student and by the coordinator who approves them, and by no other staff account.
  const isCertificate=doc.document_type==="certificate"||rawDocumentKey.split(":")[0]==="certificate";
  const ownDocument=doc.user_id===user?.id;
  if(!preview&&!internal&&!ownDocument&&staffCanView&&isCertificate&&staffAccess?.role!=='academic')
    return json({error:'Only the Academic Coordinator can open or download a certificate.'},403);
  // Financial staff can retrieve receipts, not unrelated academic or personal files; the coordinator only certificates.
  if(!preview&&!internal&&!ownDocument&&(!staffCanView||
    (staffAccess?.role==='finance'&&doc.document_type!=='payment_receipt')||(staffAccess?.role==='academic'&&!isCertificate)))
    return json({error:'Document access denied'},403);
  const isQueuedReceipt=doc.document_type==="payment_receipt" && /^payment_receipt:[0-9a-f-]{36}$/i.test(rawDocumentKey);
  // Course-addition approval issues a distinct, auditable admission update. It
  // deliberately uses a namespaced key so it cannot overwrite the original
  // admission letter, but it renders through the approved admission template.
  const isAdmissionUpdate=doc.document_type==="admission_letter" && /^admission_update:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(rawDocumentKey);
  if (doc.status !== "available" && !(isQueuedReceipt&&doc.status==="pending")) return json({ error: "This document has not been issued for download yet." }, 409);
  // The authoritative type must come from the server-issued record, never from the request body.
  const key = isQueuedReceipt ? "payment_receipt" : isAdmissionUpdate ? "admission_letter" : isCertificate && !preview ? "certificate" : rawDocumentKey;
  if(!preview&&!internal&&!ownDocument&&isCertificate)
    await db.from('audit_log').insert({actor:user!.id,action:'certificate_downloaded_by_coordinator',target:doc.id,note:doc.title||'Certificate'});
  if (!key) return json({ error: "This issued document has no document type. Please contact the office to correct the record." }, 409);
  if (requestedKey && requestedKey !== key && requestedKey !== rawDocumentKey) return json({ error: "The requested document does not match the issued document." }, 400);
  if (!doc.application_id && !doc.metadata?.pdf_path) return json({ error: "This document is not linked to an application record." }, 409);

  const allowed = new Set(["admission_letter", "payment_receipt", "academic_transcript", "result_statement", "deferment_letter", "certificate"]);
  if (!allowed.has(key)) return json({ error: "This document type cannot be downloaded here." }, 400);

  if (key === "payment_receipt" && !preview && doc.metadata?.payment_id) {
    const { data: money, error: moneyError } = await db.from("payments").select("is_test").eq("id", doc.metadata.payment_id).maybeSingle();
    if (moneyError) return json({ error: "The payment could not be checked. Please try again." }, 503);
    receipt.test = money?.is_test === true;
  }

  // Previously issued bytes are the legal record, even when application data is
  // later detached under the institution's retention/erasure policy.
  const savedPath=doc.metadata?.pdf_path;
  const restyle=!preview && !!savedPath;
  const savedFilename=`AHCT-${escFile(key)}-${escFile(doc.metadata?.payment_reference||doc.id)}.pdf`;
  const readArchived=async ():Promise<Response|null>=>{
   if(!savedPath)return null;
   {
    const {data:saved,error:savedError}=await db.storage.from('issued-documents').download(savedPath);
    if(savedError||!saved)return json({error:'Archived official PDF unavailable. Contact the records office.'},503);
    const bin=await saved.arrayBuffer();
    const hashBytes=new Uint8Array(await crypto.subtle.digest('SHA-256',bin));
    const actual=[...hashBytes].map(x=>x.toString(16).padStart(2,'0')).join('');
    if(!doc.metadata?.sha256 || doc.metadata.sha256!==actual)return json({error:'The archived document integrity check failed. Contact the records office.'},409);
    return new Response(bin,{headers:{...corsHeaders(req),'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${savedFilename}"`,'Cache-Control':'private, no-store','X-Document-SHA256':actual,'X-Content-Type-Options':'nosniff'}});
  }
  };
  // Staff may ask for the PDF exactly as it was first issued.
  if(savedPath && (body?.original===true&&(staffCanView||internal) || !doc.application_id))return (await readArchived())!;
  // Who signs it. The coordinator may add a signature after approving: it then appears on a new copy of the document.
  const signs=!preview||realPreview, signedKeys=new Set(['admission_letter','deferment_letter','academic_transcript','result_statement','certificate']);
  const signRows=signs&&doc.application_id&&signedKeys.has(key)?db.rpc('document_signatures',{p_application:doc.application_id,p_key:key}).then((r:any)=>Array.isArray(r.data)?r.data as unknown[][]:[]):Promise.resolve([] as unknown[][]);
  const signMark=(rows:unknown[][])=>rows.filter(x=>x[0]).map(x=>'s'+String(x[0]).slice(0,8));
  // A signature on the document as issued stays. A place that was empty takes the signature added since.
  const signedRows=(now:unknown[][]):unknown[][]=>{const was:unknown[][]=doc.metadata?.facts?.signed_by||[];return was.length?was.map((x,i)=>x[0]||!now[i]?.[0]?x:now[i]):now.filter(x=>x[0]);};
  // A signer's corrected name is one more reason to draw a new copy.
  const nameMark=async(rows:unknown[][]):Promise<string[]>=>{if(!rows.length)return [];const {data,error}=await db.rpc('signature_names_mark',{p_rows:rows});return ['n'+(error||!data?'x':String(data))];};
  // A result names its session, from the academic calendar. Corrected there, it is one more reason to draw a new copy.
  // A document already issued keeps its courses, so it is the session of those courses.
  const isResult=key==='result_statement'||key==='academic_transcript',heldResults:any[]=doc.metadata?.facts?.results||[];
  const sessionLookup:Promise<string>=isResult&&doc.application_id?Promise.resolve(db.rpc('application_session',{p_application:doc.application_id,p_courses:heldResults.length?heldResults.map(r=>String(r.course_code)):null})).then(({data,error})=>{if(error)throw Error('The session of this result could not be read. Please try again.');return textSafe(data||'');}):Promise.resolve('');
  sessionLookup.catch(()=>{});
  const sessionMark=async():Promise<string[]>=>isResult?['r1'+(await sha256(new TextEncoder().encode(await sessionLookup))).slice(0,8)]:[];
  let look='';
  if(restyle){
    const [{data:published},{data:wording},{data:award},signRecord,names,session]=await Promise.all([
      db.from('institution_document_identity').select('revision').eq('id',true).maybeSingle(),
      db.from('document_templates').select('version').eq('key',key).eq('active',true).maybeSingle(),
      key==='certificate'?db.from('certificate_settings').select('revision').eq('id',true).maybeSingle():Promise.resolve({data:null}),
      signRows,
      signRows.then(now=>nameMark(signedRows(now))),
      sessionMark()
    ]);
    if(!published||!wording)return (await readArchived())!;
    // A correction of the student's details, approved with "issue again", is one more reason to draw a new copy.
    look=[DRAWING,published.revision,wording.version,award?.revision||0,...(doc.metadata?.details_revision?['d'+doc.metadata.details_revision]:[]),...signMark(signRecord),...names,...session].join('.');
    if(doc.metadata?.look===look)return (await readArchived())!;
    const {data:copy}=await db.from('document_style_reprints').select('pdf_path,sha256,original_sha256').eq('document_id',doc.id).eq('look',look).maybeSingle();
    if(copy&&copy.original_sha256===doc.metadata?.sha256){
      const {data:blob}=await db.storage.from('issued-documents').download(copy.pdf_path);
      const bytes=blob?await blob.arrayBuffer():null;
      if(bytes&&await sha256(bytes)===copy.sha256)return new Response(bytes,{headers:{...corsHeaders(req),'Content-Type':'application/pdf',
        'Content-Disposition':`attachment; filename="${savedFilename}"`,'Cache-Control':'private, no-store','X-Document-SHA256':copy.sha256,'X-Content-Type-Options':'nosniff'}});
    }
    receipt.original=readArchived;
  }
  // What the document says was written down when it was issued. A document from before this was kept takes it from the records once.
  const facts:any=restyle&&doc.metadata?.facts||null;
  // The student's details were corrected later, without issuing this document again: it keeps saying what it said.
  const held:any=restyle&&doc.metadata?.held||null;
  if(!doc.application_id){
    if(key!=="payment_receipt")return json({error:'Only archived financial documents may be retained without an application.'},409);
    return (await readArchived())||json({error:'This historic receipt has no archived PDF; contact the records office.'},409);
  }
  // The wording, letterhead and logo do not depend on the application, so they load at the same time.
  const templateLookup=db.from("document_templates").select("version,letterhead,body_text,signatory_name,signatory_title,footer_text")
    .eq("key",key).eq("active",true).maybeSingle().then(x=>x);
  const identityLookup=db.from('institution_document_identity').select('*').eq('id',true).maybeSingle().then(x=>x);
  const logoLookup=Promise.resolve(identityLookup).then(({data})=>data?.logo_path?logoBytes(db,data.logo_path):null).catch(()=>null);
  const markLookup=Promise.resolve(identityLookup).then(({data})=>data?.watermark_path&&data.show_watermark!==false&&key!=='certificate'?logoBytes(db,data.watermark_path):null).catch(()=>null);
  const { data: app, error: appError } = preview&&!realPreview
    ? {data:{id:doc.application_id,user_id:doc.user_id,status:'approved',admission_decision:'approved',admission_note:'',student_id:'SAMPLE-001',total_ngn:150000,package_code:'',form_data:{firstName:'Amina',surname:'Example'},passport_path:null,intake_id:null,paid_at:new Date().toISOString(),submitted_at:new Date().toISOString(),created_at:new Date().toISOString()},error:null}
    : await (realPreview ? db.from("applications").select("id,user_id,status,admission_decision,admission_note,student_id,total_ngn,package_code,form_data,passport_path,intake_id,paid_at,submitted_at,created_at").eq("id",doc.application_id) : db.from("applications").select("id,user_id,status,admission_decision,admission_note,student_id,total_ngn,package_code,form_data,passport_path,intake_id,paid_at,submitted_at,created_at").eq("id", doc.application_id).eq("user_id", doc.user_id)).maybeSingle();
  if (appError || !app) return json({ error: "Application not found for this account." }, 404);
  if (key === "admission_letter" && app.admission_decision !== "approved") return json({ error: "An admission letter is available only after admission has been approved." }, 403);

  // Academic records are accessible only after the recorded, irreversible transition.
  if (!preview && ["academic_transcript","result_statement","deferment_letter","certificate"].includes(key)) {
    const {data:entered,error:enteredError}=await db.from('student_portal_transitions').select('application_id').eq('user_id',doc.user_id).eq('application_id',app.id).maybeSingle();
    if(enteredError||!entered)return json({error:'This document is accessible only after entering the Student Portal'},403);
  }
  const [{ data: profile }, { data: intake }, { data: appCourses }] = preview&&!realPreview
    ? [{data:{full_name:'Amina Example',email:'sample@example.invalid',phone:''}},{data:{label:'2026 Professional Development Intake'}},{data:[{course_code:'SAMPLE101',deferred:false}]}]
    : await Promise.all([
      db.from("profiles").select("full_name,email,phone").eq("id", app.user_id).maybeSingle(),
      db.from("intakes").select("label").eq("id", app.intake_id).maybeSingle(),
      db.from("application_courses").select("course_code,fee_ngn,deferred,taking").eq("application_id", app.id)
    ]);
  const codes = (appCourses || []).map((c: any) => c.course_code).filter(Boolean);
  const { data: courses } = preview&&!realPreview ? {data:[{code:'SAMPLE101',name:'Sample Professional Course',category:'Professional'}]} : codes.length ? await db.from("courses").select("code,name,category").in("code", codes) : { data: [] };
  const courseByCode = new Map<string, any>((courses || []).map((c: any) => [String(c.code), c] as [string, any]));
  const selectedCourses = (appCourses || []).map((c: any) => ({ ...c, ...(courseByCode.get(String(c.course_code)) || {}) }));
  // All portals use the same approved template at first issuance. Never silently
  // fall back to hard-coded wording if a published template is unavailable.
  const { data: storedTemplate, error: publishedTemplateError } = await templateLookup;
  if (publishedTemplateError || !storedTemplate) return json({error:"No active published template is available for this document type. Contact the administrator."},503);
  const drafts=preview&&body.template&&typeof body.template==='object'?body.template:{};
  const template=preview?{
    ...storedTemplate,
    body_text:String(drafts.body_text??storedTemplate?.body_text??'').slice(0,6000),
    signatory_name:String(drafts.signatory_name??storedTemplate?.signatory_name??'').slice(0,150),
    signatory_title:String(drafts.signatory_title??storedTemplate?.signatory_title??'').slice(0,150),
    footer_text:String(drafts.footer_text??storedTemplate?.footer_text??'').slice(0,500)
  }:storedTemplate;
  const form = facts?.form || {...(app.form_data||{}),...(held?{dob:held.dob||null,gender:held.gender||null}:{})};
  // A letter issued before a course was added keeps the courses it was issued with.
  const addedLater=new Set<string>();
  if(restyle&&!facts&&key==='admission_letter'&&!isAdmissionUpdate&&doc.issued_at){
    const {data:later}=await db.from('course_additions').select('course_code').eq('application_id',app.id).eq('repeat',false).gt('approved_at',doc.issued_at);
    for(const x of later||[])addedLater.add(String(x.course_code));
  }
  const name = textSafe(facts?.name || held?.name || profile?.full_name || [form.firstName, form.otherNames, form.surname].filter(Boolean).join(" ") || user?.email || "Student");
  const studentId = textSafe(facts?.student_id || app.student_id || (key==='payment_receipt'?'Application '+String(app.id).slice(0,8).toUpperCase():'Pending assignment'));
  const intakeLabel = textSafe(facts?.intake || intake?.label || "Training intake");
  const program = textSafe(facts?.program || selectedCourses.filter((c: any) => (!c.deferred || c.taking === "later") && !addedLater.has(String(c.course_code))).map(courseTitle).filter(Boolean).join(", ") || (app.package_code ? "Full Package" : "Training programme"));

  let payments: any[] = [];
  let results: any[] = [];
  if (facts) { payments = facts.payments || []; results = facts.results || []; for (const c of facts.courses || []) courseByCode.set(String(c.code), c); }
  else if (key === "payment_receipt") {
    let receiptPayments=db.from("payments").select("id,reference,expected_ngn,paid_ngn,paid_at,verified_at,provider,source,provider_transaction_id,raw_event,approval_signature").eq("application_id", app.id).not("verified_at", "is", null);
    if(isQueuedReceipt)receiptPayments=receiptPayments.eq("id",doc.metadata?.payment_id||"");
    const { data, error } = preview&&!realPreview ? {data:[{id:'sample-payment',reference:'SAMPLE-PAYMENT-NOT-VALID',expected_ngn:150000,paid_ngn:150000,paid_at:new Date().toISOString(),verified_at:new Date().toISOString(),provider:'Sample provider'}],error:null} : await receiptPayments.order("verified_at", { ascending: false });
    if (error) return json({ error: "Payment verification could not be checked. Please try again." }, 503);
    payments = (data || []).filter((p: any) => Number(p.expected_ngn) > 0 && Number(p.paid_ngn) >= Number(p.expected_ngn));
    if (!payments.length) return json({ error: "A receipt is available only after a payment has been verified for the full amount." }, 403);
  }
  if (!facts && (key === "academic_transcript" || key === "result_statement" || key === "certificate")) {
    const { data, error } = preview&&!realPreview ? {data:[{course_code:'SAMPLE101',attendance:30,ca:25,exams:28,total:83,band:'Distinction',grading_schemes:{attendance_max:40,ca_max:30,exams_max:30,bands:[]},scheme_id:1,grading_model:'attendance_ca_exams_40_30_30',published_at:new Date().toISOString()}],error:null} : await db.from("exam_results").select("course_code,attendance,ca,exams,total,band,published_at,scheme_id,grading_model,extra,grading_schemes(attendance_max,ca_max,exams_max,parts,bands)").eq("application_id", app.id).not("published_at", "is", null).neq("grading_model", "needs_review").order("course_code");
    if (error) return json({ error: "Published results could not be checked. Please try again." }, 503);
    // The same courses as every other average: a postponed course counts when it is taken.
    results = preview&&!realPreview ? data || [] : (data || []).filter((r: any) => (appCourses || []).some((c: any) => c.course_code === r.course_code && !c.deferred));
    if (!results.length) return json({ error: "This document is available only after results have been published." }, 403);
  }
  // Who approved the document signs it: the signature saved with the approval, or the name alone while signatures are switched off.
  const signedBy:unknown[][]=[];
  const signer=async(id:unknown,when:unknown,staffId:unknown,title:string):Promise<Signature>=>{
    signedBy.push([id||null,when||null,staffId||null,title]);
    if(id){const {data}=await db.rpc('signature_json',{p_id:id,p_when:when||null});if(data?.image)return data as Signature;}
    if(!staffId)return null;
    const {data}=await db.from('staff').select('full_name').eq('id',staffId).maybeSingle();
    return data?.full_name?{name:data.full_name,title,image:'',signed_at:when?String(when):null}:null;
  };
  let signatures:Signature[]=[];
  if(facts){
    const rows=signedRows(await signRows);
    signatures=await Promise.all(rows.map(x=>signer(x[0],x[1],x[2],String(x[3]||''))));
  }
  else if(!preview && (key==='academic_transcript'||key==='result_statement'||key==='certificate')){
    const {data:review,error:reviewError}=await db.from('document_issuance_reviews')
      .select('academic_review_by,registrar_approval_by,registrar_approval_at')
      .eq('application_id',app.id).eq('document_key',key).maybeSingle();
    if(key==='certificate'&&(reviewError||!review?.academic_review_by))
      return json({error:'The coordinator must approve this certificate first.'},403);
    if(key!=='certificate'&&(reviewError||!review?.academic_review_by||!review?.registrar_approval_at||!review?.registrar_approval_by))
      return json({error:'Academic review and independent registrar approval are required before first issuance.'},403);
    // A certificate needs every course of the package, also those kept for a later intake; a statement holds what is published.
    const required=new Set((appCourses||[]).filter((c:any)=>!c.deferred||(key==='certificate'&&c.taking==='later')).map((c:any)=>String(c.course_code)));
    const published=new Set(results.map((r:any)=>String(r.course_code)));
    if(!published.size||(key!=='result_statement'&&(!required.size||[...required].some(code=>!published.has(code)))))
      return json({error:'This document requires published reviewed results for every non-deferred enrolled course.'},403);
    if(key==='certificate'&&results.some((r:any)=>required.has(String(r.course_code))&&bandsOf(r).find(b=>b.name===r.band)?.pass===false))
      return json({error:'A certificate is available only after every enrolled course is passed.'},403);
    const signRecord=await signRows; if(signRecord.length<2)return json({error:'The approvals of this document could not be checked. Please try again.'},503);
    signatures=await Promise.all(signRecord.map(x=>signer(x[0],x[1],x[2],String(x[3]||''))));
  }
  if(!facts&&(!preview||realPreview)&&key==='admission_letter'){
    const [x]=await signRows; if(x?.[0])signatures=[await signer(x[0],x[1],x[2],String(x[3]))];
  }
  if (!facts && (!preview||realPreview) && key === "deferment_letter") { const { data: approved } = await db.from("deferments").select("reason,status").eq("application_id",app.id).eq("status","approved").order("decided_at",{ascending:false}).limit(1); if (!approved?.length) return json({error:"No approved deferment exists."},403); const [x]=await signRows; if(x?.[0])signatures=[await signer(x[0],x[1],x[2],String(x[3]))]; }
  if (realPreview && key === "certificate") return json({error:"Certificate previews require a verified completion record."},409);
  if (!preview && key === "certificate" && !(doc.document_key === "certificate" && doc.status === "available")) return json({ error: "A certificate must be formally issued before download." }, 403);

  const pdf = await PDFDocument.create();
  pdf.setCreator("AH Student Hub");
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  // Institution identity is authoritative, not derived from an uploaded full-page letterhead.
  const {data:identity,error:identityError}=await identityLookup;
  if(identityError||!identity)return json({error:'Institutional document identity has not been configured. Apply migration 040.'},503);
  if(!preview&&(!identity.updated_by||!String(identity.postal_address||'').trim()||!(String(identity.phone||'').trim()||String(identity.email||'').trim())))
    return json({error:'Official document issuance is temporarily unavailable until the institution publishes its official address and contact details in Document Designer.'},503);
  pdf.setTitle(`${isAdmissionUpdate?'Revised Admission Letter':(doc.title || key)} - ${letterheadName(identity)}`);
  pdf.setAuthor(letterheadName(identity));
  let logo: any=null;
  if(identity.logo_path){
    const raw=await logoLookup;
    if(!raw)return json({error:'The official institutional logo is unavailable; contact the administrator.'},503);
    try{
      logo=identity.logo_mime==='image/png'?await pdf.embedPng(raw):await pdf.embedJpg(raw);
    }catch{return json({error:'The institutional logo is unreadable. Contact the administrator.'},503)}
  }
  // The certificate has its own page design; every other document uses the letterhead.
  const brand=key==='certificate'?null:await brandFonts(pdf);
  let ownMark: any=null;
  if(identity.watermark_path&&identity.show_watermark!==false&&key!=='certificate'){
    const raw=await markLookup;
    try{ownMark=raw&&(identity.watermark_mime==='image/png'?await pdf.embedPng(raw):await pdf.embedJpg(raw));}catch{ownMark=null}
    if(!ownMark)return json({error:'The watermark picture is unavailable. Please try again, or contact the administrator.'},503);
  }
  const d=key==='certificate'?null as unknown as Draw:makeDraw(pdf,regular,bold,identity as InstitutionIdentity,logo,brand,ownMark);
  const reference = `AHCT-${key.toUpperCase().replace(/[^A-Z0-9]/g, "-")}-${String(doc.id).slice(0, 8).toUpperCase()}`;
  const issuedDate = date(doc.issued_at || new Date().toISOString());
  // Only these documented, server-owned data fields may be interpolated in the
  // published wording. No evaluated JavaScript/HTML/user-supplied expressions.
  const templateFields:Record<string,string>={
    student_name:name,student_id:studentId,intake:intakeLabel,programme:program,
    payment_reference:payments[0]?.reference?textSafe(payments[0].reference):'Not applicable',
    payment_amount:payments[0]?money(payments[0].paid_ngn):'Not applicable',
    issue_date:issuedDate,document_reference:reference
  };
  const interpolate=(value:unknown)=>String(value||'').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi,(_match,field:string)=>templateFields[field.toLowerCase()]??'[Unknown data field]');
  // Keep document identifiers off the page body; the full ID is printed in
  // the right-aligned footer on every page for verification and traceability.
  const receiptPayment = key==='payment_receipt' ? payments[0] : null;
  // Only staff-authorized manual settlements carry admin_manual provenance.
  // All other receipts are derived from the provider-confirmed payment ledger.
  const manualReceipt = !!receiptPayment && String(receiptPayment.source||'').startsWith('admin_manual');
  const verifiedProviderData = receiptPayment?.raw_event && typeof receiptPayment.raw_event==='object'
    ? (receiptPayment.raw_event.eventData || receiptPayment.raw_event.provider_evidence || {}) : {};
  const safeProviderField = (value:unknown) => typeof value==='string' || typeof value==='number'
    ? textSafe(String(value).slice(0,120)) : '';
  const providerChannel = safeProviderField(verifiedProviderData.paymentMethod
    || verifiedProviderData.paymentChannel || verifiedProviderData.channel);
  const providerReference = safeProviderField(verifiedProviderData.transactionReference
    || verifiedProviderData.transaction_reference || verifiedProviderData.paymentReference);
  const providerPaymentDate = safeProviderField(verifiedProviderData.payment_date
    || verifiedProviderData.paidOn || verifiedProviderData.paidAt);
  const providerCurrency = safeProviderField(verifiedProviderData.currency);
  const presentation: Record<string, string> = {
    admission_letter: isAdmissionUpdate ? "Revised Admission Letter" : "Admission Letter",
    deferment_letter: "Deferment Approval Letter",
    payment_receipt: manualReceipt ? "Manual Payment Receipt" : "Electronic Payment Receipt",
    academic_transcript: "Academic Transcript",
    result_statement: "Statement of Results",
    certificate: "Certificate of Completion"
  };
  const documentName = presentation[key];
  // Only use an institution-controlled setting or an explicitly configured
  // deployment URL; never trust the HTTP Origin header as an official website.
  const { data: websiteSetting } = await db.from("site_settings")
    .select("value").eq("key", "official_website").maybeSingle();
  const siteValue: unknown = websiteSetting?.value;
  const configuredSite = String(identity.website||'') || Deno.env.get("AHCT_PUBLIC_WEBSITE_URL")
    || (typeof siteValue === "string" ? siteValue
      : siteValue && typeof siteValue === "object" && "url" in siteValue ? String(siteValue.url) : "");
  const officialWebsite = (() => {
    try {
      const url = new URL(configuredSite.trim());
      if (url.protocol !== "https:" && url.protocol !== "http:") return "Website: Not configured";
      return `Website: ${url.origin}`;
    } catch { return "Website: Not configured"; }
  })();
  // The QR code opens the public check of this document on the portal itself.
  const portalUrl=(Deno.env.get("ALLOWED_ORIGINS")||Deno.env.get("ALLOWED_ORIGIN")||"").split(",").map(x=>x.trim().replace(/\/$/,"")).find(x=>/^https:\/\/[^*]+$/.test(x))||(officialWebsite.startsWith("Website: http")?officialWebsite.slice(9):"https://ahconsultportal.vercel.app");
  const verifyUrl=`${portalUrl}/verify-document?id=${doc.id}`;
  if(!facts&&manualReceipt&&receiptPayment.approval_signature)signatures=[await signer(receiptPayment.approval_signature,receiptPayment.verified_at,null,'Finance Officer')];
  // Names stay on the documents while a picture is missing: the published wording names the office.
  const office:Signature={name:textSafe(template?.signatory_name||({admission_letter:"Admissions Office",deferment_letter:"Training Office"} as Record<string,string>)[key]||letterheadName(identity)),title:template?.signatory_title?textSafe(template.signatory_title):"",image:""};

  let certificateRevision=0;
  if(key==='certificate'){
    const {data:stored,error:settingsError}=await db.from('certificate_settings').select('*').eq('id',true).maybeSingle();
    if(settingsError||!stored)return json({error:'The certificate settings are unavailable. Apply migration 116.'},503);
    certificateRevision=Number(stored.revision)||0;
    const settings={...stored,...(preview&&body.certificate&&typeof body.certificate==='object'?Object.fromEntries(['display_name','heading','intro','body_text','signatory_title','show_seal','show_partner','seal_image','partner_image'].filter(k=>k in body.certificate).map(k=>[k,body.certificate[k]])):{})} as CertificateSettings;
    const studied:string[]=facts?.studied||selectedCourses.filter((c:any)=>!c.deferred||c.taking==='later').map(courseTitle);
    const fields:Record<string,string>={...templateFields,courses:studied.length>1?`${studied.slice(0,-1).join(', ')} and ${studied[studied.length-1]}`:studied[0]||program,course_word:studied.length>1?'courses':'course'};
    const average=results.reduce((n:number,r:any)=>n+Number(r.total||0),0)/Math.max(1,results.length);
    await drawCertificate(pdf,settings,{name,body:String(settings.body_text).replace(/\{\{\s*([a-z_]+)\s*\}\}/gi,(_m,f:string)=>fields[f.toLowerCase()]??''),grade:newestBands(results).find(b=>Math.round(average*10)/10>=b.min)?.name||'',
      slogan:identity.organisation_tagline||SLOGAN,signature:signatures[0]||null,verifyUrl,sample:preview,logo:identity.logo_path&&logo?{bytes:(await logoLookup)!,mime:identity.logo_mime||'image/png'}:null,title:`Certificate of Completion - ${name}`});
  }else{
  // Date is the first line below the native institutional masthead, right-aligned above
  // the centered title for all six document families (including receipts).
  // A result carries no date, status or signing date: only the scores, the signature and the code to check it.
  if (key !== "result_statement") d.write(`Date: ${issuedDate}`, 9, { align: "right", color: MUTED });
  d.y -= 11;
  d.heading(documentName);
  if (isResult) {
    const session = await sessionLookup, programme = textSafe(identity.programme_name || "");
    d.y += 7;
    if (session) d.write(session, 11, { align: "center", leading: 16 });
    if (programme) d.write(programme, 12, { bold: true, align: "center", color: ORANGE, leading: 17 });
  }
  d.y -= 12;

  if (key === "admission_letter") {
    d.write(`Dear ${name},`, 11);
    d.y -= 7;
    d.paragraph(stripDocumentSubject(interpolate(template?.body_text)) || "We are pleased to confirm that your application for admission to " + letterheadName(identity) + " has been approved. Please retain this letter as part of your official training records.");
    d.write("ADMISSION DETAILS", 10, { bold: true, color: ORANGE }); d.y -= 7;
    d.row("Student name", name); d.row("Student ID", studentId); d.row("Training intake", intakeLabel); d.row("Programme / courses", program); d.row("Admission status", "Approved");
    if (isAdmissionUpdate) {
      d.row("Admission update", "An additional course has been payment-confirmed and approved for this intake");
      d.y -= 7;
      d.paragraph("This revised admission record reflects your current approved course enrolment. Your original admission letter remains preserved as the historic record.", 9.5);
    }
    d.y -= 16;
    if(!template?.body_text)d.paragraph("Please follow the instructions provided by the training office regarding orientation, class schedules and any outstanding enrolment requirements.");
  } else if (key === "deferment_letter") {
    d.row("Applicant", name); d.row("Student ID", studentId); d.row("Training intake", intakeLabel);
    d.y -= 14;
    d.paragraph(stripDocumentSubject(interpolate(template?.body_text)) || "The training office confirms approval of the student's deferment request.");
  } else if (key === "payment_receipt") {
    const payment = payments[0];
    const receiptRow = (label: string, value: unknown) => d.row(label, value, true);
    d.paragraph(stripDocumentSubject(interpolate(template?.body_text)) || (manualReceipt
      ? letterheadName(identity) + ", the training service of AH Consult Ltd, acknowledges a bank payment manually checked and approved by its authorized finance team. This is an institutional receipt, not a bank-generated receipt."
      : letterheadName(identity) + ", the training service of AH Consult Ltd, acknowledges the successful electronic payment reported and verified through the named payment provider. The fields below reflect the verified transaction record."));
    d.write("PAYMENT DETAILS", 10, { bold: true, color: ORANGE }); d.y -= 7;
    receiptRow("Receipt type", manualReceipt ? "Manual bank payment - Finance approved" : "Online payment - Provider verified");
    receiptRow("Payer / applicant", name); receiptRow("Student / application ID", studentId);
    receiptRow("Payment reference", payment.reference || (app as { pay_reference?: string }).pay_reference || reference);
    receiptRow("Amount received", money(payment.paid_ngn)); receiptRow("Expected amount", money(payment.expected_ngn));
    receiptRow("Payment date", date(payment.paid_at || payment.verified_at));
    receiptRow("Verified date", date(payment.verified_at));
    if(manualReceipt){
      receiptRow("Authorized by", letterheadName(identity) + " Finance");
    }else{
      receiptRow("Payment provider", payment.provider || "Verified provider");
      if(payment.provider_transaction_id) receiptRow("Provider reference / transaction ID", safeProviderField(payment.provider_transaction_id));
      if(providerReference && providerReference!==payment.provider_transaction_id) receiptRow("Provider-issued reference", providerReference);
      if(providerChannel) receiptRow("Payment channel", providerChannel);
      if(providerPaymentDate) receiptRow("Provider-reported date", providerPaymentDate);
      if(providerCurrency) receiptRow("Provider currency", providerCurrency);
    }
    receiptRow("Intake", intakeLabel); receiptRow("Purpose", program);
    if(manualReceipt){
      d.y -= 14;
      d.paragraph("Institutional manual-payment acknowledgement only; this is not a bank-issued receipt. Quote the verified payment reference for enquiries.",9.5);
    }
  } else if (key === "academic_transcript" || key === "result_statement") {
    await identityBlock(d,pdf,[["Name",name],["Student ID",studentId],["Gender",textSafe(form.gender||"-")],["Date of birth",birthDate(form.dob)],["Intake",intakeLabel],["Courses",String(results.length)]],
      held?.photo||app.passport_path?await passportBytes(db,held?.photo||app.passport_path):null);
    resultsTable(d,results.map((r:any)=>{
      const course:any=courseByCode.get(r.course_code);
      return {course:textSafe(course?.name||r.course_code),level:textSafe(course?.category||""),code:textSafe(r.course_code),parts:resultParts(r),total:Number(r.total||0),grade:letterOf(r),remark:textSafe(r.band||"-")};
    }));
    d.y -= 10;
    if (key === "academic_transcript") d.paragraph(stripDocumentSubject(interpolate(template?.body_text)) || "This final transcript contains the reviewed published results for all non-deferred enrolled courses.");
  }

  // Published template body appears in its intended narrative position above, not as a duplicated appendix.
  const signers=key==='result_statement'?signatures.map(s=>s&&({...s,signed_at:null})):signatures;
  await closing(d,pdf,signers.length?signers:manualReceipt||key!=="payment_receipt"?[office]:[],verifyUrl,
    key==="payment_receipt"&&!manualReceipt?`Confirmed electronically by ${safeProviderField(receiptPayment?.provider)||"the payment provider"}. This receipt is issued automatically and needs no signature. It acknowledges the provider-verified transaction and is not a provider-issued PDF. Quote the payment reference for enquiries.`:"",isResult);
  d.footer(documentName, preview ? "SAMPLE - NOT ISSUED" : String(doc.id), officialWebsite,
    interpolate(template?.footer_text));
  }
  if(key === "payment_receipt" && pdf.getPageCount() !== 1)
    return json({error:"Receipt exceeds one A4 page. Shorten the additional receipt template wording."},422);
  if(preview){
    for(const page of pdf.getPages()){
      const {width}=page.getSize();
      page.drawText('SAMPLE PREVIEW - NOT VALID FOR OFFICIAL USE', {x:50,y:38,size:10,font:bold,color:ORANGE,maxWidth:width-100});
    }
    const bytes=await pdf.save();
    return new Response(bytes as unknown as BodyInit,{headers:{...corsHeaders(req),'Content-Type':'application/pdf','Content-Disposition':'inline; filename="AHCT-sample-preview.pdf"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  // Audit only after the official PDF is stored and its registry is reconciled.
  // Sample preview never writes a document issuance event.
  const auditOfficial=async (kind:'receipt_pdf_issued'|'document_pdf_issued')=>{
    try {await db.from('audit_log').insert({actor:internal?null:user!.id,actor_name:internal?'Document worker':profile?.full_name||user?.email||'Student',action:kind,target:studentId,note:`${key} | ${reference} | ${doc.id}`});}
    catch(e){console.warn('Official issuance audit could not be written:',e);}
  };
  const bytes = await pdf.save();
  // Cache the exact issued bytes in PRIVATE storage; do not regenerate on every download.
  const h=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes as unknown as BufferSource));
  const fingerprint=[...h].map(x=>x.toString(16).padStart(2,'0')).join('');
  // Kept with the document, so that a later design never changes what it says.
  const kept=facts||{name,student_id:studentId,intake:intakeLabel,program,form:{gender:form.gender||null,dob:form.dob||null},signed_by:signedBy,
    courses:[...courseByCode.values()].map((c:any)=>({code:c.code,name:c.name,category:c.category})),
    ...(key==='certificate'?{studied:selectedCourses.filter((c:any)=>!c.deferred||c.taking==='later').map(courseTitle)}:{}),
    ...(payments[0]?{payments:[{...payments[0],raw_event:payments[0].raw_event?{provider_evidence:Object.fromEntries(Object.entries({paymentMethod:providerChannel,transactionReference:providerReference,payment_date:providerPaymentDate,currency:providerCurrency}).filter(([,v])=>v))}:null}]}:{}),
    ...(results.length?{results}:{})};
  if(restyle){
    // The PDF first issued, its fingerprint and its date are never touched: this is one more copy, in the latest look.
    const copyPath=`${doc.user_id}/style-copies/${doc.id}/${look}.pdf`;
    const {error:storeError}=await db.storage.from('issued-documents').upload(copyPath,bytes,{contentType:'application/pdf',upsert:true});
    if(!storeError){
      const {error:registryError}=await db.from('document_style_reprints').upsert({document_id:doc.id,look,identity_revision:Number(identity.revision),pdf_path:copyPath,
        sha256:fingerprint,original_sha256:String(doc.metadata.sha256)},{onConflict:'document_id,look'});
      if(registryError)console.warn('Copy not registered:',registryError.message);
      if(!facts)await db.from('student_documents').update({metadata:{...doc.metadata,facts:kept}}).eq('id',doc.id);
    }
    return new Response(bytes as unknown as BodyInit,{headers:{...corsHeaders(req),'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${savedFilename}"`,
      'Cache-Control':'private, no-store','X-Document-SHA256':fingerprint,'X-Content-Type-Options':'nosniff'}});
  }
  look=[DRAWING,identity.revision,template?.version||0,certificateRevision,...signMark(await signRows),...await nameMark(signedBy),...await sessionMark()].join('.');
  const storagePath=`${doc.user_id}/${doc.id}.pdf`;
  const {error:storeError}=await db.storage.from('issued-documents').upload(storagePath,bytes,{contentType:'application/pdf',upsert:false});
  if(storeError){
    // Concurrent first downloads may both produce bytes; use the winner's archived file.
    const {data:winner,error:winnerError}=await db.storage.from('issued-documents').download(storagePath);
    if(winnerError||!winner)return json({error:'Official document archiving failed. Please retry later.'},503);
    const archived=await winner.arrayBuffer();const hashBytes=new Uint8Array(await crypto.subtle.digest('SHA-256',archived));
    const hash=[...hashBytes].map(x=>x.toString(16).padStart(2,'0')).join('');
    const metadata={...(doc.metadata||{}),pdf_path:storagePath,sha256:hash,archived_at:new Date().toISOString(),template_version:template?.version||null,identity_revision:identity.revision||null,letterhead:'student_hub',look,facts:kept};
    const {error:registryError}=await db.from('student_documents').update({metadata,status:'available',issued_at:doc.issued_at||new Date().toISOString()}).eq('id',doc.id).eq('user_id',doc.user_id);
    if(registryError)return json({error:'Archived PDF found but registry reconciliation failed. Contact records office.'},503);
    await auditOfficial(internal&&key==='payment_receipt'?'receipt_pdf_issued':'document_pdf_issued');
    return new Response(archived,{headers:{...corsHeaders(req),'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="AHCT-${escFile(key)}-${escFile(app.student_id||app.id)}.pdf"`,'Cache-Control':'private, no-store','X-Document-SHA256':hash}});
  }
  const metadata={...(doc.metadata||{}),pdf_path:storagePath,sha256:fingerprint,archived_at:new Date().toISOString(),template_version:template?.version||null,template_snapshot:{body_text:template?.body_text||'',signatory_name:template?.signatory_name||'',signatory_title:template?.signatory_title||'',footer_text:template?.footer_text||''},identity_revision:identity.revision||null,identity_logo_path:identity.logo_path||null,letterhead:'student_hub',look,facts:kept};
  const {error:markError}=await db.from('student_documents').update({metadata,status:'available',issued_at:doc.issued_at||new Date().toISOString()}).eq('id',doc.id).eq('user_id',doc.user_id).in('status',['pending','available']);
  if(markError){console.error('PDF stored but metadata update failed',doc.id,markError.message);return json({error:'Official PDF saved but issuance registry update failed; contact administrator before retrying'},503)}
  await auditOfficial(internal&&key==='payment_receipt'?'receipt_pdf_issued':'document_pdf_issued');
  const filename = `AHCT-${escFile(key)}-${escFile(app.student_id || String(app.id).slice(0, 8))}.pdf`;
  return new Response(bytes as unknown as BodyInit, { status: 200, headers: { ...corsHeaders(req), "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "X-Document-SHA256": fingerprint } });
}
