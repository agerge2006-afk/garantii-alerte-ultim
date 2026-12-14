package ro.garantii.alerte;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

public class MainActivity extends AppCompatActivity {

    // Pune aici URL-ul complet al site-ului tău Cloudflare (ex: https://nume-worker.workers.dev/#documente)
    private static final String SITE_SETTINGS_URL =
            "https://garantii-site.agerge2006.workers.dev/#setari";
    // Pune aici doar host-ul (fără https:// și fără /), ex: nume-worker.workers.dev
    private static final String SITE_HOST =
            "garantii-site.agerge2006.workers.dev";

    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new WebAppInterface(), "AndroidBridge");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && SITE_HOST.equalsIgnoreCase(uri.getHost())) {
                    openExternalUrl(uri.toString());
                    return true;
                }
                return false;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && url.contains(SITE_HOST)) {
                    openExternalUrl(url);
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);

                String css =
                        "html, body { max-width: 100vw !important; overflow-x: hidden !important; }" +
                        "@media (max-width: 480px) {" +
                        "  header, nav, .header, .top-bar, .navbar {" +
                        "    width: 100% !important;" +
                        "    max-width: 100vw !important;" +
                        "    box-sizing: border-box !important;" +
                        "    padding-left: 6px !important;" +
                        "    padding-right: 6px !important;" +
                        "    gap: 2px !important;" +
                        "    overflow: hidden !important;" +
                        "  }" +
                        "  header > div {" +
                        "    max-width: 100% !important;" +
                        "    gap: 4px !important;" +
                        "    padding-left: 4px !important;" +
                        "    padding-right: 4px !important;" +
                        "  }" +
                        "  header a, header button, nav a, nav button, .header a, .header button {" +
                        "    padding: 3px 5px !important;" +
                        "    font-size: 9px !important;" +
                        "    line-height: 1.1 !important;" +
                        "    white-space: nowrap !important;" +
                        "  }" +
                        "  header span, header div, .header span, .header div {" +
                        "    font-size: 10px !important;" +
                        "    line-height: 1.15 !important;" +
                        "    min-width: 0 !important;" +
                        "  }" +
                        "}";

                String styleJs =
                        "(function() {" +
                        "  if (document.getElementById('fix-topbar-style')) return;" +
                        "  var style = document.createElement('style');" +
                        "  style.id = 'fix-topbar-style';" +
                        "  style.type = 'text/css';" +
                        "  style.appendChild(document.createTextNode(" + JSONObject.quote(css) + "));" +
                        "  (document.head || document.documentElement).appendChild(style);" +
                        "})();";

                String js =
                        "(function() {" +
                        "  function renameSettingsToWeb() {" +
                        "    var candidates = document.querySelectorAll('a, button, span, div');" +
                        "    for (var i = 0; i < candidates.length; i++) {" +
                        "      var el = candidates[i];" +
                        "      if (el.children && el.children.length > 0) continue;" +
                        "      var raw = (el.textContent || '').trim();" +
                        "      var low = raw.toLowerCase();" +
                        "      if (low === 'setări' || low === 'setari' || low === 'settings') {" +
                        "        el.setAttribute('data-was-settings', '1');" +
                        "        el.textContent = 'Web';" +
                        "      }" +
                        "    }" +
                        "  }" +
                        "  renameSettingsToWeb();" +
                        "  if (window.__garantiiSettingsHookInstalled) return;" +
                        "  window.__garantiiSettingsHookInstalled = true;" +
                        "  function triggerSiteSettings() {" +
                        "    if (window.AndroidBridge && window.AndroidBridge.openSiteSettings) {" +
                        "      window.AndroidBridge.openSiteSettings();" +
                        "    } else {" +
                        "      window.location.href = '" + SITE_SETTINGS_URL + "';" +
                        "    }" +
                        "  }" +
                        "  function isSettingsTarget(el) {" +
                        "    var cur = el;" +
                        "    for (var i = 0; i < 4 && cur && cur !== document.body; i++) {" +
                        "      var txt = (cur.innerText || cur.textContent || '').trim().toLowerCase();" +
                        "      var href = (cur.getAttribute && cur.getAttribute('href') || '').toLowerCase();" +
                        "      var id = (cur.id || '').toLowerCase();" +
                        "      var wasSettings = cur.getAttribute && cur.getAttribute('data-was-settings') === '1';" +
                        "      if (wasSettings || txt === 'web' || txt === 'setări' || txt === 'setari' || txt === 'settings' || " +
                        "          href.indexOf('#setari') !== -1 || href.indexOf('#settings') !== -1 || " +
                        "          id.indexOf('setari') !== -1) {" +
                        "        return true;" +
                        "      }" +
                        "      cur = cur.parentElement;" +
                        "    }" +
                        "    return false;" +
                        "  }" +
                        "  window.addEventListener('click', function(e) {" +
                        "    if (isSettingsTarget(e.target)) {" +
                        "      e.preventDefault();" +
                        "      e.stopPropagation();" +
                        "      if (e.stopImmediatePropagation) e.stopImmediatePropagation();" +
                        "      triggerSiteSettings();" +
                        "      return false;" +
                        "    }" +
                        "  }, true);" +
                        "  var obs = new MutationObserver(function() {" +
                        "    renameSettingsToWeb();" +
                        "    var links = document.querySelectorAll('a[href*=\"#setari\"], a[href*=\"#settings\"]');" +
                        "    for (var j = 0; j < links.length; j++) {" +
                        "      links[j].setAttribute('data-orig-href', links[j].getAttribute('href'));" +
                        "      links[j].removeAttribute('href');" +
                        "    }" +
                        "  });" +
                        "  if (document.body) {" +
                        "    obs.observe(document.body, { childList: true, subtree: true });" +
                        "  }" +
                        "})();";

                view.evaluateJavascript(styleJs, null);
                view.evaluateJavascript(js, null);
            }
        });

        webView.loadUrl("file:///android_asset/index.html");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    finish();
                }
            }
        });
    }

    private void openExternalUrl(String url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }

    public class WebAppInterface {
        @JavascriptInterface
        public void openSiteSettings() {
            runOnUiThread(() -> openExternalUrl(SITE_SETTINGS_URL));
        }

        @JavascriptInterface
        public void openExternalLink(String url) {
            if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
                runOnUiThread(() -> openExternalUrl(url));
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
