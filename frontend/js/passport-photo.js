/* =============================================================================
   js/passport-photo.js  -  passport photographs reduced to 10 KB or less (V19.3).
   Every passport photo is resized in high-quality steps, lightly sharpened, and
   saved as the largest, clearest JPEG that fits in 10 KB, before it is uploaded.
   AHPassport.compress(file) -> Promise<Blob>  (blob.width / blob.height / blob.quality set)
   ============================================================================= */
(function () {
  "use strict";
  var MAX_BYTES = 10 * 1024, MAX_INPUT = 15 * 1024 * 1024, MIN_SIDE = 200;
  var SIDES = [420, 390, 360, 330, 300, 276, 252, 228, 204, 180];

  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file, { imageOrientation: "from-image" }).catch(function () { return viaImg(file); });
    }
    return viaImg(file);
  }
  function viaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("That file could not be read as an image. Please choose another photograph.")); };
      img.src = url;
    });
  }
  // Halve the picture step by step (sharper than one large jump), then draw the final size.
  function resize(src, w0, h0, w, h) {
    var cur = src, cw = w0, ch = h0;
    while (cw / 2 >= w * 1.15) {
      var c = document.createElement("canvas"); c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
      var g = c.getContext("2d"); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(cur, 0, 0, c.width, c.height);
      cur = c; cw = c.width; ch = c.height;
    }
    var out = document.createElement("canvas"); out.width = w; out.height = h;
    var o = out.getContext("2d"); o.imageSmoothingEnabled = true; o.imageSmoothingQuality = "high";
    o.fillStyle = "#fff"; o.fillRect(0, 0, w, h); o.drawImage(cur, 0, 0, w, h);
    sharpen(o, w, h, 0.32);
    return out;
  }
  // A light unsharp mask restores the edge detail that resizing softens.
  function sharpen(g, w, h, amount) {
    var img; try { img = g.getImageData(0, 0, w, h); } catch (e) { return; }
    var d = img.data, src = new Uint8ClampedArray(d), row = w * 4;
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var i = y * row + x * 4;
        for (var k = 0; k < 3; k++) {
          var c = src[i + k], blur = (src[i + k - 4] + src[i + k + 4] + src[i + k - row] + src[i + k + row]) / 4;
          d[i + k] = c + amount * (c - blur);
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
  // toDataURL is synchronous and much faster than toBlob in many browsers, which matters
  // because the best size is found by encoding the picture several times.
  function toJpeg(canvas, q) {
    try {
      var url = canvas.toDataURL("image/jpeg", q), bin = atob(url.slice(url.indexOf(",") + 1)), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      return Promise.resolve(new Blob([u8], { type: "image/jpeg" }));
    } catch (e) { return new Promise(function (resolve) { canvas.toBlob(resolve, "image/jpeg", q); }); }
  }
  // The highest quality (0.38 - 0.92) whose JPEG still fits in MAX_BYTES, or null.
  async function bestFit(canvas) {
    var lo = 0.38, hi = 0.92, best = null, bestQ = 0;
    var top = await toJpeg(canvas, hi); if (!top) throw new Error("Your browser could not process that photo. Please try another photo or browser.");
    if (top.size <= MAX_BYTES) return { blob: top, q: hi };
    for (var i = 0; i < 6; i++) {
      var mid = (lo + hi) / 2, b = await toJpeg(canvas, mid);
      if (b && b.size <= MAX_BYTES) { best = b; bestQ = mid; lo = mid; } else hi = mid;
    }
    return best ? { blob: best, q: bestQ } : null;
  }

  async function compress(file) {
    if (!file) throw new Error("Choose a passport photograph.");
    if (!/^image\/(jpeg|png)$/i.test(file.type)) throw new Error("Please upload a JPEG or PNG photograph.");
    if (file.size > MAX_INPUT) throw new Error("That photo is too large. Please choose one under 15 MB.");
    var src = await decode(file), w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight;
    try {
      if (!w0 || !h0) throw new Error("That file could not be read as an image. Please choose another photograph.");
      if (Math.min(w0, h0) < MIN_SIDE) throw new Error("That photo is too small. Use one at least " + MIN_SIDE + " pixels wide and tall.");
      // Binary search over the sizes for the largest picture that stays clear (quality 0.62 or better).
      var fallback = null, best = null, lo = 0, hi = SIDES.length - 1;
      var attempt = async function (i) {
        var scale = Math.min(1, SIDES[i] / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
        var fit = await bestFit(resize(src, w0, h0, w, h));
        if (fit) { fit.blob.width = w; fit.blob.height = h; fit.blob.quality = Math.round(fit.q * 100) / 100; if (!fallback || fit.q > fallback.quality) fallback = fit.blob; }
        return fit;
      };
      while (lo <= hi) {
        var mid = (lo + hi) >> 1, fit = await attempt(mid);
        if (fit && fit.q >= 0.62) { best = fit.blob; hi = mid - 1; } else lo = mid + 1;
      }
      if (best) return best;
      if (fallback) return fallback;
      throw new Error("That photo could not be reduced to 10 KB. Please choose a plainer, well-lit photograph.");
    } finally { if (src && src.close) src.close(); }
  }
  window.AHPassport = { compress: compress, MAX_BYTES: MAX_BYTES };
})();
