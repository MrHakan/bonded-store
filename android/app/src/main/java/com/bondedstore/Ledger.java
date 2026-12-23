package com.bondedstore;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

/**
 * The store's ledger on disk.
 *
 * The WebView's own storage is a cache the system may clear, and a month's
 * takings would go with it. So the record is this file, and the page's storage
 * is only a mirror of it.
 *
 * Deliberately free of Android imports, so the part that must not lose data can
 * be run and tested off-device.
 */
class Ledger {

    /** A backup at most this often, so an afternoon's edits do not make a hundred. */
    static final long BACKUP_EVERY_MS = 10 * 60 * 1000;

    /* What is kept: the newest few for "undo the last hour", then one a day for a
       month, then one a month for a year. The newest few on their own cover only
       a busy afternoon, which is no help to someone who notices on Friday. */
    static final int KEEP_BACKUPS = 20;
    static final int KEEP_DAYS    = 31;
    static final int KEEP_MONTHS  = 12;

    private final File dir;

    Ledger(File baseDir) { this.dir = new File(baseDir, "data"); }

    File file()       { return new File(dir, "state.json"); }
    File backupDir()  { return new File(dir, "backups"); }

    /**
     * The stored ledger, or "" when there is none yet or it cannot be read. The
     * two are told apart by info(): bytes above zero means it was there.
     */
    String load() {
        try {
            File f = file();
            return f.exists() ? read(f) : "";
        } catch (Exception e) {
            return "";
        }
    }

    /** Write the ledger. Returns false if it did not reach the disk. */
    boolean save(String json) {
        if (json == null) return false;
        try {
            if (!dir.exists() && !dir.mkdirs()) return false;
            File dst = file();
            rotateBackup(dst);

            // Write beside the target, flush it to the platter, then rename over
            // it. rename(2) either replaces the file completely or does nothing,
            // so a crash or a flat battery mid-write can never leave half a
            // ledger behind — the worst case is losing the newest edit, never
            // the file.
            File tmp = new File(dir, "state.json.tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            try {
                out.write(json.getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            } finally {
                out.close();
            }
            if (!tmp.renameTo(dst)) { tmp.delete(); return false; }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    /** Where the ledger is and when it was last written, for the app to show. */
    String info() {
        File f = file();
        return "{\"mode\":\"file\",\"bytes\":" + (f.exists() ? f.length() : 0)
                + ",\"savedAt\":" + (f.exists() ? f.lastModified() : 0)
                + ",\"backups\":" + backups().length + "}";
    }

    /* ---------- backups ---------- */

    /** The copies on hand, newest first: [{"name":…,"at":ms,"bytes":n}, …] */
    String listBackups() {
        StringBuilder out = new StringBuilder("[");
        for (File b : backups()) {
            if (out.length() > 1) out.append(',');
            out.append("{\"name\":\"").append(b.getName())
               .append("\",\"at\":").append(b.lastModified())
               .append(",\"bytes\":").append(b.length()).append('}');
        }
        return out.append(']').toString();
    }

    /** One copy's contents, or "" if there is no such copy. */
    String loadBackup(String name) {
        // Matched against the folder's own listing, so a name from the page can
        // never reach outside it.
        for (File b : backups()) {
            if (b.getName().equals(name)) {
                try { return read(b); } catch (Exception e) { return ""; }
            }
        }
        return "";
    }

    /** Copy the ledger now, whatever the schedule says: before a restore, or an upgrade. */
    boolean snapshot() { return file().exists() && copyToBackups(file()); }

    /**
     * Move a ledger that will not parse out of the way. The next save would
     * otherwise write over it, and with it the only chance of a repair.
     */
    boolean setAside() {
        File f = file();
        return f.exists() && f.renameTo(new File(dir, "damaged-" + stamp() + ".json"));
    }

    /** Backup files only, newest first. Never null. */
    private File[] backups() {
        File[] all = backupDir().listFiles((d, n) -> n.matches("[A-Za-z0-9._-]+\\.json"));
        if (all == null) return new File[0];
        Arrays.sort(all, (a, b) -> {
            int byTime = Long.compare(b.lastModified(), a.lastModified());
            return byTime != 0 ? byTime : b.getName().compareTo(a.getName());
        });
        return all;
    }

    private void rotateBackup(File state) {
        if (!state.exists()) return;
        File[] have = backups();
        if (have.length > 0 && now() - have[0].lastModified() < BACKUP_EVERY_MS) return;
        copyToBackups(state);
    }

    /** A missing backup must never stop the save that follows it, so this only reports. */
    private boolean copyToBackups(File state) {
        try {
            File bdir = backupDir();
            if (!bdir.exists() && !bdir.mkdirs()) return false;

            File out = new File(bdir, "state-" + stamp() + ".json");
            for (int i = 2; out.exists(); i++) out = new File(bdir, "state-" + stamp() + "-" + i + ".json");
            FileOutputStream os = new FileOutputStream(out);
            try {
                os.write(read(state).getBytes(StandardCharsets.UTF_8));
            } finally {
                os.close();
            }
            out.setLastModified(now());
            prune();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void prune() {
        Set<String> days = new HashSet<>(), months = new HashSet<>();
        File[] all = backups();
        for (int i = 0; i < all.length; i++) {
            String day = utc("yyyyMMdd", all[i].lastModified()), month = day.substring(0, 6);
            boolean keep = i < KEEP_BACKUPS;
            if (!days.contains(day) && days.size() < KEEP_DAYS) { days.add(day); keep = true; }
            if (!months.contains(month) && months.size() < KEEP_MONTHS) { months.add(month); keep = true; }
            if (!keep) all[i].delete();
        }
    }

    private String stamp() { return utc("yyyyMMdd-HHmmss", now()); }

    private static String utc(String pattern, long at) {
        SimpleDateFormat f = new SimpleDateFormat(pattern, Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(at));
    }

    /** Overridable so the backup schedule can be exercised without waiting. */
    long now() { return System.currentTimeMillis(); }

    static String read(File f) throws Exception {
        FileInputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }
}
