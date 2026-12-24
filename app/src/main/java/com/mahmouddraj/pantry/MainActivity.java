package com.mahmouddraj.pantry;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final int EXPORT = 1;
    private static final int IMPORT = 2;
    private static final int MAX_BYTES = 5 * 1024 * 1024;

    private WebView web;
    private boolean ready;
    private String pendingShare;
    private String pendingExport;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            // Only the bundled page may load here, because it can reach the native bridge.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("https".equals(scheme) || "http".equals(scheme)) {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                ready = true;
                deliverShare();
            }
        });

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF2F6B4F);
        root.addView(web);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets i = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        web.loadUrl("file:///android_asset/index.html");
        if (state == null) readShare(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readShare(intent);
        deliverShare();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("app.back()", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    private void readShare(Intent intent) {
        if (intent != null && Intent.ACTION_SEND.equals(intent.getAction())) {
            pendingShare = intent.getStringExtra(Intent.EXTRA_TEXT);
        }
    }

    private void deliverShare() {
        if (ready && pendingShare != null) {
            call("app.shared", pendingShare);
            pendingShare = null;
        }
    }

    private void call(String function, String... args) {
        StringBuilder js = new StringBuilder(function).append('(');
        for (int i = 0; i < args.length; i++) {
            if (i > 0) js.append(',');
            js.append(args[i] == null ? "null" : JSONObject.quote(args[i]));
        }
        String script = js.append(')').toString();
        runOnUiThread(() -> web.evaluateJavascript(script, null));
    }

    private void toast(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int n;
        while ((n = in.read(buffer)) != -1) {
            out.write(buffer, 0, n);
            if (out.size() > MAX_BYTES) throw new IOException("Too large");
        }
        return out.toByteArray();
    }

    private static String download(String address) throws IOException {
        URL url = new URL(address);
        if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) {
            throw new IOException("Not a web link");
        }
        // Android blocks plain HTTP by default, so ask for the secure version.
        if (url.getProtocol().equals("http")) url = new URL("https" + address.substring(4));
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent",
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36");
        c.setRequestProperty("Accept", "text/html");
        try {
            if (c.getResponseCode() != 200) {
                throw new IOException("The site answered " + c.getResponseCode());
            }
            Charset charset = StandardCharsets.UTF_8;
            Matcher m = Pattern.compile("charset=([\\w-]+)").matcher(String.valueOf(c.getContentType()));
            if (m.find() && Charset.isSupported(m.group(1))) charset = Charset.forName(m.group(1));
            try (InputStream in = c.getInputStream()) {
                return new String(readAll(in), charset);
            }
        } finally {
            c.disconnect();
        }
    }

    private AtomicFile store() {
        return new AtomicFile(new File(getFilesDir(), "recipes.json"));
    }

    private class Bridge {
        @JavascriptInterface
        public String load() {
            try {
                return new String(store().readFully(), StandardCharsets.UTF_8);
            } catch (java.io.FileNotFoundException e) {
                return "[]";
            } catch (IOException e) {
                return null;
            }
        }

        @JavascriptInterface
        public boolean save(String json) {
            AtomicFile file = store();
            FileOutputStream out = null;
            try {
                out = file.startWrite();
                out.write(json.getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
                return true;
            } catch (IOException e) {
                if (out != null) file.failWrite(out);
                return false;
            }
        }

        @JavascriptInterface
        public void fetch(String url) {
            new Thread(() -> {
                try {
                    call("app.fetched", url, download(url), null);
                } catch (Exception e) {
                    call("app.fetched", url, null, String.valueOf(e.getMessage()));
                }
            }).start();
        }

        @JavascriptInterface
        public void exportBackup(String json) {
            runOnUiThread(() -> {
                pendingExport = json;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, "pantry-backup.json"), EXPORT);
            });
        }

        @JavascriptInterface
        public void importBackup() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*"), IMPORT));
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        try {
            if (request == EXPORT && pendingExport != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    out.write(pendingExport.getBytes(StandardCharsets.UTF_8));
                }
                toast("Backup saved");
            } else if (request == IMPORT) {
                try (InputStream in = getContentResolver().openInputStream(data.getData())) {
                    call("app.restored", new String(readAll(in), StandardCharsets.UTF_8));
                }
            }
        } catch (Exception e) {
            toast("That didn't work: " + e.getMessage());
        }
    }
}
