/* The label scanner. It stays open between labels, so a basket of six things is
   six passes and one tap.

   Phones with Google's services have a barcode reader built into the browser.
   Many ship phones do not, so jsQR reads the frames there. It is only loaded
   the first time it is needed. */
"use strict";

const CAN_SCAN = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const Scan = { on: false, stream: null, run: 0, last: "", lastAt: 0, found: null };

function loadReader() {
  const viaPage = () => new Promise((ok, no) => {
    if (window.jsQR) { ok(); return; }
    const s = document.createElement("script");
    s.src = "js/vendor/jsQR.js"; s.onload = ok; s.onerror = no;
    document.head.appendChild(s);
  }).then(() => {
    const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
    return v => {
      /* 480 pixels across is plenty for a label held up to the lens, and fast
         enough for a cheap phone. */
      const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      g.drawImage(v, 0, 0, c.width, c.height);
      const hit = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
      return Promise.resolve(hit ? hit.data : "");
    };
  });
  const B = window.BarcodeDetector;
  if (!B || !B.getSupportedFormats) return viaPage();
  /* It can exist and still read nothing, so ask what it supports. */
  return B.getSupportedFormats().then(f => {
    if (f.indexOf("qr_code") < 0) return viaPage();
    const d = new B({ formats: ["qr_code"] });
    return v => d.detect(v).then(r => (r.length ? r[0].rawValue : ""));
  }, viaPage);
}

/* found(text) says what to show, and returns false when the scanner should close. */
function startScan(found, say) {
  if (!CAN_SCAN) { toast("This device has no camera the store can use"); return; }
  const run = ++Scan.run;
  Scan.found = found; Scan.last = "";
  navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(stream => {
    if (run !== Scan.run) { stream.getTracks().forEach(t => t.stop()); return null; }
    Scan.on = true; Scan.stream = stream;
    $("scanSay").textContent = say;
    $("scan").classList.add("open");
    const v = $("scanVid");
    v.srcObject = stream;
    return Promise.all([loadReader(), v.play()]).then(r => look(r[0], run));
  }).catch(e => {
    stopScan();
    toast(e && e.name === "NotAllowedError" ? "Allow the camera in the phone's settings to scan labels" : "The camera would not start");
  });
}
function look(read, run) {
  if (run !== Scan.run) return;
  const v = $("scanVid"), again = () => setTimeout(() => look(read, run), 150);
  if (!v.videoWidth) { again(); return; }
  read(v).catch(() => "").then(text => {
    if (run !== Scan.run) return;
    /* A label sits in view for a second or more. Count it once, and again only
       after it has been away or the pause makes a second one deliberate. */
    const now = Date.now();
    if (text && (text !== Scan.last || now - Scan.lastAt > 1800)) {
      Scan.last = text; Scan.lastAt = now;
      const r = Scan.found(text);
      $("scanSay").textContent = r.say;
      $("scan").classList.remove("hit", "miss");
      void $("scan").offsetWidth;
      $("scan").classList.add(r.ok ? "hit" : "miss");
      if (r.close) { stopScan(); return; }
    }
    again();
  });
}
function stopScan() {
  Scan.run++; Scan.on = false;
  $("scan").classList.remove("open", "hit", "miss");
  if (Scan.stream) { Scan.stream.getTracks().forEach(t => t.stop()); Scan.stream = null; }
  $("scanVid").srcObject = null;
}
ACT.stopScan = stopScan;
