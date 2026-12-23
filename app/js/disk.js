/* Where the ledger is kept.

   On Android the record is a file the shell owns, and the page's localStorage is
   a mirror of it: WebView storage is a cache the system may clear. In a desktop
   browser there is no shell, so localStorage is all there is and the app says so. */
(function (root) {
  "use strict";

  const KEY = "bonded_store_v1";              /* never renamed: old installs are found by it */
  const DRAFT = "bonded_store_draft";
  const shell = root.Android || null;
  const hasFile = !!(shell && shell.loadState && shell.saveState);
  const can = name => !!(shell && typeof shell[name] === "function");

  function parse(raw) {
    if (!raw) return null;
    try { const o = JSON.parse(raw); return Book.looksLikeLedger(o) ? o : null; }
    catch (e) { return null; }
  }
  function ask(name, arg) {
    if (!can(name)) return "";
    try { return arg === undefined ? shell[name]() : shell[name](arg); } catch (e) { return ""; }
  }
  function json(raw, otherwise) { try { return JSON.parse(raw) || otherwise; } catch (e) { return otherwise; } }
  function local() { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } }

  const info = () => json(ask("storageInfo"), {});
  const backups = () => json(ask("listBackups"), []);
  const backup = name => parse(ask("loadBackup", name));

  /* Find the ledger. The file wins whenever it reads. When it is there but does
     not read, it is set aside, never overwritten, and the nearest good copy
     opens in its place with `trouble` saying which. */
  function load() {
    const mirror = parse(local());
    if (!hasFile) {
      if (!mirror && local()) { try { localStorage.setItem(KEY + "_damaged", local()); } catch (e) {} return { state: null, trouble: { from: "" } }; }
      return { state: mirror, trouble: null };
    }

    const raw = ask("loadState"), file = parse(raw);
    if (file) {
      if (file.v !== 2) ask("snapshot");      /* keep an untouched copy of the version 1 ledger */
      return { state: file, trouble: null };
    }
    const damaged = !!raw || info().bytes > 0;
    if (damaged) ask("setAside");
    if (mirror) return { state: mirror, trouble: damaged ? { from: "the copy in browser storage" } : null };

    const list = backups();
    for (let i = 0; i < list.length; i++) {
      const o = backup(list[i].name);
      if (o) return { state: o, trouble: { from: "the backup from " + Book.stamp(new Date(list[i].at).toISOString()) } };
    }
    return { state: null, trouble: damaged ? { from: "" } : null };
  }

  /* Write the file first, because it is the one that has to be right, then the
     mirror. Runs on every change: a sale that waits to be saved can be lost. */
  function save(S) {
    const text = JSON.stringify(S);
    let ok = true;
    if (hasFile) { try { ok = shell.saveState(text) !== false; } catch (e) { ok = false; } }
    try { localStorage.setItem(KEY, text); } catch (e) { if (!hasFile) ok = false; }
    return ok;
  }

  /* The half-filled basket, so a phone call in the middle of a sale costs nothing. */
  const draft = {
    get: () => { try { return JSON.parse(localStorage.getItem(DRAFT)) || {}; } catch (e) { return {}; } },
    set: d => { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {} }
  };

  /* Hand a file to the phone's share sheet, or download it in a browser. */
  function give(name, text, mime) {
    if (can("saveFile")) { shell.saveFile(name, text, mime); return; }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: mime + ";charset=utf-8" }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  root.Disk = {
    KEY, hasFile, load, save, parse, info, backups, backup, draft, give,
    snapshot: () => ask("snapshot"),
    version: () => ask("version"),
    print: () => { if (can("printPage")) shell.printPage(); else root.print(); },
    bars: (top, bottom, darkIcons) => { if (can("setBars")) shell.setBars(top, bottom, darkIcons); },
    exit: () => { if (can("exitApp")) shell.exitApp(); }
  };
})(this);
