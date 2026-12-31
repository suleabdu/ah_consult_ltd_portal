/* The document designs and colours, and a drawing of an A4 page in each (Settings > Documents, js/admin/documents-page.js).
   AHDocumentDesigns.page(design, fields, logoUrl, small, watermarkUrl) returns the drawing. */
(function () {
  "use strict";
  var DESIGNS = [
    ["ah_consult_diagonal", "AH Consult diagonal", "The approved AH stationery: diagonal bands top and bottom."],
    ["classic_frame", "Classic frame", "A formal double border, suited to certificates and statements."],
    ["modern_band", "Modern band", "A clean colour band across the top and foot of each page."],
    ["executive_sidebar", "Executive sidebar", "A strong colour bar down the left edge."],
    ["minimal_corner", "Minimal corner", "Small corner accents with plenty of white space."],
    ["native", "Clean", "No decoration: masthead and rule only."]
  ];
  var ACCENTS = { brand_orange: ["#97630a", "Brand gold"], navy: ["#1e3a8a", "Navy"], royal_blue: ["#1d4ed8", "Royal blue"], emerald: ["#047857", "Emerald"], burgundy: ["#881337", "Burgundy"], charcoal: ["#374151", "Charcoal"] };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // In the lettering of the logo, as on the documents.
  function word(name) { var w = (String(name || "").trim() || "AH Student Hub").split(/\s+/), last = w.pop(); return (w.length ? "<span>" + esc(w.join(" ")) + "</span> " : "") + "<em>" + esc(last) + "</em>"; }
  function page(design, f, logo, small, own) {
    var accent = (ACCENTS[f.accent_color.value] || ACCENTS.brand_orange)[0], center = f.header_alignment.value === "center";
    var off = f.contact_hidden && f.contact_hidden.value || [], v = function (k) { return off.indexOf(k) < 0 && f[k] ? String(f[k].value || "").trim() : ""; };
    var reach = [v("phone"), v("email"), v("website").replace(/^https?:\/\//i, "").replace(/\/$/, "")].filter(Boolean), side = f.contact_align && f.contact_align.value;
    var lines = [v("postal_address")].concat(f.contact_layout && f.contact_layout.value === "separate" ? reach : [reach.join(" · ")]).filter(Boolean);
    var place = v("registration_no") && /^top_(left|center|right)$/.exec(f.registration_align && f.registration_align.value || ""), number = v("registration_no") ? '<small class="dd-reg' + (place ? " is-top is-" + place[1] : "") + '"><strong>' + esc(v("registration_no")) + "</strong></small>" : "", reg = place ? "" : number, tag = v("organisation_tagline") ? "<i>" + esc(v("organisation_tagline")) + "</i>" : "";
    var src = logo ? esc(logo) : "/assets/brand/mark.svg?v=2", mark = f.show_watermark.value !== "false" && design !== "native";
    return '<div class="dd-page dd-' + design + (center ? " is-center" : "") + (/^(left|center|right)$/.test(side) ? " ct-" + side : "") + (small ? " is-small" : "") + '" style="--acc:' + accent + ";--ct:" + (Number(f.contact_size && f.contact_size.value) || 7) + '">' +
      '<div class="dd-head' + (place ? ' has-top">' + number : '">') + '<img src="' + src + '" alt="">' + '<div><b class="hub-word">' + word(f.letterhead_name && f.letterhead_name.value) + "</b>" + (/^(left|center|right)$/.test(side) && side !== (center ? "center" : "left") ? tag + reg : reg + tag) + lines.map(function (l) { return '<small class="dd-ct">' + esc(l) + "</small>"; }).join("") + "</div></div>" +
      '<div class="dd-rule"></div><div class="dd-title">' + (small ? "" : "LETTER OF ADMISSION") + '</div><div class="dd-lines"><span></span><span></span><span></span><span class="s"></span><span></span><span></span><span class="s"></span></div>' + (mark ? '<img class="dd-wm" src="' + (own ? esc(own) : src) + '" alt="" style="--wm-size:' + (Number(f.watermark_size && f.watermark_size.value) || 30) + '%;--wm-ink:' + (Number(f.watermark_opacity && f.watermark_opacity.value) || 5) / 100 + '">' : "") + '</div>';
  }
  window.AHDocumentDesigns = { designs: DESIGNS, accents: ACCENTS, page: page };
})();
