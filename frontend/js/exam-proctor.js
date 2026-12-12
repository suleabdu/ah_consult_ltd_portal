/* =============================================================================
   js/exam-proctor.js  -  Exam Portal supervision (camera, microphone, focus).

   AHExamProctor.check(host, exam)   -> Promise<{stream, baseline, report}>
     Guides the candidate through: turn on camera and microphone, camera test,
     microphone test, background-noise check, speaker test and a "look straight
     at the camera" calibration, then the rules (the exam cannot be stopped
     once started; more than N warnings submits the exam automatically).
   AHExamProctor.watch({stream, baseline, onEvent}) -> { stop, preview }
     Live monitoring. Calls onEvent(kind) for: tab_hidden, window_blur,
     fullscreen_exit, face_missing, multiple_faces, looking_away, talking,
     noise, camera_off, copy_paste. The server counts warnings and decides when
     to submit; this file only detects and reports.

   Everything runs in the browser. No video or audio is recorded or uploaded:
   only the event name is sent. Face position uses the browser's FaceDetector
   where available, otherwise an on-device skin-region estimate calibrated to
   the candidate's own "looking straight" position.
   ============================================================================= */
(function () {
  "use strict";
  var W = 64, H = 48;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // ---------- frame analysis ----------
  function sampler(video) {
    var c = document.createElement("canvas"); c.width = W; c.height = H;
    var ctx = c.getContext("2d", { willReadFrequently: true });
    return function () {
      if (!video.videoWidth) return null;
      ctx.drawImage(video, 0, 0, W, H);
      var d = ctx.getImageData(0, 0, W, H).data, n = W * H, lum = 0, lum2 = 0, skin = 0, sx = 0, sy = 0;
      for (var i = 0, p = 0; i < n; i++, p += 4) {
        var r = d[p], g = d[p + 1], b = d[p + 2], y = 0.299 * r + 0.587 * g + 0.114 * b;
        lum += y; lum2 += y * y;
        var cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        if (y > 40 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) { skin++; sx += i % W; sy += Math.floor(i / W); }
      }
      var mean = lum / n;
      return { mean: mean, sd: Math.sqrt(Math.max(0, lum2 / n - mean * mean)), skin: skin / n, cx: skin ? sx / skin / W : 0.5, cy: skin ? sy / skin / H : 0.5 };
    };
  }
  function faceApi() { try { return "FaceDetector" in window ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 }) : null; } catch (e) { return null; } }
  async function faces(fd, video) {
    if (!fd) return null;
    try { var list = await fd.detect(video); return list.map(function (f) { var b = f.boundingBox; return { cx: (b.x + b.width / 2) / video.videoWidth, cy: (b.y + b.height / 2) / video.videoHeight, w: b.width / video.videoWidth }; }); }
    catch (e) { return null; }
  }
  // ---------- audio analysis ----------
  function listener(stream) {
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC || !stream.getAudioTracks().length) return null;
    var ac = new AC(), src = ac.createMediaStreamSource(stream), an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.3; src.connect(an);
    var buf = new Float32Array(an.fftSize), spec = new Uint8Array(an.frequencyBinCount), hz = ac.sampleRate / an.fftSize;
    return {
      ctx: ac,
      read: function () {
        an.getFloatTimeDomainData(buf); var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        var db = 20 * Math.log10(Math.sqrt(s / buf.length) + 1e-8);
        an.getByteFrequencyData(spec); var voice = 0, all = 0;
        for (var k = 1; k < spec.length; k++) { var f = k * hz; all += spec[k]; if (f >= 300 && f <= 3400) voice += spec[k]; }
        return { db: db, voiceRatio: all ? voice / all : 0 };
      },
      close: function () { try { ac.close(); } catch (e) { /* closed */ } }
    };
  }

  // ---------- device check ----------
  function check(host, exam) {
    return new Promise(function (resolve, reject) {
      var maxW = Number(exam.max_warnings != null ? exam.max_warnings : 2), stream = null, mic = null, raf = 0, baseline = null, report = {};
      var m = document.createElement("div"); m.className = "mdl px-mdl";
      m.innerHTML = '<div class="mbox px-box" role="dialog" aria-modal="true" aria-labelledby="pxTitle">' +
        '<div class="px-steps" aria-hidden="true"><span class="is-on">1 Camera &amp; microphone</span><span>2 Checks</span><span>3 Rules</span></div>' +
        '<h3 id="pxTitle">Set up your camera and microphone</h3>' +
        '<div data-step="1"><p>This exam is supervised. Before it begins you must <b>turn on your camera and microphone</b> and complete a short equipment check.</p>' +
        '<ul class="px-list"><li>Sit in a quiet, well-lit room, facing the camera with your whole face visible.</li><li>Close other tabs, apps and notifications.</li><li>Nothing is recorded or uploaded. Your browser checks for warning signs on this device only.</li></ul>' +
        '<p class="px-err" role="alert" hidden></p><div class="row"><button class="btn" type="button" data-allow>Turn on camera and microphone</button><button class="btn g" type="button" data-cancel>Cancel</button></div></div>' +
        '<div data-step="2" hidden><div class="px-grid"><div class="px-video"><video playsinline muted autoplay></video><div class="px-guide" aria-hidden="true"></div></div><ol class="px-checks">' +
        '<li data-c="camera"><b>Camera</b><span>Checking your picture…</span></li>' +
        '<li data-c="mic"><b>Microphone</b><span>Say your full name aloud.</span><meter min="0" max="100" value="0" class="px-meter" aria-label="Microphone level"></meter></li>' +
        '<li data-c="noise"><b>Background noise</b><span>Stay quiet, then press Measure.</span><button class="btn g s" type="button" data-noise>Measure (3 s)</button></li>' +
        '<li data-c="sound"><b>Sound</b><span>Play the test tone and confirm you hear it.</span><span class="row"><button class="btn g s" type="button" data-tone>Play tone</button><button class="btn g s" type="button" data-heard disabled>I heard it</button></span></li>' +
        '<li data-c="pose"><b>Position</b><span>Look straight at the screen with your face inside the frame, then press Calibrate.</span><button class="btn g s" type="button" data-pose>Calibrate</button></li>' +
        '</ol></div><div class="row"><button class="btn" type="button" data-next disabled>Continue</button><button class="btn g" type="button" data-cancel>Cancel</button></div></div>' +
        '<div data-step="3" hidden><div class="notice e px-final"><b>Once the exam starts it cannot be stopped or paused.</b> The timer keeps running until you submit or time runs out.</div>' +
        '<p>While you sit the exam, keep your camera and microphone on and stay in view. You will get a live warning if you:</p>' +
        '<ul class="px-list"><li>leave or switch away from the exam tab or window;</li><li>stand up or move out of the camera view;</li><li>look down or away from the screen for several seconds;</li><li>have someone else in view;</li><li>turn off or cover the camera, or try to copy or paste.</li></ul><p class="sub">Normal movement, small head turns, background noise and talking to yourself are <b>not</b> warnings.</p>' +
        '<div class="notice w">' + (exam.warning_action === "flag" ? "Every warning is recorded and shown to your tutor. " + (maxW ? "After <b>" + maxW + " warning" + (maxW > 1 ? "s" : "") + "</b>" : "Any incident") + " your attempt is <b>flagged for review</b>; the exam does not stop, so keep working." : maxW ? "You will be warned up to <b>" + maxW + " time" + (maxW > 1 ? "s" : "") + "</b>. If it happens <b>more than " + maxW + " time" + (maxW > 1 ? "s" : "") + "</b>, your exam is <b>submitted automatically</b>." : "Any suspicious activity <b>submits your exam automatically</b>.") + "</div>" +
        '<label class="ex-check"><input type="checkbox" data-agree> I understand the exam cannot be stopped once it starts, and I agree to be supervised under these rules.</label>' +
        '<div class="row"><button class="btn" type="button" data-start disabled>Start exam now</button><button class="btn g" type="button" data-cancel>Cancel</button></div></div></div>';
      host.appendChild(m);
      var $ = function (s) { return m.querySelector(s); }, step = function (n) { m.querySelectorAll("[data-step]").forEach(function (el) { el.hidden = el.getAttribute("data-step") !== String(n); }); m.querySelectorAll(".px-steps span").forEach(function (el, i) { el.classList.toggle("is-on", i < n); }); $("#pxTitle").textContent = ["Set up your camera and microphone", "Check your equipment", "Exam rules"][n - 1]; };
      var ok = { camera: false, mic: false, noise: false, sound: false, pose: false };
      var mark = function (k, good, text) { ok[k] = good; var li = m.querySelector('[data-c="' + k + '"]'); li.classList.toggle("is-ok", good); li.classList.toggle("is-bad", good === false && text != null); if (text) li.querySelector("span").textContent = text; $("[data-next]").disabled = !Object.keys(ok).every(function (x) { return ok[x]; }); };
      var cleanup = function () { cancelAnimationFrame(raf); if (mic) mic.close(); };
      var abort = function (msg) { cleanup(); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); m.remove(); reject(new Error(msg || "cancelled")); };
      m.querySelectorAll("[data-cancel]").forEach(function (b) { b.onclick = function () { abort("cancelled"); }; });
      $("[data-allow]").onclick = async function () {
        var err = $(".px-err"); err.hidden = true; this.disabled = true; this.textContent = "Waiting for permission…";
        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw Object.assign(new Error(), { name: "NotSupported" });
          stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } });
        } catch (e) {
          this.disabled = false; this.textContent = "Try again";
          err.textContent = e.name === "NotAllowedError" ? "Camera or microphone permission was blocked. Allow both in your browser's address bar (the camera icon), then press Try again." :
            e.name === "NotFoundError" ? "No camera or microphone was found. Connect them and press Try again." :
            e.name === "NotSupported" ? "This browser cannot use a camera here. Use an up-to-date Chrome, Edge, Firefox or Safari." : "The camera or microphone could not start. Close other apps using them and try again.";
          err.hidden = false; return;
        }
        step(2); var video = $("video"); video.srcObject = stream; await video.play().catch(function () {});
        mic = listener(stream); var look = sampler(video), fd = faceApi(), frames = 0, voiced = 0;
        var loop = async function () {
          frames++;
          if (frames % 10 === 0) {
            var s = look();
            if (s && !ok.camera) {
              if (s.mean < 25) mark("camera", false, "Your picture is too dark. Turn on a light in front of you.");
              else if (s.sd < 6) mark("camera", false, "The camera seems covered or frozen.");
              else { var f = await faces(fd, video); if (f && f.length === 0) mark("camera", false, "We cannot see your face. Move into the frame."); else mark("camera", true, "Camera is working" + (f ? " and your face is visible." : ".")); }
            }
          }
          if (mic) { var a = mic.read(), level = Math.max(0, Math.min(100, (a.db + 70) * 1.6)); $(".px-meter").value = level; if (level > 35) voiced++; if (voiced > 12 && !ok.mic) mark("mic", true, "Microphone is working."); }
          raf = requestAnimationFrame(loop);
        };
        if (!mic) mark("mic", false, "No microphone signal. Check that a microphone is connected.");
        raf = requestAnimationFrame(loop);
        $("[data-noise]").onclick = function () {
          if (!mic) return; var b = this, samples = []; b.disabled = true; b.textContent = "Measuring… stay quiet";
          var iv = setInterval(function () { samples.push(mic.read().db); }, 100);
          setTimeout(function () {
            clearInterval(iv); samples.sort(function (x, y) { return x - y; }); var floor = samples[Math.floor(samples.length / 2)] || -60; report.noise_db = Math.round(floor);
            b.disabled = false; b.textContent = "Measure again";
            if (floor > -32) mark("noise", false, "Too noisy (" + Math.round(floor) + " dB). Move somewhere quieter and measure again.");
            else mark("noise", true, floor > -45 ? "Acceptable, but a quieter room is better." : "Quiet. Good.");
            report.noise_floor = floor;
          }, 3000);
        };
        $("[data-tone]").onclick = function () {
          var AC = window.AudioContext || window.webkitAudioContext; if (!AC) { mark("sound", true, "Sound check skipped on this browser."); return; }
          var ac = new AC(), o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 660; g.gain.value = 0.15; o.connect(g); g.connect(ac.destination); o.start(); setTimeout(function () { o.stop(); ac.close(); }, 900);
          $("[data-heard]").disabled = false;
        };
        $("[data-heard]").onclick = function () { mark("sound", true, "Speakers or headphones are working."); };
        $("[data-pose]").onclick = async function () {
          var b = this, rows = [], f = null; b.disabled = true; b.textContent = "Hold still…";
          for (var i = 0; i < 8; i++) { await new Promise(function (r) { setTimeout(r, 150); }); var s = look(); if (s) rows.push(s); }
          f = await faces(fd, video); b.disabled = false; b.textContent = "Calibrate again";
          var skin = rows.reduce(function (n, s) { return n + s.skin; }, 0) / (rows.length || 1);
          if (f && f.length !== 1) return mark("pose", false, f.length ? "Only you should be in view." : "We cannot see your face. Move into the frame.");
          if (!f && skin < 0.03) return mark("pose", false, "We cannot see your face clearly. Improve the lighting and face the camera.");
          baseline = { skin: skin, cx: rows.reduce(function (n, s) { return n + s.cx; }, 0) / (rows.length || 1), cy: rows.reduce(function (n, s) { return n + s.cy; }, 0) / (rows.length || 1), face: f && f[0], noise: report.noise_floor != null ? report.noise_floor : -55 };
          mark("pose", true, "Calibrated. Keep this position during the exam.");
        };
      };
      $("[data-next]").onclick = function () { step(3); };
      $("[data-agree]").onchange = function () { $("[data-start]").disabled = !this.checked; };
      $("[data-start]").onclick = function () {
        cleanup(); report.camera = true; report.microphone = !!stream.getAudioTracks().length; report.face_api = !!faceApi(); report.checked_at = new Date().toISOString();
        if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
        m.remove(); resolve({ stream: stream, baseline: baseline, report: report });
      };
    });
  }

  // ---------- live monitoring ----------
  function watch(o) {
    var stream = o.stream, base = o.baseline || {}, on = true, last = {}, lastAny = 0, pickingFile = false, timers = [], started = Date.now();
    var preview = document.createElement("div"); preview.className = "px-cam"; preview.innerHTML = '<video playsinline muted autoplay></video><span class="px-dot" title="Camera on"></span>';
    document.body.appendChild(preview); var video = preview.querySelector("video"); video.srcObject = stream; video.play().catch(function () {});
    var report = function (kind) {
      if (!on) return; var t = Date.now();
      // Essential incidents only, and never in quick succession (the server also counts at most one per 10 s).
      if (t - started < 20000 && ["face_missing", "looking_away", "looking_down", "multiple_faces"].indexOf(kind) >= 0) return;
      if (t - (last[kind] || 0) < 30000 || t - lastAny < 15000) return;
      last[kind] = t; lastAny = t; o.onEvent(kind);
    };
    var look = sampler(video), fd = faceApi(), mic = null, streak = {};
    var sustained = function (key, cond, ms) { if (cond) { streak[key] = streak[key] || Date.now(); if (Date.now() - streak[key] >= ms) { streak[key] = 0; return true; } } else streak[key] = 0; return false; };
    timers.push(setInterval(async function () {
      if (!on) return;
      var vt = stream.getVideoTracks()[0];
      if (!vt || vt.readyState !== "live" || vt.muted) { if (sustained("cam", true, 3000)) report("camera_off"); return; }
      sustained("cam", false, 0);
      var s = look(); if (!s) return;
      var f = await faces(fd, video);
      if (f) {
        if (sustained("many", f.length > 1, 3000)) report("multiple_faces");
        else if (sustained("none", f.length === 0, 5000)) report("face_missing");          // stood up or walked away
        else if (f.length === 1 && base.face) {
          var dx = Math.abs(f[0].cx - base.face.cx), down = f[0].cy - base.face.cy;
          if (sustained("down", down > 0.18, 4000)) report("looking_down");                  // head down, e.g. at notes or a phone
          else if (sustained("away", dx > 0.3, 5000)) report("looking_away");                // turned well away from the screen
        }
      } else if (base.skin) {
        // Without face detection only a clearly empty frame counts (lighting changes are ignored).
        if (sustained("none", s.skin < base.skin * 0.15, 6000)) report("face_missing");
      }
    }, 700));
    // Sound is not monitored during the exam: talking and background noise are not warnings.
    var vis = function () { if (document.visibilityState === "hidden") report("tab_hidden"); };
    var blur = function () { if (!pickingFile && document.visibilityState === "visible") setTimeout(function () { if (!document.hasFocus() && !pickingFile && document.visibilityState === "visible") report("window_blur"); }, 2500); };
    var fs = function () {}; // Leaving full screen alone is not a warning (it often happens by accident on phones).
    var clip = function (e) { e.preventDefault(); report("copy_paste"); };
    var file = function (e) { if (e.target && e.target.type === "file") { pickingFile = true; setTimeout(function () { pickingFile = false; }, 60000); } };
    var back = function () { pickingFile = false; };
    document.addEventListener("visibilitychange", vis); window.addEventListener("blur", blur); document.addEventListener("fullscreenchange", fs);
    ["copy", "cut", "paste"].forEach(function (t) { document.addEventListener(t, clip); }); document.addEventListener("click", file, true); document.addEventListener("change", back, true);
    stream.getTracks().forEach(function (t) { t.addEventListener("ended", function () { report("camera_off"); }); });
    return {
      preview: preview,
      stop: function () {
        on = false; timers.forEach(clearInterval); if (mic) mic.close();
        document.removeEventListener("visibilitychange", vis); window.removeEventListener("blur", blur); document.removeEventListener("fullscreenchange", fs);
        ["copy", "cut", "paste"].forEach(function (t) { document.removeEventListener(t, clip); }); document.removeEventListener("click", file, true); document.removeEventListener("change", back, true);
        stream.getTracks().forEach(function (t) { t.stop(); }); preview.remove();
        if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
      }
    };
  }
  // Live warning banner shown over the exam.
  function warn(info) {
    var old = document.querySelector(".px-warn"); if (old) old.remove();
    var max = Number(info.max_warnings), n = Number(info.warnings), left = max - n, flag = info.warning_action === "flag";
    var b = document.createElement("div"); b.className = "px-warn" + (left <= 0 ? " is-last" : ""); b.setAttribute("role", "alert");
    b.innerHTML = '<div><b>Warning ' + n + (flag ? "" : " of " + max) + ":</b> " + esc(info.label || "Suspicious activity detected") + ".<br>" +
      (flag ? (n > max ? "<b>Your attempt has been flagged for your tutor to review.</b> The exam continues: return to it now." : "Return to the exam and face the camera. Warnings are recorded; after " + max + " your attempt is flagged for review.") : left > 0 ? "Return to the exam and face the camera. If this happens <b>more than " + max + " time" + (max > 1 ? "s" : "") + "</b>, your exam will be submitted automatically." : "<b>This is your final warning.</b> One more and your exam will be submitted automatically.") +
      '</div><button class="btn s" type="button">I understand</button>';
    document.body.appendChild(b); b.querySelector("button").onclick = function () { b.remove(); if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function () {}); };
    b.querySelector("button").focus();
  }
  window.AHExamProctor = { check: check, watch: watch, warn: warn };
})();
