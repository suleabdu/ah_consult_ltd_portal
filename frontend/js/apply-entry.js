/* js/apply-entry.js (V20.39): /apply opens the application window.
   A visitor who is not signed in goes to the Student Hub with the window open; the account is made inside it.
   Signed-in people, sign-in links, results links and links from an email stay on this page. Runs before anything is drawn. */
(function () {
  "use strict";
  function signedIn() {
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.+-auth-token$/.test(k) && /access_token/.test(localStorage.getItem(k) || "")) return true; } } catch (_) { return true; }
    return false;
  }
  function stays() {
    var q = new URLSearchParams(location.search);
    return location.hash.length > 1 || q.has("mode") || q.has("next") || q.has("signed_out");
  }
  function go() {
    var q = new URLSearchParams(location.search), keep = new URLSearchParams();
    ["course", "category", "intake"].forEach(function (k) { if (q.get(k)) keep.set(k, q.get(k)); });
    if (q.get("code") && !q.get("course")) keep.set("course", q.get("code"));
    keep.set("apply", "1");   // not #apply: the page behind the window would scroll down while it is still loading
    location.replace("/student-hub?" + keep);
  }
  window.AHApplyEntry = { stays: stays, go: go };
  if (!stays() && !signedIn()) go();
})();
