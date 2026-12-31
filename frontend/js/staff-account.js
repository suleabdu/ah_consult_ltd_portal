/* V20.40: "My details" in the account menu of the staff dashboards. The window itself (js/my-details.js) is only fetched when it is opened. */
(function () {
  "use strict";
  var mine = null;
  function open() { window.AHLater("details").then(function () { window.AHMyDetails.open(mine); }).catch(function (e) { mine.toast(e.message, true); }); }
  function start(o) {
    mine = o; var top = document.querySelector("header.top"), so = top && top.querySelector("#so"); if (!so || top.querySelector("[data-my-details]")) return;
    var b = document.createElement("button"), items = so.parentNode; b.type = "button"; b.className = "ah-ap-btn"; b.setAttribute("data-my-details", ""); b.textContent = "My details"; b.onclick = open;
    items.insertBefore(b, items.classList.contains("ta-items") ? items.firstChild : so);
  }
  window.AHAccount = { start: start, details: open };
})();
