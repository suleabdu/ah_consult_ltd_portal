/* =============================================================================
   js/admin-accounts.js  -  "Create account" for the super administrator.
   AHAdminAccounts.mount({ root, sb, toast, esc, roles: [{code,name}], onCreated })
   Calls the admin-create-user Edge Function, which re-checks is_admin().
   ============================================================================= */
(function () {
  "use strict";
  function strength(pw) {
    var s = 0; if (pw.length >= 10) s++; if (pw.length >= 14) s++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++; if (/[0-9]/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw)) s++;
    return s <= 2 ? ["Weak", "bad"] : s === 3 ? ["Fair", "wait"] : ["Strong", "ok"];
  }
  function generate() {
    var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789", out = "", a = new Uint32Array(14);
    crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) out += chars[a[i] % chars.length];
    return out.slice(0, 5) + "-" + out.slice(5, 10) + "-" + out.slice(10) + (Math.floor(Math.random() * 90) + 10);
  }
  function mount(o) {
    var root = o.root, sb = o.sb, toast = o.toast, esc = o.esc, roles = (o.roles || []).filter(function (r) { return r.code; });
    root.innerHTML = '<div class="panel acc-panel"><div class="acc-head"><div><h3>Create an account</h3><p class="sub">Create a staff or student account and set its password, in addition to self-registration and invitations. Share the password privately; the person is asked to change it when they first sign in.</p></div><button class="btn" type="button" data-acc-open>Create account</button></div></div>';
    root.querySelector("[data-acc-open]").onclick = open;
    function open() {
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox acc-form" role="dialog" aria-modal="true" aria-labelledby="accTitle" novalidate><h3 id="accTitle">Create an account</h3>' +
        '<fieldset class="acc-kind"><legend class="sr-only">Account type</legend><label><input type="radio" name="kind" value="staff" checked> <b>Staff</b><small>Tutor, coordinator, finance, HR and other staff roles. Approved immediately.</small></label><label><input type="radio" name="kind" value="student"> <b>Student</b><small>A Student Hub account that can sign in to apply or continue an application.</small></label></fieldset>' +
        '<div class="acc-grid"><label class="f">Full name<input class="in" name="fullName" maxlength="160" autocomplete="off" required></label>' +
        '<label class="f">Email address<input class="in" name="email" type="email" maxlength="254" autocomplete="off" required></label>' +
        '<label class="f">Phone (optional)<input class="in" name="phone" type="tel" maxlength="20" autocomplete="off" placeholder="0803 000 0000"></label>' +
        '<label class="f" data-role>Role<select class="in" name="role">' + roles.map(function (r) { return '<option value="' + esc(r.code) + '"' + (r.code === "tutor" ? " selected" : "") + ">" + esc(r.name) + "</option>"; }).join("") + "</select></label>" +
        '<div class="f acc-wide">Password<div class="acc-pw"><input class="in" name="password" type="password" minlength="10" maxlength="72" autocomplete="new-password" required data-no-suggest><button class="btn g s" type="button" data-show>Show</button><button class="btn g s" type="button" data-gen>Generate</button><button class="btn g s" type="button" data-copy>Copy</button></div><small class="acc-meter" aria-live="polite">At least 10 characters, with letters and numbers.</small></div>' +
        '<label class="acc-check acc-wide"><input type="checkbox" name="mustChange" checked> Ask them to choose a new password when they first sign in (recommended)</label></div>' +
        '<p class="acc-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Create account</button><button class="btn g" type="button" data-cancel>Cancel</button></div></form>';
      document.body.appendChild(m);
      var f = m.querySelector("form"), pw = f.elements.password, meter = f.querySelector(".acc-meter"), err = f.querySelector(".acc-err");
      var sync = function () { f.querySelector("[data-role]").hidden = f.elements.kind.value !== "staff"; };
      f.querySelectorAll('input[name="kind"]').forEach(function (r) { r.onchange = sync; }); sync();
      pw.oninput = function () { if (!pw.value) { meter.textContent = "At least 10 characters, with letters and numbers."; meter.className = "acc-meter"; return; } var s = strength(pw.value); meter.textContent = "Strength: " + s[0]; meter.className = "acc-meter pill " + s[1]; };
      f.querySelector("[data-show]").onclick = function () { pw.type = pw.type === "password" ? "text" : "password"; this.textContent = pw.type === "password" ? "Show" : "Hide"; };
      f.querySelector("[data-gen]").onclick = function () { pw.value = generate(); pw.type = "text"; f.querySelector("[data-show]").textContent = "Hide"; pw.oninput(); };
      f.querySelector("[data-copy]").onclick = function () { if (!pw.value) return; navigator.clipboard.writeText(pw.value).then(function () { toast("Password copied. Share it privately."); }); };
      var close = function () { m.remove(); };
      f.querySelector("[data-cancel]").onclick = close;
      m.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
      f.elements.fullName.focus();
      f.onsubmit = async function (e) {
        e.preventDefault(); err.hidden = true;
        var btn = f.querySelector('button[type="submit"]'); btn.disabled = true; btn.textContent = "Creating…";
        try {
          var s = await sb.auth.getSession(), token = s.data.session && s.data.session.access_token, cfg = window.APPLY_CONFIG || {};
          var r = await fetch(cfg.SUPABASE_URL + "/functions/v1/admin-create-user", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, apikey: cfg.SUPABASE_ANON_KEY },
            body: JSON.stringify({ kind: f.elements.kind.value, fullName: f.elements.fullName.value, email: f.elements.email.value, phone: f.elements.phone.value, role: f.elements.role.value, password: pw.value, mustChangePassword: f.elements.mustChange.checked }) });
          var out = await r.json().catch(function () { return {}; });
          if (!r.ok) throw new Error(out.error || "The account could not be created.");
          close(); toast(out.message || "Account created."); if (o.onCreated) o.onCreated(out);
        } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; btn.textContent = "Create account"; }
      };
    }
  }
  window.AHAdminAccounts = { mount: mount };
})();
