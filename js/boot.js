(function(){
  function showBootError(title, detail) {
    var box = document.getElementById('boot-error');
    if (!box) return;
    box.classList.add('open');
    var pre = document.getElementById('boot-error-text');
    if (pre) pre.textContent = title + "\n" + (detail || "");
  }
  window.__showBootError = showBootError;
  window.onerror = function(msg, src, line, col, err) {
    showBootError("Runtime Error: " + msg, (src || "") + ":" + line + ":" + col + "\n" + (err && err.stack ? err.stack : ""));
    return false;
  };
  window.addEventListener("unhandledrejection", function(ev) {
    var r = ev.reason;
    showBootError("Unhandled Promise Rejection", (r && r.stack) ? r.stack : String(r));
  });
})();
