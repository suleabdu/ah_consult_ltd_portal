/* =============================================================================
   js/password-change-guard.js  -  choosing your own password.
   Staff accounts created by the super administrator carry user_metadata
   must_change_password=true: this shows a dialog that asks the person to choose
   their own password, then clears the flag. Students are never forced: their
   first password is their student ID, and they open the same dialog from their
   profile with AHPasswordGuard.open({ onSaved }).
   ============================================================================= */
(function () {
  "use strict";
  var shown = false, checked = false;
  function client() { return window.AHPortalClient || window.sb || window.supabaseClient || null; }
  async function check() {
    if (shown) return;
    var cfg = window.APPLY_CONFIG, lib = window.supabase;
    var sb = client(); if (!sb && lib && cfg && cfg.SUPABASE_URL) { try { sb = lib.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { return; } }
    if (!sb || !sb.auth) return;
    // The saved session is enough here; asking the server again only slowed the first screen.
    var u = await sb.auth.getSession().catch(function () { return null; }), user = u && u.data && u.data.session && u.data.session.user;
    if (user) checked = true;
    if (!user || !user.user_metadata || user.user_metadata.must_change_password !== true) return;
    shown = true; show(sb, user);
  }
  function styles() {
    if (document.querySelector('link[data-pcg-css]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/css/password-guard.css?v=1"; l.setAttribute("data-pcg-css", ""); document.head.appendChild(l);
  }
  // opt.onSaved is set when a signed-in student changes the password from the profile: the dialog can then be cancelled.
  function show(sb, user, opt) {
    var own = !!opt, from = document.activeElement;
    styles();
    var m = document.createElement("div"); m.className = "mdl pcg";
    var temp = user.user_metadata && (user.user_metadata.created_from || user.user_metadata.manual_import || user.user_metadata.temporary_password_set_at);
    m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true" aria-labelledby="pcgTitle" novalidate><h3 id="pcgTitle">' + (own ? "Change your password" : "Choose your own password") + '</h3><p class="sub">' + (own ? "Choose a password only you know. You will use it, with your email address, from now on." : temp ? "Welcome to the Student Hub. You signed in with the temporary password from the training office. Choose your own password now; you will use it from now on." : "Your account was set up by an administrator. Before you continue, replace the temporary password with one only you know.") + '</p>' +
      '<label class="f">New password<input class="in" name="a" type="password" minlength="10" maxlength="72" autocomplete="new-password" required data-no-suggest></label>' +
      '<label class="f">Confirm new password<input class="in" name="b" type="password" minlength="10" maxlength="72" autocomplete="new-password" required data-no-suggest></label>' +
      '<p class="sub">At least 10 characters, with letters and numbers. Do not use your student ID.</p><p class="acc-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Save password</button>' + (own ? '<button class="btn g" type="button" data-pcg-cancel>Cancel</button>' : "") + '</div></form>';
    document.body.appendChild(m);
    var f = m.querySelector("form"), err = f.querySelector(".acc-err"); f.elements.a.focus();
    var shut = function () { m.remove(); document.removeEventListener("keydown", key); if (from && from.focus) from.focus(); }, key = function (e) { if (e.key === "Escape") shut(); };
    if (own) { f.querySelector("[data-pcg-cancel]").onclick = shut; document.addEventListener("keydown", key); }
    f.onsubmit = async function (e) {
      e.preventDefault(); var a = f.elements.a.value, b = f.elements.b.value;
      var bad = a.length < 10 ? "Use at least 10 characters." : !/[A-Za-z]/.test(a) || !/[0-9]/.test(a) ? "Use both letters and numbers." : a !== b ? "The two passwords do not match." : "";
      if (bad) { err.textContent = bad; err.hidden = false; return; }
      var btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Saving…";
      var r = await sb.auth.updateUser({ password: a, data: { must_change_password: false } });
      if (r.error) { err.textContent = /different|same/i.test(r.error.message) ? "Choose a password different from the temporary one." : "Could not save the password. Try again."; err.hidden = false; btn.disabled = false; btn.textContent = "Save password"; return; }
      if (own) { shut(); if (opt.onSaved) opt.onSaved(); return; }
      // Next steps, so a new student knows exactly where to go.
      var onPortal = /portal\.html|\/portal(\b|$)/.test(location.pathname);
      f.innerHTML = '<h3 id="pcgTitle">Your password is saved</h3><p class="sub">From now on, sign in with your email address and the password you just chose.</p>' +
        '<div class="pcg-next">' + (temp ? '<a class="btn" href="/portal#results">View my results</a>' : "") + '<button class="btn' + (temp ? " g" : "") + '" type="button" data-pcg-close>' + (onPortal ? "Go to my dashboard" : "Continue") + '</button></div>';
      f.querySelector("[data-pcg-close]").onclick = function () { m.remove(); };
      (f.querySelector("a") || f.querySelector("[data-pcg-close]")).focus();
    };
  }
  async function open(opt) {
    var sb = (opt && opt.sb) || client(), r = sb && await sb.auth.getSession(), user = r && r.data && r.data.session && r.data.session.user;
    if (user && !document.querySelector(".pcg")) show(sb, user, opt || {});
  }
  window.AHPasswordGuard = { check: check, open: open };
  var tries = 0, iv = setInterval(function () { tries++; check(); if (checked || tries > 8) clearInterval(iv); }, 1500);
})();
