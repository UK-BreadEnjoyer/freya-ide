package com.cameron.freyaide;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Freya IDE shell: WebView IDE (assets/index.html) + native bridge for
 *  encrypted GitHub token storage and in-app self-update install. */
public class MainActivity extends Activity {
    private WebView webView;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(43, 43, 43));
        webView.setFocusable(true); webView.setFocusableInTouchMode(true);
        setContentView(webView);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true); s.setAllowFileAccess(true);
        s.setAllowContentAccess(true); s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true); s.setSupportZoom(false);
        s.setBuiltInZoomControls(false); s.setDisplayZoomControls(false);
        CookieManager.getInstance().setAcceptCookie(true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String scheme = r.getUrl().getScheme();
                if (!r.isForMainFrame() || "file".equals(scheme) || "about".equals(scheme)
                        || "data".equals(scheme) || "blob".equals(scheme)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { }
                return true;
            }
        });
        webView.addJavascriptInterface(new Bridge(), "FreyaIde");
        webView.loadUrl("file:///android_asset/index.html");
        webView.requestFocus();
    }

    @Override public void onBackPressed() {
        if (webView != null) webView.evaluateJavascript(
            "window.__freyaIdeBack && window.__freyaIdeBack()", v -> {
                if (!"true".equals(v)) MainActivity.super.onBackPressed();
            });
        else super.onBackPressed();
    }

    public class Bridge {
        @JavascriptInterface public String appVersion() { return "1.0"; }

        // --- GitHub token: AES-GCM with Android Keystore key, ciphertext in prefs.
        @JavascriptInterface public void saveToken(String token) {
            try {
                SharedPreferences p = getSharedPreferences("ide", MODE_PRIVATE);
                if (token == null || token.isEmpty()) { p.edit().remove("tok").remove("iv").apply(); return; }
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, key());
                byte[] ct = c.doFinal(token.getBytes(StandardCharsets.UTF_8));
                p.edit().putString("tok", Base64.encodeToString(ct, Base64.NO_WRAP))
                        .putString("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP)).apply();
            } catch (Exception e) { toast("Could not store token securely"); }
        }
        @JavascriptInterface public String getToken() {
            try {
                SharedPreferences p = getSharedPreferences("ide", MODE_PRIVATE);
                String tok = p.getString("tok", null), iv = p.getString("iv", null);
                if (tok == null || iv == null) return "";
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, key(),
                    new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
                return new String(c.doFinal(Base64.decode(tok, Base64.NO_WRAP)), StandardCharsets.UTF_8);
            } catch (Exception e) { return ""; }
        }
        private SecretKey key() throws Exception {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
            if (ks.containsAlias("freya-ide-token"))
                return ((KeyStore.SecretKeyEntry) ks.getEntry("freya-ide-token", null)).getSecretKey();
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder("freya-ide-token",
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            return g.generateKey();
        }

        private boolean ensureInstallPermission() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || getPackageManager().canRequestPackageInstalls()) return true;
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(i);
                toast("Allow Freya IDE to install updates, then tap Download update again.");
            } catch (Exception ignored) { }
            return false;
        }

        @JavascriptInterface public void downloadUpdate(String url, String fileName) {
            runOnUiThread(() -> {
                if (!ensureInstallPermission()) return;
                try {
                    File dir = new File(getExternalFilesDir(null), "updates");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, new File(fileName).getName());
                    if (out.exists()) out.delete();
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setTitle("Freya IDE update");
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationUri(Uri.fromFile(out));
                    long id = dm.enqueue(req);
                    BroadcastReceiver receiver = new BroadcastReceiver() {
                        @Override public void onReceive(Context ctx, Intent intent) {
                            if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return;
                            try { unregisterReceiver(this); } catch (Exception ignored) { }
                            if (!ensureInstallPermission()) return;
                            Uri apk = Uri.parse("content://com.cameron.freyaide.fileprovider/updates/"
                                    + Uri.encode(out.getName()));
                            Intent install = new Intent(Intent.ACTION_VIEW);
                            install.setDataAndType(apk, "application/vnd.android.package-archive");
                            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                            startActivity(install);
                        }
                    };
                    registerReceiver(receiver, new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                            Context.RECEIVER_EXPORTED);
                } catch (Exception e) { toast("Update download failed"); }
            });
        }
        private void toast(String m) { runOnUiThread(() ->
            Toast.makeText(MainActivity.this, m, Toast.LENGTH_LONG).show()); }
    }
}
