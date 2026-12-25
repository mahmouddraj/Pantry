package com.mahmouddraj.pantry;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.function.Consumer;

/**
 * The Coles website inside Pantry, stepping through the shopping list. The person signs in and adds
 * products themselves. This browser is separate from the app's page and has no way to call into it.
 */
final class ColesShop {
    private static final int GREEN = 0xFF2F6B4F;

    private final Activity activity;
    private final JSONArray items;
    private final Consumer<String> added;
    private final Runnable closed;
    final LinearLayout view;
    private final WebView web;
    private final TextView name;
    private final TextView detail;
    private int at;

    ColesShop(Activity activity, String json, int start, Consumer<String> added, Runnable closed) throws JSONException {
        this.activity = activity;
        this.added = added;
        this.closed = closed;
        items = new JSONArray(json);
        if (items.length() == 0) throw new JSONException("Nothing to shop for");

        view = new LinearLayout(activity);
        view.setOrientation(LinearLayout.VERTICAL);
        view.setBackgroundColor(Color.WHITE);
        // Stops touches reaching the list underneath.
        view.setClickable(true);

        LinearLayout top = bar();
        top.addView(button("\u2715", v -> close()));
        LinearLayout titles = new LinearLayout(activity);
        titles.setOrientation(LinearLayout.VERTICAL);
        name = text(18);
        detail = text(13);
        titles.addView(name);
        titles.addView(detail);
        top.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        view.addView(top);

        ProgressBar progress = new ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal);
        view.addView(progress, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(4)));

        web = new WebView(activity);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        // Keeps you signed in between visits.
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return !"https".equals(request.getUrl().getScheme());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView v, int percent) {
                progress.setProgress(percent);
                progress.setVisibility(percent < 100 ? View.VISIBLE : View.INVISIBLE);
            }
        });
        view.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));

        LinearLayout bottom = bar();
        bottom.addView(button("Previous", v -> go(at - 1)), share(1));
        bottom.addView(button("Skip", v -> go(at + 1)), share(1));
        bottom.addView(button("Added \u2713 Next", v -> {
            added.accept(items.optJSONObject(at).optString("id"));
            go(at + 1);
        }), share(2));
        view.addView(bottom);

        at = Math.max(0, Math.min(start, items.length() - 1));
        load();
    }

    private void go(int next) {
        if (next < 0) return;
        if (next >= items.length()) {
            Toast.makeText(activity, "That's the end of your list. Check your Coles trolley.", Toast.LENGTH_LONG).show();
            return;
        }
        at = next;
        load();
    }

    private void load() {
        JSONObject item = items.optJSONObject(at);
        name.setText(item.optString("name"));
        String amount = item.optString("amount");
        detail.setText((at + 1) + " of " + items.length() + (amount.isEmpty() ? "" : " \u00b7 need " + amount));
        Uri address = Uri.parse(item.optString("url"));
        if ("https".equals(address.getScheme()) && "www.coles.com.au".equals(address.getHost())) {
            web.loadUrl(address.toString());
        }
    }

    boolean back() {
        if (web.canGoBack()) web.goBack();
        else close();
        return true;
    }

    void close() {
        CookieManager.getInstance().flush();
        ((ViewGroup) view.getParent()).removeView(view);
        web.destroy();
        closed.run();
    }

    private LinearLayout bar() {
        LinearLayout bar = new LinearLayout(activity);
        bar.setBackgroundColor(GREEN);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(8), dp(4), dp(8), dp(4));
        return bar;
    }

    private Button button(String label, View.OnClickListener click) {
        Button button = new Button(activity, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setAllCaps(false);
        button.setOnClickListener(click);
        button.setMinWidth(dp(48));
        button.setMinimumWidth(dp(48));
        return button;
    }

    private TextView text(int size) {
        TextView text = new TextView(activity);
        text.setTextColor(Color.WHITE);
        text.setTextSize(size);
        text.setSingleLine(true);
        text.setEllipsize(TextUtils.TruncateAt.END);
        return text;
    }

    private static LinearLayout.LayoutParams share(int weight) {
        return new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight);
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
