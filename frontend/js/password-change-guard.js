/* =============================================================================
   js/password-change-guard.js  -  first sign-in password change.
   Accounts created by the super administrator carry user_metadata
   must_change_password=true. On portal pages, this shows a dialog that asks
   the person to choose their own password, then clears the flag.
   ============================================================================= */
(function () {
  "use strict";
  var shown = false;
  function client() { return window.AHPortalClient || window.sb || window.supabaseClient || null; }
  async function check() {
    if (shown) return;
    var cfg = window.APPLY_CONFIG, lib = window.supabase;
    var sb = client(); if (!sb && lib && cfg && cfg.SUPABASE_URL) { try { sb = lib.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY); } catch (e) { return; } }
    if (!sb || !sb.auth) return;
    var u = await sb.auth.getUser().catch(function () { return null; }), user = u && u.data && u.data.user;
    if (!user || !user.user_metadata || user.user_metadata.must_change_password !== true) return;
    shown = true; show(sb, user);
  }
  function styles() {
    if (document.querySelector('link[data-pcg-css]')) return;
    var l = document.createElement("link"); l.rel = "stylesheet"; l.href = "css/password-guard.css?v=1"; l.setAttribute("data-pcg-css", ""); document.head.appendChild(l);
  }
  function show(sb, user) {
    styles();
    var m = document.createElement("div"); m.className = "mdl pcg";
    var temp = user.user_metadata && (user.user_metadata.created_from || user.user_metadata.manual_import || user.user_metadata.temporary_password_set_at);
    m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true" aria-labelledby="pcgTitle" novalidate><h3 id="pcgTitle">Choose your own password</h3><p class="sub">' + (temp ? "Welcome to the Student Hub. You signed in with the temporary password from the training office. Choose your own password now; you will use it from now on." : "Your account was set up by an administrator. Before you continue, replace the temporary password with one only you know.") + '</p>' +
      '<label class="f">New password<input class="in" name="a" type="password" minlength="10" maxlength="72" autocomplete="new-password" required data-no-suggest></label>' +
      '<label class="f">Confirm new password<input class="in" name="b" type="password" minlength="10" maxlength="72" autocomplete="new-password" required data-no-suggest></label>' +
      '<p class="sub">At least 10 characters, with letters and numbers. Do not reuse 12345678.</p><p class="acc-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Save password</button></div></form>';
    document.body.appendChild(m);
    var f = m.querySelector("form"), err = f.querySelector(".acc-err"); f.elements.a.focus();
    f.onsubmit = async function (e) {
      e.preventDefault(); var a = f.elements.a.value, b = f.elements.b.value;
      var bad = a.length < 10 ? "Use at least 10 characters." : !/[A-Za-z]/.test(a) || !/[0-9]/.test(a) ? "Use both letters and numbers." : a !== b ? "The two passwords do not match." : "";
      if (bad) { err.textContent = bad; err.hidden = false; return; }
      var btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Saving…";
      var r = await sb.auth.updateUser({ password: a, data: { must_change_password: false } });
      if (r.error) { err.textContent = /different|same/i.test(r.error.message) ? "Choose a password different from the temporary one." : "Could not save the password. Try again."; err.hidden = false; btn.disabled = false; btn.textContent = "Save password"; return; }
      // Next steps, so a new student knows exactly where to go.
      var onPortal = /portal\.html|\/portal(\b|$)/.test(location.pathname);
      f.innerHTML = '<h3 id="pcgTitle">Your password is saved</h3><p class="sub">From now on, sign in with your email address and the password you just chose.</p>' +
        '<div class="pcg-next">' + (temp ? '<a class="btn" href="portal.html#results">View my results</a>' : "") + '<button class="btn' + (temp ? " g" : "") + '" type="button" data-pcg-close>' + (onPortal ? "Go to my dashboard" : "Continue") + '</button></div>';
      f.querySelector("[data-pcg-close]").onclick = function () { m.remove(); };
      (f.querySelector("a") || f.querySelector("[data-pcg-close]")).focus();
    };
  }
  window.AHPasswordGuard = { check: check };
  var tries = 0, iv = setInterval(function () { tries++; check(); if (shown || tries > 8) clearInterval(iv); }, 1500);
})();
