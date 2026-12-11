package ro.garantii.alerte.ultim;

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

    private static final String TARGET_WEB_URL =
            "https://garantii-alerte-ultim.agerge2006.workers.dev/";
    private static final String TARGET_WEB_HOST =
            "garantii-alerte-ultim.agerge2006.workers.dev";
    private static final String OLD_SITE_HOST =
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
            private String normalizeUrl(String rawUrl) {
                if (rawUrl == null) return null;
                if (rawUrl.contains(OLD_SITE_HOST)) {
                    return TARGET_WEB_URL;
                }
                return rawUrl;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null) {
                    String host = uri.getHost();
                    String full = uri.toString();
                    if (TARGET_WEB_HOST.equalsIgnoreCase(host) || OLD_SITE_HOST.equalsIgnoreCase(host) || full.contains(OLD_SITE_HOST)) {
                        openExternalUrl(normalizeUrl(full));
                        return true;
                    }
                }
                return false;
            }

            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url != null && (url.contains(TARGET_WEB_HOST) || url.contains(OLD_SITE_HOST))) {
                    openExternalUrl(normalizeUrl(url));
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
                        "    padding-left: 4px !important;" +
                        "    padding-right: 6px !important;" +
                        "    gap: 2px !important;" +
                        "    overflow: visible !important;" +
                        "  }" +
                        "  header a, header button, nav a, nav button, .header a, .header button {" +
                        "    padding: 3px 4px !important;" +
                        "    font-size: 9px !important;" +
                        "    white-space: nowrap !important;" +
                        "    flex-shrink: 0 !important;" +
                        "  }" +
                        "  header span, header div, .header span, .header div {" +
                        "    font-size: 10px !important;" +
                        "    line-height: 1.15 !important;" +
                        "    white-space: normal !important;" +
                        "    overflow: visible !important;" +
                        "    text-overflow: clip !important;" +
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
                        "  var targetUrl = " + JSONObject.quote(TARGET_WEB_URL) + ";" +
                        "  var oldHost = " + JSONObject.quote(OLD_SITE_HOST) + ";" +
                        "  function patchWebLinks() {" +
                        "    var allLinks = document.querySelectorAll('a[href]');" +
                        "    for (var k = 0; k < allLinks.length; k++) {" +
                        "      var h = allLinks[k].getAttribute('href') || '';" +
                        "      if (h.indexOf(oldHost) !== -1 || h.indexOf('#setari') !== -1 || h.indexOf('#settings') !== -1) {" +
                        "        allLinks[k].setAttribute('href', targetUrl);" +
                        "      }" +
                        "    }" +
                        "  }" +
                        "  patchWebLinks();" +
                        "  if (window.__garantiiUltimWebHook) return;" +
                        "  window.__garantiiUltimWebHook = true;" +
                        "  function openUltimWeb() {" +
                        "    if (window.AndroidBridge && window.AndroidBridge.openSiteSettings) {" +
                        "      window.AndroidBridge.openSiteSettings();" +
                        "    } else if (window.AndroidBridge && window.AndroidBridge.openExternalLink) {" +
                        "      window.AndroidBridge.openExternalLink(targetUrl);" +
                        "    } else {" +
                        "      window.open(targetUrl, '_blank', 'noopener,noreferrer');" +
                        "    }" +
                        "  }" +
                        "  function isWebActionTarget(el) {" +
                        "    var cur = el;" +
                        "    for (var i = 0; i < 4 && cur && cur !== document.body; i++) {" +
                        "      var txt = (cur.innerText || cur.textContent || '').trim().toLowerCase();" +
                        "      var href = (cur.getAttribute && cur.getAttribute('href') || '').toLowerCase();" +
                        "      var id = (cur.id || '').toLowerCase();" +
                        "      if (txt === 'web' || txt === 'setări' || txt === 'setari' || txt === 'settings' || " +
                        "          href.indexOf(oldHost) !== -1 || href.indexOf('#setari') !== -1 || " +
                        "          href.indexOf('#settings') !== -1 || id.indexOf('setari') !== -1) {" +
                        "        return true;" +
                        "      }" +
                        "      cur = cur.parentElement;" +
                        "    }" +
                        "    return false;" +
                        "  }" +
                        "  window.addEventListener('click', function(e) {" +
                        "    if (isWebActionTarget(e.target)) {" +
                        "      e.preventDefault();" +
                        "      e.stopPropagation();" +
                        "      if (e.stopImmediatePropagation) e.stopImmediatePropagation();" +
                        "      openUltimWeb();" +
                        "      return false;" +
                        "    }" +
                        "  }, true);" +
                        "  var obs = new MutationObserver(function() {" +
                        "    patchWebLinks();" +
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
        String finalUrl = (url == null || url.contains(OLD_SITE_HOST)) ? TARGET_WEB_URL : url;
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(finalUrl));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }

    public class WebAppInterface {
        @JavascriptInterface
        public void openSiteSettings() {
            runOnUiThread(() -> openExternalUrl(TARGET_WEB_URL));
        }

        @JavascriptInterface
        public void openExternalLink(String url) {
            String clean = (url == null || url.contains(OLD_SITE_HOST)) ? TARGET_WEB_URL : url;
            if (clean.startsWith("https://") || clean.startsWith("http://")) {
                runOnUiThread(() -> openExternalUrl(clean));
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
