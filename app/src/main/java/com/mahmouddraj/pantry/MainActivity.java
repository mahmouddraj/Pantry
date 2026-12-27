package com.mahmouddraj.pantry;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.provider.AlarmClock;
import android.provider.CalendarContract;
import android.Manifest;
import android.content.ContentUris;
import android.content.ClipboardManager;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import android.speech.tts.TextToSpeech;
import android.media.AudioManager;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.util.Collections;
import java.util.HashSet;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    private static final int EXPORT = 1;
    private static final int IMPORT = 2;
    private static final int PHOTO = 3;
    private static final int FILES = 4;
    private static final int MAX_PAGES = 10;
    private static final int RECIPE_CAMERA = 5;
    private static final int RECIPE_PICK = 6;
    private static final int CALENDAR = 7;
    private static final int NOTIFY = 8;
    private static final int ITEM_CAMERA = 9;
    private ColesShop coles;
    private static final int PHOTO_SIZE = 1280;
    private static final String PHOTO_NAME = "[a-f0-9-]{36}\\.jpg";
    private final AtomicBoolean syncingPhotos = new AtomicBoolean();
    private static final int MAX_BYTES = 20 * 1024 * 1024;
    private static final String LATEST =
            "https://api.github.com/repos/mahmouddraj/Pantry/releases/latest";

    private WebView renderer;
    private String apkUrl;
    private FrameLayout root;

    private WebView web;
    private boolean ready;
    private String pendingShare;
    private String pendingExport;
    private Uri photo;
    private String[] pendingScan;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Thread.UncaughtExceptionHandler crash = Thread.getDefaultUncaughtExceptionHandler();
        if (!(crash instanceof CrashLogger)) {
            Thread.setDefaultUncaughtExceptionHandler(new CrashLogger(getApplicationContext(), crash));
        }
        if (state != null && state.getString("photo") != null) photo = Uri.parse(state.getString("photo"));
        Reminder.schedule(this);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebChromeClient(new WebChromeClient() {
            // Our own dialogs, so they have a proper title instead of "file://".
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                return dialog(message, result, false);
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                return dialog(message, result, true);
            }
        });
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

            // The page asks for photos by a made-up address, answered from the phone.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return "pantry.invalid".equals(uri.getHost()) ? photoResponse(uri) : null;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                ready = true;
                deliverShare();
                deliverScan();
                deliverPlan();
            }
        });

        root = new FrameLayout(this);
        paint(getResources().getConfiguration());
        root.addView(web);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets i = insets.getInsets(
                    WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        web.loadUrl("file:///android_asset/index.html");
        if (state == null) {
            readShare(getIntent());
            openPlan = Reminder.PLAN.equals(getIntent().getAction());
        }
    }

    private boolean dialog(String message, JsResult result, boolean choice) {
        if (isFinishing()) {
            result.cancel();
            return true;
        }
        String[] part = message.split("\u0001", -1);
        android.app.AlertDialog.Builder box = new android.app.AlertDialog.Builder(this)
                .setTitle(part.length > 1 ? part[0] : "Pantry")
                .setPositiveButton(part.length > 2 ? part[2] : "OK", (d, w) -> result.confirm())
                .setOnCancelListener(d -> result.cancel());
        String body = part.length > 1 ? part[1] : message;
        if (!body.isEmpty()) box.setMessage(body);
        if (choice) box.setNegativeButton(part.length > 3 ? part[3] : "Cancel", (d, w) -> result.cancel());
        box.show();
        return true;
    }

    // The choice in Settings wins over the phone's own setting.
    private boolean isDark(Configuration config) {
        String mode = getSharedPreferences("sync", MODE_PRIVATE).getString("theme", "");
        if (!mode.isEmpty()) return mode.equals("dark");
        return (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    // Colours behind the page, so nothing flashes white in dark mode.
    private void paint(Configuration config) {
        setTheme(isDark(config) ? R.style.PantryDark : R.style.PantryLight);
        root.setBackgroundColor(isDark(config) ? 0xFF1F4634 : 0xFF2F6B4F);
        web.setBackgroundColor(isDark(config) ? 0xFF121412 : 0xFFF6F5F1);
    }

    // The app isn't restarted when the theme changes, so nothing being typed is lost.
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        paint(config);
        web.evaluateJavascript("app.theme(" + isDark(config) + ")", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (photo != null) state.putString("photo", photo.toString());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (ready) web.evaluateJavascript("app.resume()", null);
    }

    private void deliverScan() {
        if (ready && pendingScan != null) {
            call("app.scanned", pendingScan[0], pendingScan[1], pendingScan[2]);
            pendingScan = null;
        }
    }

    private void scanned(String text, String error) {
        scanned(text, error, null);
    }

    private void scanned(String text, String error, String layout) {
        runOnUiThread(() -> {
            pendingScan = new String[] {text, error, layout};
            deliverScan();
        });
    }

    // Reads the text in photos and PDF pages. Nothing leaves the phone.
    private void recognise(List<Uri> files, Uri temporary) {
        new Thread(() -> {
            TextRecognizer reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            try {
                StringBuilder text = new StringBuilder();
                // Where each line sits, for a single photo, so columns can be told apart.
                String layout = null;
                for (Uri file : files) {
                    String type = getContentResolver().getType(file);
                    if ("application/pdf".equals(type)) readPdf(reader, file, text);
                    else {
                        Text result = Tasks.await(reader.process(InputImage.fromFilePath(this, file)));
                        text.append(result.getText()).append('\n');
                        if (files.size() == 1) layout = layoutOf(result);
                    }
                }
                scanned(text.toString(), null, layout);
            } catch (Exception | OutOfMemoryError e) {
                scanned(null, "Couldn't read that file: " + e.getMessage());
            } finally {
                reader.close();
                if (temporary != null) getContentResolver().delete(temporary, null, null);
            }
        }).start();
    }

    private static String layoutOf(Text result) throws JSONException {
        JSONArray lines = new JSONArray();
        for (Text.TextBlock block : result.getTextBlocks()) {
            for (Text.Line line : block.getLines()) {
                // The corners give the true size of a line on a page photographed at a tilt.
                android.graphics.Point[] c = line.getCornerPoints();
                if (c == null || c.length < 4) continue;
                lines.put(new JSONObject().put("t", line.getText()).put("x", c[0].x).put("y", c[0].y)
                        .put("w", Math.round(Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y)))
                        .put("h", Math.round(Math.hypot(c[3].x - c[0].x, c[3].y - c[0].y)))
                        .put("a", Math.round(Math.atan2(c[1].y - c[0].y, c[1].x - c[0].x) * 10000) / 10000.0));
            }
        }
        return lines.toString();
    }

    private void readPdf(TextRecognizer reader, Uri file, StringBuilder text) throws Exception {
        try (ParcelFileDescriptor descriptor = getContentResolver().openFileDescriptor(file, "r");
             PdfRenderer pdf = new PdfRenderer(descriptor)) {
            for (int i = 0; i < Math.min(pdf.getPageCount(), MAX_PAGES); i++) {
                Bitmap bitmap;
                try (PdfRenderer.Page page = pdf.openPage(i)) {
                    int width = 1600;
                    int height = Math.min(4000, width * page.getHeight() / page.getWidth());
                    bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                    bitmap.eraseColor(0xFFFFFFFF);
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                }
                text.append(Tasks.await(reader.process(InputImage.fromBitmap(bitmap, 0))).getText()).append('\n');
                bitmap.recycle();
            }
        }
    }

    private static HttpURLConnection github(String path, String token, String accept) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL("https://api.github.com/repos/" + path).openConnection();
        // Never pass the token on to another address.
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("Authorization", "Bearer " + token);
        c.setRequestProperty("Accept", accept);
        return c;
    }

    private static void expect(int code, int wanted) throws IOException {
        if (code == wanted) return;
        if (code == 401) throw new IOException("GitHub rejected the token. It may have expired.");
        if (code == 403) throw new IOException("The token isn't allowed to do that. It needs Contents read and write.");
        if (code == 404) throw new IOException("Repo not found, or the token can't see it.");
        throw new IOException("GitHub answered " + code);
    }

    // The ID Git gives a file's contents, needed to replace exactly the copy we read.
    private static String blobId(byte[] data) throws Exception {
        MessageDigest sha = MessageDigest.getInstance("SHA-1");
        sha.update(("blob " + data.length + "\0").getBytes(StandardCharsets.UTF_8));
        StringBuilder hex = new StringBuilder();
        for (byte b : sha.digest(data)) hex.append(String.format("%02x", b));
        return hex.toString();
    }

    private static void checkName(String repo) throws IOException {
        if (!repo.matches("[\\w.-]+/[\\w.-]+") || repo.contains("..")) throw new IOException("Check the repo name");
    }

    private void pull(String repo, String token) {
        try {
            checkName(repo);
            HttpURLConnection c = github(repo, token, "application/vnd.github+json");
            expect(c.getResponseCode(), 200);
            String expiry = c.getHeaderField("github-authentication-token-expiration");
            getSharedPreferences("sync", MODE_PRIVATE).edit()
                    .putString("tokenExpiry", expiry == null ? "" : expiry).apply();
            try (InputStream in = c.getInputStream()) {
                // Recipes and comments must never end up somewhere public.
                if (!new JSONObject(new String(readAll(in), StandardCharsets.UTF_8)).getBoolean("private")) {
                    throw new IOException("That repo is public. Use a private one.");
                }
            }
            c = github(repo + "/contents/pantry.json", token, "application/vnd.github.raw+json");
            int code = c.getResponseCode();
            if (code == 404) {
                call("app.pulled", null, null, null);
                return;
            }
            expect(code, 200);
            try (InputStream in = c.getInputStream()) {
                byte[] data = readAll(in);
                call("app.pulled", new String(data, StandardCharsets.UTF_8), blobId(data), null);
            }
        } catch (Exception e) {
            call("app.pulled", null, null, String.valueOf(e.getMessage()));
        }
    }

    private void push(String repo, String token, String content, String sha) {
        try {
            checkName(repo);
            JSONObject body = new JSONObject()
                    .put("message", "Sync from Pantry")
                    .put("content", Base64.getEncoder().encodeToString(content.getBytes(StandardCharsets.UTF_8)));
            if (sha != null) body.put("sha", sha);
            HttpURLConnection c = github(repo + "/contents/pantry.json", token, "application/vnd.github+json");
            c.setRequestMethod("PUT");
            c.setDoOutput(true);
            try (OutputStream out = c.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = c.getResponseCode();
            if (code == 409 || code == 422) {
                call("app.pushed", "Another device is syncing. Try again.", "yes");
                return;
            }
            if (code != 201) expect(code, 200);
            call("app.pushed", null, null);
        } catch (Exception e) {
            call("app.pushed", String.valueOf(e.getMessage()), null);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Something shared to Pantry should be seen, not hidden behind Coles.
        if (coles != null && Intent.ACTION_SEND.equals(intent.getAction())) coles.close();
        readShare(intent);
        deliverShare();
        openPlan = Reminder.PLAN.equals(intent.getAction());
        deliverPlan();
    }

    // Tapping the planning reminder goes straight to the week to be planned.
    private void deliverPlan() {
        if (ready && openPlan) {
            openPlan = false;
            call("app.openPlan");
        }
    }

    @Override
    public void onBackPressed() {
        if (coles != null) {
            coles.back();
            return;
        }
        web.evaluateJavascript("app.back()", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    private boolean openPlan;

    private void readShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        Uri file = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        String type = String.valueOf(intent.getType());
        if (file != null && (type.startsWith("image/") || type.equals("application/pdf"))) {
            // Only content shared by another app, never a path into our own files.
            if ("content".equals(file.getScheme())) recognise(java.util.Collections.singletonList(file), null);
        } else {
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

    private TextToSpeech voice;
    private boolean voiceReady;
    private String unsaid;

    private void speak(String text) {
        if (voiceReady) {
            int queue = TextToSpeech.QUEUE_FLUSH;
            for (String line : text.split("\n")) {
                voice.speak(line, queue, null, "recipe");
                queue = TextToSpeech.QUEUE_ADD;
            }
            return;
        }
        unsaid = text;
        if (voice != null) return;
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        voice = new TextToSpeech(getApplicationContext(), status -> runOnUiThread(() -> {
            if (status != TextToSpeech.SUCCESS) {
                voice = null;
                call("app.voiceFailed");
                return;
            }
            voiceReady = true;
            voice.setLanguage(new Locale("en", "AU"));
            if (unsaid != null) speak(unsaid);
            unsaid = null;
        }));
    }

    @Override
    protected void onDestroy() {
        if (voice != null) voice.shutdown();
        super.onDestroy();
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

    private static String download(String address, String accept) throws IOException {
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
        c.setRequestProperty("Accept", accept);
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

    // Some pages only work in a real browser, so load them in a hidden one.
    // It has no native bridge, so the page can't reach the app's data.
    private void render(String address) {
        stopRendering();
        final WebView page = new WebView(this);
        renderer = page;
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.getSettings().setAllowContentAccess(false);
        page.getSettings().setAllowFileAccess(false);
        page.setVisibility(android.view.View.INVISIBLE);
        final Runnable grab = () -> {
            if (renderer != page) return;
            page.evaluateJavascript("document.documentElement.outerHTML", result -> {
                if (renderer != page) return;
                String html = null;
                try {
                    Object value = new JSONTokener(result).nextValue();
                    if (value instanceof String) html = (String) value;
                } catch (Exception ignored) {
                    // No readable page. The app offers pasting instead.
                }
                stopRendering();
                call("app.rendered", address, html);
            });
        };
        page.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                view.postDelayed(grab, 3000);
            }
        });
        root.addView(page, 0);
        root.postDelayed(grab, 30000);
        page.loadUrl(address);
    }

    private void stopRendering() {
        if (renderer == null) return;
        root.removeView(renderer);
        renderer.destroy();
        renderer = null;
    }

    private final AtomicBoolean updating = new AtomicBoolean();

    private long installedVersion() throws Exception {
        return getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
    }

    private void checkForUpdate() {
        try {
            JSONObject release = new JSONObject(download(LATEST, "application/vnd.github+json"));
            long latest = Long.parseLong(release.getString("tag_name").substring(1));
            if (latest <= installedVersion()) {
                call("app.updateStatus", "You have the latest version.", null);
                return;
            }
            apkUrl = release.getJSONArray("assets").getJSONObject(0).getString("browser_download_url");
            call("app.updateStatus", "Version " + latest + " is available.", "yes");
        } catch (Exception e) {
            call("app.updateStatus", "Couldn't check for updates: " + e.getMessage(), null);
        }
    }

    // Android only installs this over the app if it is signed with the same key.
    private void installUpdate() {
        // One download at a time, however many times it's tapped.
        if (!updating.compareAndSet(false, true)) return;
        try {
            if (apkUrl == null || !apkUrl.startsWith("https://github.com/mahmouddraj/")) {
                call("app.updateStatus", "Check for the update again.", null);
                return;
            }
            PackageInstaller installer = getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params =
                    new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(getPackageName());
            int id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                HttpURLConnection c = (HttpURLConnection) new URL(apkUrl).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new IOException("Download failed");
                try (InputStream in = c.getInputStream();
                     OutputStream out = session.openWrite("pantry.apk", 0, -1)) {
                    byte[] buffer = new byte[65536];
                    long size = c.getContentLengthLong();
                    long done = 0;
                    int shown = -1;
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        out.write(buffer, 0, n);
                        done += n;
                        int percent = size > 0 ? (int) (done * 100 / size) : 0;
                        if (percent != shown) {
                            shown = percent;
                            call("app.updateProgress", String.valueOf(percent));
                        }
                    }
                    session.fsync(out);
                } finally {
                    c.disconnect();
                }
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                        | (android.os.Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                session.commit(PendingIntent.getBroadcast(this, id,
                        new Intent(this, UpdateReceiver.class), flags).getIntentSender());
                call("app.updateStatus", "Downloaded. Confirm the install when Android asks.", "yes");
            }
        } catch (Exception e) {
            call("app.updateStatus", "Update failed: " + e.getMessage(), "yes");
        } finally {
            updating.set(false);
        }
    }

    // The calendars on this phone, for choosing between. Names stay on the phone.
    private void listCalendars() {
        String[] columns = {CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
                CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.VISIBLE};
        JSONArray found = new JSONArray();
        try (Cursor c = getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, columns, null, null,
                CalendarContract.Calendars.ACCOUNT_NAME + ", " + CalendarContract.Calendars.CALENDAR_DISPLAY_NAME)) {
            while (c != null && c.moveToNext()) {
                found.put(new JSONObject()
                        .put("id", String.valueOf(c.getLong(0)))
                        .put("name", c.isNull(1) ? "Calendar" : c.getString(1))
                        .put("account", c.isNull(2) ? "" : c.getString(2))
                        .put("visible", c.getInt(3) == 1));
            }
        } catch (Exception e) {
            android.util.Log.w("Pantry", "Calendar list failed", e);
        }
        call("app.calendarList", found.toString());
    }

    // Events are only read to show the plan. They're never saved or uploaded.
    private void readCalendar(String from, String to) {
        try {
            Uri.Builder uri = CalendarContract.Instances.CONTENT_URI.buildUpon();
            ContentUris.appendId(uri, Long.parseLong(from));
            ContentUris.appendId(uri, Long.parseLong(to));
            String[] columns = {CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN,
                    CalendarContract.Instances.END, CalendarContract.Instances.ALL_DAY,
                    CalendarContract.Instances.AVAILABILITY};
            String shown = CalendarContract.Instances.VISIBLE + "=1 AND "
                    + CalendarContract.Instances.SELF_ATTENDEE_STATUS + "!="
                    + CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED;
            // Calendars picked in Plan settings replace "whatever the calendar app shows".
            String picked = getSharedPreferences("sync", MODE_PRIVATE).getString("calendarIds", "");
            if (picked.matches("\\d+(,\\d+)*")) {
                shown = CalendarContract.Instances.CALENDAR_ID + " IN (" + picked + ") AND "
                        + CalendarContract.Instances.SELF_ATTENDEE_STATUS + "!="
                        + CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED;
            }
            JSONArray events = new JSONArray();
            try (Cursor c = getContentResolver().query(uri.build(), columns, shown, null, null)) {
                while (c != null && c.moveToNext()) {
                    events.put(new JSONObject()
                            .put("title", c.isNull(0) ? "Busy" : c.getString(0))
                            .put("begin", c.getLong(1))
                            .put("end", c.getLong(2))
                            .put("allDay", c.getInt(3) == 1)
                            .put("free", c.getInt(4) == CalendarContract.Events.AVAILABILITY_FREE));
                }
            }
            call("app.events", from, events.toString(), null);
        } catch (Exception e) {
            call("app.events", from, null, String.valueOf(e.getMessage()));
        }
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == NOTIFY) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (!granted) getSharedPreferences("sync", MODE_PRIVATE).edit().remove("remind").remove("defrost").remove("marinate").remove("planDay").commit();
            Reminder.schedule(this);
            call("app.reminderSet", granted ? null
                    : "To get reminders, allow Notifications for Pantry in Android Settings \u2192 Apps \u2192 Pantry.");
        }
        if (request == CALENDAR) {
            boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            call("app.calendarAllowed", granted ? "yes" : "no");
        }
    }

    // The words in a photo of a packet, biggest first, as that's usually the name.
    private void readItem(Uri file) {
        new Thread(() -> {
            TextRecognizer reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            try {
                List<Text.Line> lines = new ArrayList<>();
                for (Text.TextBlock block : Tasks.await(reader.process(InputImage.fromFilePath(this, file))).getTextBlocks()) {
                    lines.addAll(block.getLines());
                }
                lines.sort((a, b) -> height(b) - height(a));
                JSONArray words = new JSONArray();
                for (Text.Line line : lines) {
                    String text = line.getText().trim();
                    if (text.length() > 2 && text.length() <= 40 && words.length() < 8) words.put(text);
                }
                call("app.itemWords", words.toString(), null);
            } catch (Exception | OutOfMemoryError e) {
                call("app.itemWords", null, "Couldn't read that photo: " + e.getMessage());
            } finally {
                reader.close();
                getContentResolver().delete(file, null, null);
            }
        }).start();
    }

    private static int height(Text.Line line) {
        return line.getBoundingBox() == null ? 0 : line.getBoundingBox().height();
    }

    // Asks Open Food Facts, a free public list of products, what a barcode is.
    private void findProduct(String code) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("https://world.openfoodfacts.org/api/v2/product/"
                    + code + ".json?fields=product_name,brands").openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setRequestProperty("User-Agent", "Pantry/1.0 (https://github.com/mahmouddraj/Pantry)");
            String name = "";
            if (c.getResponseCode() != 404) {
                expect(c.getResponseCode(), 200);
                try (InputStream in = c.getInputStream()) {
                    JSONObject product = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8))
                            .optJSONObject("product");
                    if (product != null) {
                        name = product.optString("product_name").trim();
                        String brand = product.optString("brands").split(",")[0].trim();
                        if (!name.isEmpty() && !brand.isEmpty() && !name.toLowerCase().contains(brand.toLowerCase())) {
                            name = brand + " " + name;
                        }
                    }
                }
            }
            call("app.product", code, name, null);
        } catch (Exception e) {
            call("app.product", code, "", "Couldn't look that up. Type the name instead.");
        }
    }

    // Searches Wikipedia by dish name. The app decides whether any result fits.
    private void searchPicture(String id, String query) {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("https://en.wikipedia.org/w/api.php?action=query&format=json"
                    + "&generator=search&gsrlimit=8&prop=pageimages&piprop=thumbnail&pithumbsize=960&pilimit=8&gsrsearch="
                    + java.net.URLEncoder.encode(query, "UTF-8")).openConnection();
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setRequestProperty("User-Agent", "Pantry/1.0 (https://github.com/mahmouddraj/Pantry)");
            expect(c.getResponseCode(), 200);
            try (InputStream in = c.getInputStream()) {
                call("app.picture", id, new String(readAll(in), StandardCharsets.UTF_8), null);
            }
        } catch (Exception e) {
            call("app.picture", id, null, String.valueOf(e.getMessage()));
        }
    }

    private File photoFile(String folder, String name) {
        File directory = new File(getFilesDir(), folder);
        directory.mkdirs();
        return new File(directory, name);
    }

    // Shrinks a picture to a sensible size. The decoder also turns it the right way up.
    private static void savePhoto(ImageDecoder.Source source, File target) throws IOException {
        Bitmap bitmap = ImageDecoder.decodeBitmap(source, (decoder, info, s) -> {
            int longest = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
            if (longest > PHOTO_SIZE) {
                decoder.setTargetSize(info.getSize().getWidth() * PHOTO_SIZE / longest,
                        info.getSize().getHeight() * PHOTO_SIZE / longest);
            }
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
        });
        AtomicFile file = new AtomicFile(target);
        FileOutputStream out = file.startWrite();
        if (bitmap.compress(Bitmap.CompressFormat.JPEG, 82, out)) file.finishWrite(out);
        else file.failWrite(out);
        bitmap.recycle();
    }

    private WebResourceResponse photoResponse(Uri uri) {
        try {
            File file;
            if ("/web".equals(uri.getPath())) {
                String address = uri.getQueryParameter("u");
                file = photoFile("webphotos", UUID.nameUUIDFromBytes(address.getBytes(StandardCharsets.UTF_8)) + ".jpg");
                if (file.length() == 0) {
                    URL url = new URL(address);
                    if (!url.getProtocol().equals("https")) throw new IOException("Not secure");
                    HttpURLConnection c = (HttpURLConnection) url.openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(20000);
                    // Wikipedia's picture server turns away requests that don't say who they are.
                    if (url.getHost().endsWith(".wikimedia.org")) {
                        c.setRequestProperty("User-Agent", "Pantry/1.0 (https://github.com/mahmouddraj/Pantry)");
                    }
                    try (InputStream in = c.getInputStream()) {
                        // Written aside first, so another request never reads half a file.
                        File part = new File(file.getPath() + "." + UUID.randomUUID());
                        savePhoto(ImageDecoder.createSource(ByteBuffer.wrap(readAll(in))), part);
                        if (!part.renameTo(file)) throw new IOException("Couldn't keep the picture");
                    } finally {
                        c.disconnect();
                    }
                }
            } else {
                String name = uri.getLastPathSegment();
                if (name == null || !name.matches(PHOTO_NAME)) throw new IOException("Bad name");
                file = photoFile("photos", name);
            }
            return new WebResourceResponse("image/jpeg", null, new FileInputStream(file));
        } catch (Exception | OutOfMemoryError e) {
            if ("/web".equals(uri.getPath())) CrashLogger.write(this, "picture download failed: " + e.getMessage());
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private void addPhoto(Uri from, Uri temporary) {
        new Thread(() -> {
            String name = UUID.randomUUID() + ".jpg";
            try {
                savePhoto(ImageDecoder.createSource(getContentResolver(), from), photoFile("photos", name));
                call("app.photoAdded", name, null);
            } catch (Exception | OutOfMemoryError e) {
                call("app.photoAdded", null, "Couldn't use that photo: " + e.getMessage());
            } finally {
                if (temporary != null) getContentResolver().delete(temporary, null, null);
            }
        }).start();
    }

    // Uploads photos the repo lacks and downloads ones this phone lacks.
    private void syncPhotos(String repo, String token, String json) {
        if (!syncingPhotos.compareAndSet(false, true)) return;
        int downloaded = 0;
        String problem = null;
        try {
            checkName(repo);
            Map<String, String> remote = new HashMap<>();
            HttpURLConnection c = github(repo + "/contents/photos", token, "application/vnd.github+json");
            int code = c.getResponseCode();
            if (code != 404) {
                expect(code, 200);
                try (InputStream in = c.getInputStream()) {
                    JSONArray list = new JSONArray(new String(readAll(in), StandardCharsets.UTF_8));
                    for (int i = 0; i < list.length(); i++) {
                        JSONObject entry = list.getJSONObject(i);
                        remote.put(entry.getString("name"), entry.getString("sha"));
                    }
                }
            }
            JSONArray names = new JSONArray(json);
            for (int i = 0; i < names.length(); i++) {
                String name = names.getString(i);
                if (!name.matches(PHOTO_NAME)) continue;
                File file = photoFile("photos", name);
                String path = repo + "/contents/photos/" + name;
                try {
                    if (file.exists() && !remote.containsKey(name)) {
                        JSONObject body = new JSONObject()
                                .put("message", "Add a recipe photo")
                                .put("content", Base64.getEncoder().encodeToString(Files.readAllBytes(file.toPath())));
                        HttpURLConnection put = github(path, token, "application/vnd.github+json");
                        put.setRequestMethod("PUT");
                        put.setDoOutput(true);
                        try (OutputStream out = put.getOutputStream()) {
                            out.write(body.toString().getBytes(StandardCharsets.UTF_8));
                        }
                        int result = put.getResponseCode();
                        if (result != 200) expect(result, 201);
                    } else if (!file.exists() && remote.containsKey(name)) {
                        HttpURLConnection get = github(path, token, "application/vnd.github.raw+json");
                        expect(get.getResponseCode(), 200);
                        try (InputStream in = get.getInputStream()) {
                            byte[] data = readAll(in);
                            AtomicFile target = new AtomicFile(file);
                            FileOutputStream out = target.startWrite();
                            out.write(data);
                            target.finishWrite(out);
                        }
                        downloaded++;
                    }
                } catch (IOException e) {
                    problem = e.getMessage();
                }
            }
            Set<String> wanted = new HashSet<>();
            for (int i = 0; i < names.length(); i++) wanted.add(names.getString(i));
            for (Map.Entry<String, String> old : remote.entrySet()) {
                if (!old.getKey().matches(PHOTO_NAME) || wanted.contains(old.getKey())) continue;
                HttpURLConnection delete = github(repo + "/contents/photos/" + old.getKey(), token, "application/vnd.github+json");
                delete.setRequestMethod("DELETE");
                delete.setDoOutput(true);
                try (OutputStream out = delete.getOutputStream()) {
                    out.write(new JSONObject().put("message", "Remove an unused photo").put("sha", old.getValue())
                            .toString().getBytes(StandardCharsets.UTF_8));
                }
                expect(delete.getResponseCode(), 200);
            }
        } catch (Exception e) {
            problem = String.valueOf(e.getMessage());
        } finally {
            syncingPhotos.set(false);
        }
        call("app.photosSynced", String.valueOf(downloaded), problem);
    }

    private void openCamera(int request) {
        runOnUiThread(() -> {
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, "pantry-" + System.currentTimeMillis() + ".jpg");
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                photo = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                        .putExtra(MediaStore.EXTRA_OUTPUT, photo)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                camera.setClipData(ClipData.newRawUri("photo", photo));
                startActivityForResult(camera, request);
            } catch (Exception e) {
                String problem = "Couldn't open the camera: " + e.getMessage();
                if (request == PHOTO) scanned(null, problem);
                else if (request == ITEM_CAMERA) call("app.itemWords", null, problem);
                else call("app.photoAdded", null, problem);
            }
        });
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
                    call("app.fetched", url, download(url, "text/html"), null);
                } catch (Exception e) {
                    call("app.fetched", url, null, String.valueOf(e.getMessage()));
                }
            }).start();
        }

        @JavascriptInterface
        public void render(String url) {
            if (url.startsWith("https://") || url.startsWith("http://")) {
                runOnUiThread(() -> MainActivity.this.render(url.replaceFirst("^http:", "https:")));
            }
        }

        @JavascriptInterface
        public void checkUpdate() {
            new Thread(MainActivity.this::checkForUpdate).start();
        }

        @JavascriptInterface
        public void installUpdate() {
            new Thread(MainActivity.this::installUpdate).start();
        }

        @JavascriptInterface
        public String version() {
            try {
                return String.valueOf(installedVersion());
            } catch (Exception e) {
                return "?";
            }
        }

        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, text), "Share")));
        }

        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> root.setKeepScreenOn(on));
        }

        // Reads each line in turn, replacing anything already being read.
        @JavascriptInterface
        public void speak(String text) {
            runOnUiThread(() -> MainActivity.this.speak(text));
        }

        @JavascriptInterface
        public void stopSpeaking() {
            runOnUiThread(() -> {
                unsaid = null;
                if (voiceReady) voice.stop();
            });
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                getSystemService(android.content.ClipboardManager.class)
                        .setPrimaryClip(android.content.ClipData.newPlainText("Ingredients", text));
                toast("Ingredients copied");
            });
        }

        @JavascriptInterface
        public String getSetting(String key) {
            return getSharedPreferences("sync", MODE_PRIVATE).getString(key, "");
        }

        @JavascriptInterface
        public void setSetting(String key, String value) {
            getSharedPreferences("sync", MODE_PRIVATE).edit().putString(key, value).apply();
        }

        /** Whether a token can open the family's repo, before an invite is sent or accepted. */
        @JavascriptInterface
        public void checkToken(String repo, String token) {
            new Thread(() -> {
                String problem = null;
                try {
                    checkName(repo);
                    HttpURLConnection c = github(repo + "/contents/pantry.json", token, "application/vnd.github.raw+json");
                    int code = c.getResponseCode();
                    // Nothing synced yet is fine, as long as the repo itself opens.
                    if (code == 404) code = github(repo, token, "application/vnd.github+json").getResponseCode();
                    expect(code, 200);
                } catch (java.net.UnknownHostException e) {
                    problem = "No internet connection.";
                } catch (Exception e) {
                    problem = String.valueOf(e.getMessage());
                }
                call("app.tokenChecked", problem);
            }).start();
        }

        @JavascriptInterface
        public void pull(String repo, String token) {
            new Thread(() -> MainActivity.this.pull(repo, token)).start();
        }

        @JavascriptInterface
        public void push(String repo, String token, String content, String sha) {
            new Thread(() -> MainActivity.this.push(repo, token, content, sha)).start();
        }

        @JavascriptInterface
        public void takePhoto() {
            openCamera(PHOTO);
        }

        @JavascriptInterface
        public void pickFiles() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "application/pdf"})
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), FILES));
        }

        @JavascriptInterface
        public void log(String line) {
            CrashLogger.write(MainActivity.this, line);
        }

        @JavascriptInterface
        public void clearLog() {
            CrashLogger.file(MainActivity.this).delete();
        }

        @JavascriptInterface
        public void shareLog() {
            String header;
            try {
                header = "Pantry " + installedVersion() + ", Android " + android.os.Build.VERSION.RELEASE
                        + ", " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL + "\n\n";
            } catch (Exception e) {
                header = "";
            }
            share(header + CrashLogger.read(MainActivity.this));
        }

        @JavascriptInterface
        public void syncPhotos(String repo, String token, String names) {
            new Thread(() -> MainActivity.this.syncPhotos(repo, token, names)).start();
        }

        @JavascriptInterface
        public void coles(String items, int start) {
            runOnUiThread(() -> {
                if (coles != null) return;
                try {
                    coles = new ColesShop(MainActivity.this, items, start,
                            (id, product) -> call("app.colesAdded", id, product), () -> coles = null);
                    root.addView(coles.view);
                } catch (org.json.JSONException e) {
                    toast("Couldn't open Coles");
                }
            });
        }

        @JavascriptInterface
        public void appearance(String mode) {
            getSharedPreferences("sync", MODE_PRIVATE).edit()
                    .putString("theme", mode.equals("light") || mode.equals("dark") ? mode : "").commit();
            runOnUiThread(() -> onConfigurationChanged(getResources().getConfiguration()));
        }

        @JavascriptInterface
        public boolean dark() {
            return isDark(getResources().getConfiguration());
        }

        // Google's scanner does the camera work, so no camera permission is needed.
        @JavascriptInterface
        public void scanBarcode() {
            runOnUiThread(() -> GmsBarcodeScanning.getClient(MainActivity.this,
                    new GmsBarcodeScannerOptions.Builder().enableAutoZoom().build())
                    .startScan()
                    .addOnSuccessListener(found -> {
                        String code = found.getRawValue();
                        if (code != null && code.matches("\\d{6,14}")) call("app.barcode", code, null);
                        else call("app.barcode", null, "That isn't a product barcode.");
                    })
                    .addOnFailureListener(e -> call("app.barcode", null,
                            "The scanner isn't ready yet. Check you're online and try again in a minute.")));
        }

        @JavascriptInterface
        public void findPicture(String id, String query) {
            if (query.length() <= 200) new Thread(() -> searchPicture(id, query)).start();
        }

        @JavascriptInterface
        public void lookupBarcode(String code) {
            if (code.matches("\\d{6,14}")) new Thread(() -> findProduct(code)).start();
        }

        @JavascriptInterface
        public void itemPhoto() {
            openCamera(ITEM_CAMERA);
        }

        @JavascriptInterface
        public void defrost(boolean on) {
            getSharedPreferences("sync", MODE_PRIVATE).edit().putString("defrost", on ? "on" : "").commit();
            Reminder.schedule(MainActivity.this);
            if (on && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY));
            }
        }

        @JavascriptInterface
        public void marinate(String hour) {
            if (!hour.matches("|[0-9]|1[0-9]|2[0-3]")) return;
            getSharedPreferences("sync", MODE_PRIVATE).edit().putString("marinate", hour).commit();
            Reminder.schedule(MainActivity.this);
            if (!hour.isEmpty() && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY));
            }
        }

        @JavascriptInterface
        public void planReminder(String day, String minutes) {
            if (!day.matches("|[1-7]") || !minutes.matches("\\d{1,4}") || Integer.parseInt(minutes) >= 24 * 60) return;
            getSharedPreferences("sync", MODE_PRIVATE).edit().putString("planDay", day).putString("planTime", minutes).commit();
            Reminder.schedule(MainActivity.this);
            if (!day.isEmpty() && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY));
            }
        }

        @JavascriptInterface
        public void remind(String hour) {
            if (!hour.matches("|[0-9]|1[0-9]|2[0-3]")) return;
            // Saved straight away, so the page shows the new choice.
            getSharedPreferences("sync", MODE_PRIVATE).edit().putString("remind", hour).commit();
            Reminder.schedule(MainActivity.this);
            if (!hour.isEmpty() && Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NOTIFY));
            }
        }

        @JavascriptInterface
        public void calendars() {
            if (checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED) {
                new Thread(MainActivity.this::listCalendars).start();
            }
        }

        @JavascriptInterface
        public void calendar(String from, String to, boolean ask) {
            if (checkSelfPermission(Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED) {
                if (ask) call("app.calendarAllowed", "yes");
                else new Thread(() -> readCalendar(from, to)).start();
            } else if (ask) {
                runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.READ_CALENDAR}, CALENDAR));
            } else {
                call("app.events", from, null, "denied");
            }
        }

        @JavascriptInterface
        public void timer(int seconds, String label) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(AlarmClock.ACTION_SET_TIMER)
                            .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                            .putExtra(AlarmClock.EXTRA_MESSAGE, label)
                            .putExtra(AlarmClock.EXTRA_SKIP_UI, true));
                    toast("Timer started");
                } catch (Exception e) {
                    toast("No clock app could start a timer");
                }
            });
        }

        @JavascriptInterface
        public void recipePhoto() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("image/*"), RECIPE_PICK));
        }

        @JavascriptInterface
        public void recipeCamera() {
            openCamera(RECIPE_CAMERA);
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
        public void pickDuration(String key, String label, int minutes) {
            // The clock dial on a 24 hour face, so it reads as hours and minutes up to 23:59.
            runOnUiThread(() -> {
                android.app.TimePickerDialog clock = new android.app.TimePickerDialog(MainActivity.this,
                        (view, hours, mins) -> call("app.duration", key, String.valueOf(hours * 60 + mins)),
                        Math.min(minutes / 60, 23), minutes % 60, true);
                clock.setTitle(label + " (hours : minutes)");
                clock.show();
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
        if (request == RECIPE_CAMERA) {
            Uri taken = photo;
            photo = null;
            if (taken == null) return;
            if (result == RESULT_OK) addPhoto(taken, taken);
            else getContentResolver().delete(taken, null, null);
            return;
        }
        if (request == RECIPE_PICK) {
            if (result == RESULT_OK && data != null && data.getData() != null) addPhoto(data.getData(), null);
            return;
        }
        if (request == ITEM_CAMERA) {
            Uri taken = photo;
            photo = null;
            if (taken == null) return;
            if (result == RESULT_OK) readItem(taken);
            else getContentResolver().delete(taken, null, null);
            return;
        }
        if (request == PHOTO) {
            Uri taken = photo;
            photo = null;
            if (taken == null) return;
            if (result == RESULT_OK) {
                recognise(java.util.Collections.singletonList(taken), taken);
            } else {
                getContentResolver().delete(taken, null, null);
                scanned(null, "cancelled");
            }
            return;
        }
        if (request == FILES) {
            List<Uri> files = new ArrayList<>();
            if (result == RESULT_OK && data != null) {
                ClipData many = data.getClipData();
                if (many != null) {
                    for (int i = 0; i < Math.min(many.getItemCount(), MAX_PAGES); i++) files.add(many.getItemAt(i).getUri());
                } else if (data.getData() != null) {
                    files.add(data.getData());
                }
            }
            if (files.isEmpty()) scanned(null, "cancelled");
            else recognise(files, null);
            return;
        }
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
