/* =============================================================================
   js/document-designs.js  -  Document design gallery for Document Designer.

   Shows each available document design as a live miniature A4 page using the
   letterhead name, tagline, address, contact details and logo, so the
   super administrator can pick a design and accent colour visually. The
   underlying <select> fields stay the source of truth for saving.
   AHDocumentDesigns.mount({ root, fields, logo: () => url }) / .refresh()
   ============================================================================= */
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
  var ACCENTS = { brand_orange: "#c73d0d", navy: "#1e3a8a", royal_blue: "#1d4ed8", emerald: "#047857", burgundy: "#881337", charcoal: "#374151" };
  var state = null;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // The last word is orange and the words before it are charcoal, as on the documents.
  function word(name) { var w = (String(name || "").trim() || "Student Hub").split(/\s+/), last = w.pop(); return (w.length ? "<span>" + esc(w.join(" ")) + "</span> " : "") + "<em>" + esc(last) + "</em>"; }
  function page(design, f, logo, small) {
    var accent = ACCENTS[f.accent_color.value] || ACCENTS.brand_orange, center = f.header_alignment.value === "center";
    var contact = [f.phone.value, f.email.value, f.website && f.website.value].filter(Boolean).join(" · ");
    var src = logo ? esc(logo) : "/assets/brand/student-hub-mark.svg", mark = f.show_watermark.value !== "false" && design !== "native";
    return '<div class="dd-page dd-' + design + (center ? " is-center" : "") + (small ? " is-small" : "") + '" style="--acc:' + accent + '">' +
      '<div class="dd-head">' + '<img src="' + src + '" alt="">' + '<div><b class="hub-word">' + word(f.letterhead_name && f.letterhead_name.value) + "</b><i>" + esc(f.organisation_tagline.value) + "</i><small>" + esc(f.postal_address.value) + "</small><small>" + esc(contact) + "</small></div></div>" +
      '<div class="dd-rule"></div><div class="dd-title">' + (small ? "" : "LETTER OF ADMISSION") + '</div><div class="dd-lines"><span></span><span></span><span></span><span class="s"></span><span></span><span></span><span class="s"></span></div>' + (mark ? '<img class="dd-wm" src="' + src + '" alt="">' : "") + '</div>';
  }
  function render() {
    if (!state) return;
    var f = state.fields, logo = state.logo ? state.logo() : "", cur = f.stationery_style.value;
    state.root.innerHTML = '<div class="dd-wrap"><div class="dd-gallery" role="radiogroup" aria-label="Document design">' + DESIGNS.map(function (d) {
      return '<button type="button" role="radio" aria-checked="' + (d[0] === cur) + '" class="dd-card" data-design="' + d[0] + '">' + page(d[0], f, logo, true) + "<span><b>" + esc(d[1]) + "</b><small>" + esc(d[2]) + "</small></span></button>";
    }).join("") + '</div><div class="dd-preview"><div class="dd-preview-head"><b>Live preview</b><div class="dd-swatches" role="radiogroup" aria-label="Accent colour">' + Object.keys(ACCENTS).map(function (k) {
      return '<button type="button" role="radio" aria-checked="' + (k === f.accent_color.value) + '" aria-label="' + esc(k.replace("_", " ")) + '" data-accent="' + k + '" style="background:' + ACCENTS[k] + '"></button>';
    }).join("") + "</div></div>" + page(cur, f, logo, false) + '<p class="sub">Every official document (admission letters, receipts, statements and exam result slips) uses the published design, letterhead name, logo and address automatically. Press <b>Save draft</b>, then <b>Publish as default</b>. Documents already issued are not changed.</p></div></div>';
    state.root.querySelectorAll("[data-design]").forEach(function (b) { b.onclick = function () { f.stationery_style.value = b.dataset.design; render(); }; });
    state.root.querySelectorAll("[data-accent]").forEach(function (b) { b.onclick = function () { f.accent_color.value = b.dataset.accent; render(); }; });
  }
  function mount(o) {
    if (!o.root || !o.fields) return;
    state = o;
    Object.keys(o.fields).forEach(function (k) { var el = o.fields[k]; if (el) { el.addEventListener("input", render); el.addEventListener("change", render); } });
    var lp = document.getElementById("nativeLogoPreview"); if (lp && window.MutationObserver) new MutationObserver(function () { setTimeout(render, 50); }).observe(lp, { childList: true, subtree: true, attributes: true });
    render();
  }
  window.AHDocumentDesigns = { mount: mount, refresh: render, designs: DESIGNS, page: page };
})();
