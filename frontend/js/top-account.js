/* js/top-account.js  -  the account menu in the dashboard top bar.
   Dashboards (admin, tutor, student, HR) draw a dark top bar with the signed-in name,
   "Public site", "Appearance" and "Sign out" side by side, which crowds the bar and on
   phones squeezes the search box. This script gathers them into one account button
   (initials, name and role). Its menu opens as a row inside the bar and pushes the page
   down, so it never covers anything. The original controls are moved, not copied, so
   every handler the page attached keeps working. Bars drawn later (after sign-in) are
   picked up as they appear. */
(function () {
  "use strict";
  var seq = 0;
  function initials(name) {
    var p = String(name || "").replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
    if (!p.length) return "";
    return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
  }
  function who(me) {
    if (!me) return { name: "", role: "" };
    var roleEl = me.querySelector(".role"), role = roleEl ? roleEl.textContent.trim() : "";
    var name = me.textContent.replace(role, "").replace(/\s+/g, " ").trim();
    return { name: name, role: role };
  }
  function build(top) {
    if (!top || top.getAttribute("data-ta") === "1") return;
    if (top.querySelector("#settingsWrap")) return;          // the application portal has its own account menu
    var so = top.querySelector("#so"); if (!so) return;
    top.setAttribute("data-ta", "1");
    var id = "taPanel" + (++seq), me = top.querySelector(".me");
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "ta-btn"; btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", id);
    btn.innerHTML = '<span class="ta-av" aria-hidden="true"></span><span class="ta-id"><span class="ta-name"></span><span class="ta-role"></span></span><span class="ta-sr">, account menu</span><span class="ta-caret" aria-hidden="true"></span>';
    var panel = document.createElement("div");
    panel.className = "ta-panel"; panel.id = id; panel.hidden = true; panel.setAttribute("role", "group"); panel.setAttribute("aria-label", "Account");
    panel.innerHTML = '<div class="ta-who"><span class="ta-av ta-av-lg" aria-hidden="true"></span><span><b class="ta-name"></b><small class="ta-role"></small></span></div><div class="ta-items"></div>';
    var items = panel.querySelector(".ta-items");
    so.parentNode.insertBefore(btn, so);
    [].forEach.call(top.querySelectorAll('a[href="/"], [data-ah-appearance], [data-my-signature], [data-my-details]'), function (el) { items.appendChild(el); });
    items.appendChild(so);
    top.appendChild(panel);

    function sync() {
      var w = who(me), name = w.name || "Account";
      [].forEach.call(top.querySelectorAll(".ta-name"), function (n) { n.textContent = name; });
      [].forEach.call(top.querySelectorAll(".ta-role"), function (n) { n.textContent = w.role; n.hidden = !w.role; });
      [].forEach.call(top.querySelectorAll(".ta-av"), function (n) { n.textContent = initials(w.name) || "•"; });
      btn.removeAttribute("aria-label"); // the name comes from the visible name and role plus a hidden ", account menu" (WCAG 2.5.3)
    }
    function set(open) { panel.hidden = !open; btn.setAttribute("aria-expanded", String(open)); top.classList.toggle("ta-open", open); }
    btn.addEventListener("click", function () { set(panel.hidden); });
    items.addEventListener("click", function (e) { if (e.target.closest("a,button")) setTimeout(function () { set(false); }, 0); });
    top.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) { set(false); btn.focus(); } });
    document.addEventListener("click", function (e) { if (!panel.hidden && !top.contains(e.target)) set(false); });
    sync();
    if (me && window.MutationObserver) new MutationObserver(sync).observe(me, { childList: true, characterData: true, subtree: true });
  }
  function scan() { [].forEach.call(document.querySelectorAll("header.top"), build); }
  function init() {
    scan();
    if (window.MutationObserver) new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
