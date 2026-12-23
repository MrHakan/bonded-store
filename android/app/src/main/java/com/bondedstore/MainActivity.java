package com.bondedstore;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * A shell around the store. All of the app is the page in assets/www; this class
 * only gives it what a browser tab cannot do on a phone: serve itself from a
 * real origin, keep the ledger in a real file, print, pick a file, and hand one
 * to another app.
 */
public class MainActivity extends android.app.Activity {

    private static final int ASK_CAMERA = 11, PICK_FILE = 12;

    private WebView web;
    private Ledger ledger;
    private PermissionRequest cameraWanted;            // the page's request, held while Android asks
    private ValueCallback<Uri[]> fileWanted;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        ledger = new Ledger(getFilesDir());

        // Assets are served over https://appassets.androidplatform.net rather than
        // file://. That gives the page a secure origin, which is what localStorage
        // and the camera both require.
        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);                  // the mirror; the ledger itself is a file
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        web.setBackgroundColor(getResources().getColor(R.color.bulkhead, getTheme()));

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return loader.shouldInterceptRequest(r.getUrl());
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;                           // nothing in this app leaves the app
            }
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Android reclaimed the page. Every change is already in the file,
                // so start it again instead of letting the whole app die.
                ((ViewGroup) v.getParent()).removeView(v);
                v.destroy();
                web = null;
                recreate();
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // Only ever the camera, and only once Android itself has granted it.
                runOnUiThread(() -> {
                    for (String r : request.getResources()) {
                        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) {
                            if (hasCamera()) request.grant(new String[]{r});
                            else { cameraWanted = request; askCamera(); }
                            return;
                        }
                    }
                    request.deny();
                });
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (fileWanted != null) fileWanted.onReceiveValue(null);
                fileWanted = done;
                // Any type: a backup that came back through a chat app or a USB stick
                // is often not labelled as JSON, and would be greyed out. The page
                // checks what is inside before it replaces anything.
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(pick, "Choose a backup file"), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileWanted = null;
                    Toast.makeText(MainActivity.this, "No file app on this phone", Toast.LENGTH_LONG).show();
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("https://appassets.androidplatform.net/assets/www/index.html");
    }

    @Override
    public void onBackPressed() {
        // Let the page close its own sheet or scanner first; it calls
        // Android.exitApp() only when there is nothing left to dismiss.
        if (web != null) web.evaluateJavascript("window.dispatchEvent(new Event('bs-back'))", null);
        else super.onBackPressed();
    }

    private boolean hasCamera() {
        return ActivityCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
    }
    private void askCamera() {
        ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.CAMERA}, ASK_CAMERA);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != ASK_CAMERA || cameraWanted == null) return;
        if (hasCamera()) cameraWanted.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else cameraWanted.deny();
        cameraWanted = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_FILE || fileWanted == null) return;
        fileWanted.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileWanted = null;
    }

    @Override protected void onPause()  { if (web != null) web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }

    @Override
    protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    /** The small surface the page is allowed to reach the phone through. */
    private class Bridge {

        /** Print, or "save as PDF": the same system dialog offers both. */
        @JavascriptInterface
        public void printPage() {
            runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                if (pm == null || web == null) return;
                pm.print("Bonded Store",
                        web.createPrintDocumentAdapter("Bonded Store"),
                        new PrintAttributes.Builder().build());
            });
        }

        /** Write an export or backup into app storage and offer it to other apps. */
        @JavascriptInterface
        public void saveFile(String name, String content, String mime) {
            runOnUiThread(() -> {
                try {
                    File dir = new File(getFilesDir(), "exports");
                    if (!dir.exists() && !dir.mkdirs()) throw new Exception("cannot create exports folder");
                    File f = new File(dir, sanitize(name));
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                    Intent send = new Intent(Intent.ACTION_SEND)
                            .setType(mime == null ? "text/plain" : mime)
                            .putExtra(Intent.EXTRA_STREAM, uri)
                            .putExtra(Intent.EXTRA_SUBJECT, f.getName())
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(send, "Send " + f.getName()));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Could not save the file: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void exitApp() { runOnUiThread(MainActivity.this::finish); }

        /** Colour the system bars to match the page, which has a day and a night look. */
        @JavascriptInterface
        public void setBars(String top, String bottom, boolean darkIcons) {
            runOnUiThread(() -> {
                try {
                    getWindow().setStatusBarColor(Color.parseColor(top));
                    int flags = darkIcons ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : 0;
                    // Android 7 cannot draw dark navigation icons, so its bar stays as it is.
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        getWindow().setNavigationBarColor(Color.parseColor(bottom));
                        if (darkIcons) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    getWindow().getDecorView().setSystemUiVisibility(flags);
                } catch (IllegalArgumentException e) {
                    // An unreadable colour costs a mismatched bar, nothing more.
                }
            });
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        /* ---------- the ledger ----------
           These run on a binder thread, not the UI thread, and the file is small,
           so the page calls them straight through. The bridge has one thread, so
           no two of them ever overlap. */

        /** The stored ledger, or "" when there is none yet or it cannot be read. */
        @JavascriptInterface public String  loadState()             { return ledger.load(); }
        /** Write the ledger. Returns false if it did not reach the disk. */
        @JavascriptInterface public boolean saveState(String json)  { return ledger.save(json); }
        /** When the ledger was last written, how big it is, how many copies there are. */
        @JavascriptInterface public String  storageInfo()           { return ledger.info(); }

        @JavascriptInterface public String  listBackups()           { return ledger.listBackups(); }
        @JavascriptInterface public String  loadBackup(String name) { return ledger.loadBackup(name); }
        @JavascriptInterface public boolean snapshot()              { return ledger.snapshot(); }
        @JavascriptInterface public boolean setAside()              { return ledger.setAside(); }
    }

    /** Keep a filename from the page inside the exports folder. */
    private static String sanitize(String name) {
        String n = (name == null ? "" : name).replaceAll("[^A-Za-z0-9._-]", "_");
        if (n.isEmpty() || n.startsWith(".")) n = "export" + n;
        return n.length() > 100 ? n.substring(0, 100) : n;
    }
}
