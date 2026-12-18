package tn.architectesjerba.adherents;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ProgressBar;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Application « AAJ Adhérents » : une fenêtre plein écran sur l'espace
 * adhérents du site. Le contenu vient toujours du site en ligne, donc toute
 * mise à jour du site est visible immédiatement dans l'application, sans
 * réinstaller l'APK.
 */
public class MainActivity extends Activity {

    private static final String HOST = "aaj-web.com";
    private static final String START_URL = "https://" + HOST + "/espace-adherents";
    private static final int REQ_FILE_CHOOSER = 1001;
    private static final int REQ_STORAGE = 1002;
    private static final int REQ_CAMERA = 1003;

    private WebView webView;
    private ProgressBar progress;
    private ValueCallback<Uri[]> fileCallback;
    // Demande de caméra du site (connexion par carte, scanner de QR code) en
    // attente de la permission Android.
    private PermissionRequest pendingCamera;

    // Téléchargement de fichier généré dans la page (blob:/data:) en attente
    // de la permission de stockage (Android 9 et moins).
    private byte[] pendingBytes;
    private String pendingName;
    private String pendingMime;

    /** Script injecté : retient le nom de fichier des liens « download ». */
    private static final String DOWNLOAD_NAME_TRACKER =
            "(function(){if(window.__aajTracker)return;window.__aajTracker=1;"
            + "function rec(a){try{if(a&&a.hasAttribute&&a.hasAttribute('download')){"
            + "window.__aajDownloadName=a.getAttribute('download')||'';}}catch(e){}}"
            + "document.addEventListener('click',function(e){var t=e.target;"
            + "while(t&&t.tagName!=='A')t=t.parentElement;rec(t);},true);"
            + "var c=HTMLAnchorElement.prototype.click;"
            + "HTMLAnchorElement.prototype.click=function(){rec(this);return c.apply(this,arguments);};"
            + "})();";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        webView = new WebView(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setIndeterminate(false);
        progress.setMax(100);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, (int) (4 * getResources().getDisplayMetrics().density));
        root.addView(progress, lp);
        setContentView(root);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setSupportMultipleWindows(false);
        // Permet au site de savoir qu'il tourne dans l'application.
        s.setUserAgentString(s.getUserAgentString() + " AAJApp/Android");

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new Bridge(), "AAJAndroid");
        webView.setWebViewClient(new Client());
        webView.setWebChromeClient(new Chrome());
        webView.setDownloadListener(this::onDownload);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            Uri data = getIntent() != null ? getIntent().getData() : null;
            webView.loadUrl(data != null && isInternal(data) ? data.toString() : START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private static boolean isInternal(Uri uri) {
        String host = uri.getHost();
        String scheme = uri.getScheme();
        return host != null
                && ("https".equals(scheme) || "http".equals(scheme))
                && (host.equals(HOST) || host.equals("www." + HOST));
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Aucune application pour ouvrir ce lien", Toast.LENGTH_SHORT).show();
        }
    }

    // ------------------------------------------------------------------ Web

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme();
            if ("blob".equals(scheme) || "data".equals(scheme)) return false;
            if (isInternal(uri)) return false;
            // Liens externes (Google Maps, Facebook, mailto:, tel:…) : appli dédiée.
            openExternal(uri);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            progress.setVisibility(View.VISIBLE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            progress.setVisibility(View.GONE);
            view.evaluateJavascript(DOWNLOAD_NAME_TRACKER, null);
            CookieManager.getInstance().flush();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showOffline();
            }
        }
    }

    private class Chrome extends WebChromeClient {
        /** Caméra : uniquement pour le site AAJ (vérification de la carte, QR code). */
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> {
                boolean wantsVideo = false;
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) wantsVideo = true;
                }
                if (!wantsVideo || !isInternal(request.getOrigin())) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    if (pendingCamera != null) pendingCamera.deny();
                    pendingCamera = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            });
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingCamera == request) pendingCamera = null;
        }

        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            progress.setProgress(newProgress);
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent intent = params.createIntent();
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(intent, "Choisir un fichier"), REQ_FILE_CHOOSER);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                Toast.makeText(MainActivity.this, "Impossible d'ouvrir le sélecteur de fichiers",
                        Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE_CHOOSER) {
            if (fileCallback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    result = new Uri[n];
                    for (int i = 0; i < n; i++) result[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    result = new Uri[]{data.getData()};
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void showOffline() {
        String html = "<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<style>body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;"
                + "justify-content:center;height:90vh;margin:0;padding:24px;text-align:center;color:#0A192F}"
                + "h1{font-size:20px}p{color:#3F4A5C}button{margin-top:16px;background:#0A192F;color:#fff;"
                + "border:0;padding:14px 28px;font-weight:bold;letter-spacing:2px;font-size:14px}</style></head>"
                + "<body><h1>Pas de connexion</h1><p>Vérifiez votre connexion Internet puis réessayez.</p>"
                + "<button onclick=\"location.href='" + START_URL + "'\">RÉESSAYER</button></body></html>";
        webView.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    // ------------------------------------------------------------ Downloads

    private void onDownload(String url, String userAgent, String contentDisposition,
                            String mimeType, long contentLength) {
        if (url.startsWith("blob:")) {
            // Fichier généré dans la page : on le relit en JS puis on le
            // transmet en base64 au code natif.
            String js = "(function(){var u=" + jsString(url) + ";"
                    + "fetch(u).then(function(r){return r.blob();}).then(function(b){"
                    + "var f=new FileReader();f.onloadend=function(){"
                    + "AAJAndroid.saveDataUrl(f.result,window.__aajDownloadName||'',b.type||'');};"
                    + "f.readAsDataURL(b);}).catch(function(){AAJAndroid.failed();});})();";
            webView.evaluateJavascript(js, null);
            return;
        }
        if (url.startsWith("data:")) {
            webView.evaluateJavascript("window.__aajDownloadName||''", value -> {
                String name = value == null ? "" : value.replaceAll("^\"|\"$", "");
                new Bridge().saveDataUrl(url, name, mimeType);
            });
            return;
        }

        webView.evaluateJavascript("window.__aajDownloadName||''", value -> {
            String hinted = value == null ? "" : value.replaceAll("^\"|\"$", "");
            String name = !hinted.isEmpty() ? hinted : URLUtil.guessFileName(url, contentDisposition, mimeType);
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                String cookies = CookieManager.getInstance().getCookie(url);
                if (cookies != null) req.addRequestHeader("Cookie", cookies);
                req.addRequestHeader("User-Agent", userAgent);
                if (mimeType != null) req.setMimeType(mimeType);
                req.setTitle(name);
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                dm.enqueue(req);
                Toast.makeText(this, "Téléchargement de « " + name + " »…", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                openExternal(Uri.parse(url));
            }
        });
    }

    private static String jsString(String s) {
        return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private class Bridge {
        @JavascriptInterface
        public void saveDataUrl(String dataUrl, String name, String mime) {
            try {
                int comma = dataUrl.indexOf(',');
                String meta = dataUrl.substring(0, comma);
                String payload = dataUrl.substring(comma + 1);
                byte[] bytes = meta.contains(";base64")
                        ? Base64.decode(payload, Base64.DEFAULT)
                        : Uri.decode(payload).getBytes("UTF-8");
                if (mime == null || mime.isEmpty()) {
                    mime = meta.startsWith("data:") ? meta.substring(5).split(";")[0] : "application/octet-stream";
                }
                if (name == null || name.isEmpty()) {
                    name = URLUtil.guessFileName("file", null, mime);
                }
                final byte[] b = bytes;
                final String n = name;
                final String m = mime;
                runOnUiThread(() -> saveBytes(b, n, m));
            } catch (Exception e) {
                failed();
            }
        }

        @JavascriptInterface
        public void failed() {
            runOnUiThread(() -> Toast.makeText(MainActivity.this,
                    "Le téléchargement a échoué", Toast.LENGTH_SHORT).show());
        }
    }

    private void saveBytes(byte[] bytes, String name, String mime) {
        try {
            Uri saved;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver cr = getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                saved = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (saved == null) throw new IllegalStateException("insert failed");
                try (OutputStream out = cr.openOutputStream(saved)) {
                    out.write(bytes);
                }
                v.clear();
                v.put(MediaStore.Downloads.IS_PENDING, 0);
                cr.update(saved, v, null, null);
            } else {
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                        != PackageManager.PERMISSION_GRANTED) {
                    pendingBytes = bytes;
                    pendingName = name;
                    pendingMime = mime;
                    requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
                    return;
                }
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(bytes);
                }
                saved = null;
            }
            Toast.makeText(this, "« " + name + " » enregistré dans Téléchargements", Toast.LENGTH_LONG).show();
            if (saved != null) {
                Intent open = new Intent(Intent.ACTION_VIEW);
                open.setDataAndType(saved, mime);
                open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(open);
                } catch (ActivityNotFoundException ignored) {
                    // Pas d'application pour ce type : le fichier reste dans Téléchargements.
                }
            }
        } catch (Exception e) {
            Toast.makeText(this, "Le téléchargement a échoué", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_CAMERA) {
            if (pendingCamera != null) {
                if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    pendingCamera.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    pendingCamera.deny();
                    Toast.makeText(this, "Caméra refusée : autorisez-la dans les réglages de l'application",
                            Toast.LENGTH_LONG).show();
                }
                pendingCamera = null;
            }
            return;
        }
        if (requestCode == REQ_STORAGE) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED
                    && pendingBytes != null) {
                saveBytes(pendingBytes, pendingName, pendingMime);
            } else {
                Toast.makeText(this, "Permission refusée : fichier non enregistré", Toast.LENGTH_SHORT).show();
            }
            pendingBytes = null;
        }
    }
}
