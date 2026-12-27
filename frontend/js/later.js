/* V20.23: scripts a page needs only sometimes. In the page they are written as
     <script type="text/x-later" data-later="exams" src="…"></script>
   which the browser neither downloads nor runs. AHLater("exams") loads them, in order, once, and answers when they are
   ready; after a failure the next call tries again. The published copy joins them into one file and lists the
   originals in data-parts, which are used if the joined file cannot be reached (for example during an update). */
(function () {
  "use strict";
  var asked = {};
  function one(src) {
    return new Promise(function (ok, no) {
      var s = document.createElement("script"); s.src = src; s.async = false;
      s.onload = ok; s.onerror = function () { s.remove(); no(new Error("This part of the page could not load. Check your connection and try again.")); };
      document.head.appendChild(s);
    });
  }
  function all(list) { return list.reduce(function (p, src) { return p.then(function () { return one(src); }); }, Promise.resolve()); }
  window.AHLater = function (name) {
    if (asked[name]) return asked[name];
    var tags = [].slice.call(document.querySelectorAll('script[data-later="' + name + '"]')), joined = tags.length === 1 && tags[0].getAttribute("data-parts");
    // Several files are fetched together and run in order.
    var p = joined ? one(tags[0].getAttribute("src")).catch(function () { return all(joined.split(" ")); }) : Promise.all(tags.map(function (t) { return one(t.getAttribute("src")); }));
    asked[name] = p; p.catch(function () { delete asked[name]; });
    return p;
  };
  // Reading Excel files: the library arrives with the first file somebody chooses.
  if (document.querySelector('script[data-later="excel"]') && !window.readXlsxFile) {
    var wait = window.readXlsxFile = function () {
      var a = arguments;
      return window.AHLater("excel").then(function () { if (window.readXlsxFile === wait) throw new Error("Excel files cannot be read right now. Refresh the page."); return window.readXlsxFile.apply(null, a); });
    };
  }
  // Fetching ahead is a courtesy: not on a data-saving or slow connection.
  window.AHLater.spare = function () { var c = navigator.connection || {}; return !(c.saveData || /2g|3g/.test(c.effectiveType || "")); };
})();
