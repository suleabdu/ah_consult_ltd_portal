/* The document designs and colours, and a drawing of an A4 page in each (Settings > Documents, js/admin/documents-page.js).
   AHDocumentDesigns.page(design, fields, logoUrl, small) returns the drawing. */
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
  function page(design, f, logo, small) {
    var accent = (ACCENTS[f.accent_color.value] || ACCENTS.brand_orange)[0], center = f.header_alignment.value === "center";
    var contact = [f.phone.value, f.email.value, f.website && f.website.value].filter(Boolean).join(" · ");
    var src = logo ? esc(logo) : "/assets/brand/mark.svg?v=2", mark = f.show_watermark.value !== "false" && design !== "native";
    return '<div class="dd-page dd-' + design + (center ? " is-center" : "") + (small ? " is-small" : "") + '" style="--acc:' + accent + ";--ct:" + (Number(f.contact_size && f.contact_size.value) || 7) + '">' +
      '<div class="dd-head">' + '<img src="' + src + '" alt="">' + '<div><b class="hub-word">' + word(f.letterhead_name && f.letterhead_name.value) + "</b>" + (f.registration_no && f.registration_no.value ? "<small><strong>" + esc(f.registration_no.value) + "</strong></small>" : "") + "<i>" + esc(f.organisation_tagline.value) + "</i><small class=\"dd-ct\">" + esc(f.postal_address.value) + "</small><small class=\"dd-ct\">" + esc(contact) + "</small></div></div>" +
      '<div class="dd-rule"></div><div class="dd-title">' + (small ? "" : "LETTER OF ADMISSION") + '</div><div class="dd-lines"><span></span><span></span><span></span><span class="s"></span><span></span><span></span><span class="s"></span></div>' + (mark ? '<img class="dd-wm" src="' + src + '" alt="">' : "") + '</div>';
  }
  window.AHDocumentDesigns = { designs: DESIGNS, accents: ACCENTS, page: page };
})();
