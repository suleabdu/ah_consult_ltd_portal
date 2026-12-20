/* =============================================================================
   js/staff-two-factor.js  -  V20.0 "Two-factor sign-in for staff" panel
   (Admin dashboard > Users & accounts).
   Two-factor sign-in stays OPTIONAL for staff (owner decision): this panel only
   - shows which approved staff have set up an authenticator app, and
   - resets a lost authenticator for someone else (admin-settings "mfa_reset"),
     so they can set up a new one at their next sign-in.
   window.AHStaffTwoFactor.mount({root, sb, api, toast, esc, me})
   ============================================================================= */
(function () {
  "use strict";
  var ROLE = { administrator: "Administrator", registrar: "Registrar", finance: "Finance", academic: "Academic", hr: "HR", operations: "Operations", tutor: "Tutor", viewer: "Viewer" };
  function day(v) { try { return new Date(v).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; } }

  async function load(o) {
    var res = await Promise.all([o.sb.rpc("staff_two_factor_status"), o.sb.auth.mfa.getAuthenticatorAssuranceLevel()]);
    if (res[0].error) throw new Error(res[0].error.message);
    return { staff: res[0].data || [], verified: !!(res[1].data && res[1].data.currentLevel === "aal2") };
  }

  function render(o, st) {
    var e = o.esc, missing = st.staff.filter(function (s) { return !s.has_authenticator; }).length;
    var rows = st.staff.map(function (s) {
      var self = o.me && s.staff_id === o.me.id;
      return '<li class="tf-row"><div class="tf-who"><b>' + e(s.full_name) + (self ? " <small>(you)</small>" : "") + "</b><small>" + e(ROLE[s.role] || s.role) + " · " + e(s.email) + "</small></div>" +
        '<div class="tf-state">' + (s.has_authenticator
          ? '<span class="pill ok">Set up</span><small>since ' + e(day(s.authenticator_added)) + "</small>"
          : '<span class="pill none">Not set up</span>') + "</div>" +
        '<div class="tf-act">' + (s.has_authenticator && !self ? '<button type="button" class="btn s g" data-tf-reset="' + e(s.staff_id) + '" data-tf-name="' + e(s.full_name) + '">Reset</button>' : "") + "</div></li>";
    }).join("");
    var done = st.staff.length - missing;
    o.root.innerHTML = '<div class="panel tf-panel" style="margin-top:16px">' +
      '<div class="row" style="margin:0 0 8px;align-items:center;flex-wrap:wrap;gap:8px"><h3 style="margin:0">Two-factor sign-in for staff</h3><span class="sp"></span>' +
      '<span class="pill none">Optional</span></div>' +
      '<p class="sub" style="margin:0 0 8px">Staff can confirm each sign-in with a six-digit code from an authenticator app on their phone, so a stolen password alone cannot open staff pages. It is offered at sign-in and can be skipped. ' +
      e(done + " of " + st.staff.length + " staff have set it up.") + "</p>" +
      (st.verified ? "" : '<p class="sub tf-note">To reset someone else\'s authenticator, sign in with your own authenticator code first.</p>') +
      '<ul class="tf-list">' + rows + "</ul></div>";

    Array.prototype.forEach.call(o.root.querySelectorAll("[data-tf-reset]"), function (b) {
      b.onclick = async function () {
        var name = b.getAttribute("data-tf-name");
        if (!window.confirm("Reset the authenticator for " + name + "? They will set up a new one at their next sign-in.")) return;
        b.disabled = true;
        try { await o.api("admin-settings", { action: "mfa_reset", staff_id: b.getAttribute("data-tf-reset") }); o.toast("Authenticator reset for " + name + "."); }
        catch (err) { o.toast(err && err.message ? err.message : "The authenticator could not be reset.", 1); }
        refresh(o);
      };
    });
  }

  async function refresh(o) {
    try { render(o, await load(o)); }
    catch (e) { o.root.innerHTML = '<div class="panel" style="margin-top:16px"><h3>Two-factor sign-in for staff</h3><p class="sub">Two-factor status could not be loaded. ' + o.esc(e && e.message ? e.message : "") + "</p></div>"; }
  }

  function styles() {
    if (document.getElementById("tf-css")) return;
    var st = document.createElement("style"); st.id = "tf-css";
    st.textContent = ".tf-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:8px}" +
      ".tf-row{display:grid;grid-template-columns:1fr auto auto;gap:6px 14px;align-items:center;padding:10px 12px;border:1px solid var(--line,#e5e7eb);border-radius:10px}" +
      ".tf-who{display:flex;flex-direction:column;min-width:0}.tf-who small{color:var(--muted,#6b7280);overflow-wrap:anywhere}" +
      ".tf-state{display:flex;flex-direction:column;align-items:flex-start;gap:2px}.tf-state small{color:var(--muted,#6b7280)}" +
      "" +
      "@media (max-width:560px){.tf-row{grid-template-columns:1fr auto}.tf-act{grid-column:1/-1}.tf-act .btn{width:100%;min-height:44px}}";
    document.head.appendChild(st);
  }

  window.AHStaffTwoFactor = { mount: function (o) { if (!o || !o.root || !o.sb) return; styles(); o.root.innerHTML = '<div class="panel" style="margin-top:16px"><p class="sub">Loading two-factor status…</p></div>'; refresh(o); } };
})();
