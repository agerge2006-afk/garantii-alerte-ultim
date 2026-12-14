package ro.garantii.alerte;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

public class MainActivity extends AppCompatActivity {

    private static final String SITE_SETTINGS_URL =
            "https://garantii-alerte-ultim.agerge2006.workers.dev/";
    private static final String SITE_HOST =
            "garantii-alerte-ultim.agerge2006.workers.dev";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private Uri cameraImageUri;

    private final ActivityResultLauncher<String> cameraPermissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (granted) {
                    launchDirectCamera();
                } else {
                    launchFileFallback();
                }
            });

    private final ActivityResultLauncher<Intent> cameraCaptureLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                if (result.getResultCode() == RESULT_OK && cameraImageUri != null) {
                    filePathCallback.onReceiveValue(new Uri[]{cameraImageUri});
                } else {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = null;
                cameraImageUri = null;
            });

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] results = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null) {
                        int count = data.getClipData().getItemCount();
                        results = new Uri[count];
                        for (int i = 0; i < count; i++) {
                            results[i] = data.getClipData().getItemAt(i).getUri();
                        }
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            });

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

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams fileChooserParams) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    launchDirectCamera();
                } else {
                    cameraPermissionLauncher.launch(Manifest.permission.CAMERA);
                }
                return true;
            }
        });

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

    private void launchDirectCamera() {
        try {
            File scansDir = new File(getCacheDir(), "scans");
            if (!scansDir.exists() && !scansDir.mkdirs()) {
                launchFileFallback();
                return;
            }
            File photoFile = File.createTempFile("doc_", ".jpg", scansDir);
            cameraImageUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    photoFile
            );

            Intent takePictureIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            takePictureIntent.putExtra(MediaStore.EXTRA_OUTPUT, cameraImageUri);
            takePictureIntent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            takePictureIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            cameraCaptureLauncher.launch(takePictureIntent);
        } catch (IOException | IllegalArgumentException e) {
            launchFileFallback();
        }
    }

    private void launchFileFallback() {
        Intent contentIntent = new Intent(Intent.ACTION_GET_CONTENT);
        contentIntent.addCategory(Intent.CATEGORY_OPENABLE);
        contentIntent.setType("image/*");
        try {
            fileChooserLauncher.launch(Intent.createChooser(contentIntent, "Alege documentul"));
        } catch (Exception e) {
            if (filePathCallback != null) {
                filePathCallback.onReceiveValue(null);
                filePathCallback = null;
            }
        }
    }

    private void openExternalUrl(String url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(intent);
        } catch (Exception ignored) {
        }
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
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
