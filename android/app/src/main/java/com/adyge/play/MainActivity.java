package com.adyge.play;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.http.SslCertificate;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.List;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * «Адыгэ» на телефоне: полноэкранный WebView с сервером ведущего.
 *
 * Схема работы:
 *  1. При первом запуске — экран подключения: адрес ноутбука (или ссылка «Открыть в приложении»
 *     с веб-страницы: adyge://connect?host=…&port=…).
 *  2. Адрес проверяется по /api/health (сначала https, затем http), запоминается.
 *  3. Далее всё открывается из браузера сервера — тот же интерфейс, что и веб-версия.
 *
 * Сервер работает по обычному http. Если он вдруг отвечает по https с сертификатом, которого
 * нет в системе, приложение покажет отпечаток и спросит «Доверять?» — и запомнит ответ.
 */
public class MainActivity extends AppCompatActivity {
    private static final String PREFS = "adyge";
    private static final String KEY_BASE = "baseUrl";
    private static final String KEY_FP_PREFIX = "fp_";

    private WebView web;
    private View setupPanel, errorPanel, progress;
    private EditText hostInput, portInput;
    private TextView setupStatus, errorText;
    private Button connectButton;
    private SharedPreferences prefs;
    private String baseUrl;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        setTitle(R.string.back_title);

        web = findViewById(R.id.web);
        setupPanel = findViewById(R.id.setup_panel);
        errorPanel = findViewById(R.id.error_panel);
        progress = findViewById(R.id.progress);
        hostInput = findViewById(R.id.host_input);
        portInput = findViewById(R.id.port_input);
        setupStatus = findViewById(R.id.setup_status);
        errorText = findViewById(R.id.error_text);
        connectButton = findViewById(R.id.connect_button);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        // Пульт игрока не должен гаснуть посреди партии
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        initWebView();
        connectButton.setOnClickListener(v -> connectFromInputs());
        portInput.setOnEditorActionListener((v, actionId, event) -> { connectFromInputs(); return true; });
        findViewById(R.id.retry_button).setOnClickListener(v -> {
            hide(errorPanel);
            web.loadUrl(currentUrl());
        });
        findViewById(R.id.change_button).setOnClickListener(v -> showSetup());

        // «Назад»: сначала страница игры возвращает на предыдущий экран внутри игры
        // (магазин → профиль → главный). Если возвращаться некуда — приложение сворачивается
        // по второму нажатию; экран настройки сервера открывается только с экрана ошибки связи.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (setupPanel.getVisibility() == View.VISIBLE) { finish(); return; }
                if (web.getVisibility() != View.VISIBLE) { finish(); return; }
                web.evaluateJavascript(
                    "(function(){ try { return !!(window.adygeBack && window.adygeBack()); } catch (e) { return false; } })()",
                    value -> { if (!"true".equals(value)) exitPressed(); });
            }
        });

        if (!handleIntent(getIntent(), false)) {
            String saved = prefs.getString(KEY_BASE, null);
            if (saved != null) { baseUrl = saved; openServer(null); }
            else showSetup();
        }
    }

    @Override
    protected void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        handleIntent(intent, true);
    }

    /** adyge://connect?host=…&port=…&code=… или adyge://setup. Возвращает true, если ссылка обработана.
     *  Случайное нажатие на такую ссылку в игре не должно выбрасывать на экран настройки адреса:
     *  если приложение уже подключено к этому же серверу — просто открываем игру; к другому —
     *  сначала переспрашиваем. */
    private boolean handleIntent(Intent intent, boolean fromRuntime) {
        if (intent == null || intent.getData() == null) return false;
        Uri data = intent.getData();
        if (!"adyge".equals(data.getScheme())) return false;
        if ("setup".equals(data.getHost())) {
            if (baseUrl != null) confirmChangeServer(null, null, null);
            else showSetup();
            return true;
        }
        if (!"connect".equals(data.getHost())) return false;
        String host = data.getQueryParameter("host");
        String port = data.getQueryParameter("port");
        String code = data.getQueryParameter("code");
        if (host == null || host.trim().isEmpty()) return false;
        int portNum = port == null || port.trim().isEmpty() ? 3000 : parseIntOr(port, 3000);
        Uri saved = baseUrl == null ? null : Uri.parse(baseUrl);
        boolean sameServer = saved != null && saved.getHost() != null
            && saved.getHost().equalsIgnoreCase(host.trim()) && portOf(saved) == portNum;
        if (sameServer) { openServer(code); return true; }
        if (baseUrl != null) { confirmChangeServer(host.trim(), portNum, code); return true; }
        applySetupInputs(host.trim(), portNum);
        connect(host.trim(), portNum, code);
        return true;
    }

    private void applySetupInputs(String host, int port) {
        hostInput.setText(host);
        portInput.setText(String.valueOf(port));
        if (setupPanel.getVisibility() != View.VISIBLE) showSetup();
    }

    /** «Сменить сервер?» — только с подтверждения; данные игрока хранятся на сервере и не теряются */
    private void confirmChangeServer(String host, Integer port, String code) {
        String current = baseUrl == null ? "" : baseUrl;
        new AlertDialog.Builder(this)
            .setTitle(R.string.change_title)
            .setMessage(getString(R.string.change_message, current))
            .setPositiveButton(R.string.change_yes, (d, which) -> {
                showSetup();
                if (host != null) {
                    applySetupInputs(host, port == null ? 3000 : port);
                    connect(host, port == null ? 3000 : port, code);
                }
            })
            .setNegativeButton(R.string.change_no, null)
            .setCancelable(true)
            .show();
    }

    // ---------------------------------------------------------------- WebView

    @SuppressLint({"SetJavaScriptEnabled", "InlineApi"})
    private void initWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        WebView.setWebContentsDebuggingEnabled(false);

        // Мост для страницы игры: в профиле есть «Сменить сервер» — если адрес ноутбука
        // ведущего изменился, игрок меняет его сам, не дожидаясь ошибки связи
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public void showSetup() {
                runOnUiThread(() -> { if (baseUrl != null) confirmChangeServer(null, null, null); else showSetup(); });
            }
            @JavascriptInterface public String getServerUrl() { return baseUrl == null ? "" : baseUrl; }
        }, "AdygeNative");

        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int newProgress) {
                progress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                // Всё, что относится к серверу ведущего, открываем здесь; остальное — в браузер.
                if (isSameServer(u)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }

            @Override public void onPageFinished(WebView view, String url) {
                hide(progress);
                // Куки сессии нужно сбросить на диск, чтобы вход сохранялся между запусками
                CookieManager.getInstance().flush();
                // Игра — одностраничное приложение: история WebView не нужна
                if (url != null && url.startsWith(baseUrl == null ? "\u0000" : baseUrl)) web.clearHistory();
                if (url != null && url.startsWith(baseUrl == null ? "\u0000" : baseUrl)) hide(errorPanel);
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) showError(error.getErrorCode() + "");
            }

            @Override public void onReceivedSslError(WebView view, final SslErrorHandler handler, SslError error) {
                String fp = fingerprintOf(error.getCertificate());
                String key = KEY_FP_PREFIX + hostPortOf(error.getUrl());
                if (fp != null && fp.equals(prefs.getString(key, null))) { handler.proceed(); return; }
                askToTrust(hostPortOf(error.getUrl()), fp, new Runnable() {
                    @Override public void run() { handler.proceed(); }
                }, new Runnable() {
                    @Override public void run() { handler.cancel(); showError("ssl"); }
                });
            }
        });
    }

    private long lastBackAt = 0;
    private android.widget.Toast backToast;

    /** «Назад» на главном экране: первое нажатие — подсказка, второе за 2 секунды — свернуть приложение */
    private void exitPressed() {
        long now = System.currentTimeMillis();
        if (now - lastBackAt < 2000) {
            if (backToast != null) backToast.cancel();
            moveTaskToBack(true);
            lastBackAt = 0;
            return;
        }
        lastBackAt = now;
        if (backToast != null) backToast.cancel();
        backToast = android.widget.Toast.makeText(this, R.string.back_again, android.widget.Toast.LENGTH_SHORT);
        backToast.show();
    }

    private boolean isSameServer(Uri u) {
        if (baseUrl == null) return false;
        Uri base = Uri.parse(baseUrl);
        String host = u.getHost();
        return host != null && host.equalsIgnoreCase(base.getHost()) && portOf(u) == portOf(base);
    }

    private static int portOf(Uri u) { return u.getPort() == -1 ? ("https".equals(u.getScheme()) ? 443 : 80) : u.getPort(); }

    private static String hostPortOf(String url) {
        try {
            Uri u = Uri.parse(url);
            return u.getHost() + ":" + portOf(u);
        } catch (Exception e) { return url; }
    }

    private String currentUrl() {
        String here = web.getUrl();
        return here != null && here.startsWith(baseUrl == null ? "\u0000" : baseUrl) ? here : baseUrl + "/play/";
    }

    private void openServer(String code) {
        hide(setupPanel); hide(errorPanel); show(web);
        String url = baseUrl + "/play/" + (code != null && !code.isEmpty() ? "?code=" + Uri.encode(code) : "");
        String here = web.getUrl();
        if (here == null || !here.startsWith(baseUrl)) web.loadUrl(url);
    }

    // ---------------------------------------------------------------- экраны

    private void showSetup() {
        hide(web); hide(errorPanel); show(setupPanel);
        setupStatus.setText("");
        connectButton.setEnabled(true);
        if (baseUrl != null) {
            Uri u = Uri.parse(baseUrl);
            hostInput.setText(u.getHost() == null ? "" : u.getHost());
            portInput.setText(String.valueOf(portOf(u)));
        }
    }

    private void showError(String detail) {
        if (web.getVisibility() != View.VISIBLE) return;
        show(errorPanel);
        errorText.setText(baseUrl == null ? "" : baseUrl + (detail == null ? "" : "  (" + detail + ")"));
    }

    private void connectFromInputs() {
        String host = hostInput.getText().toString().trim().replaceFirst("^https?://", "").replace("/$", "");
        if (host.isEmpty()) { setupStatus.setText(R.string.setup_failed); return; }
        connect(host, parseIntOr(portInput.getText().toString(), 3000), null);
    }

    /** Проверяем /api/health (сервер работает по http; https — запасной вариант); открываем сервер. */
    private void connect(final String host, final int port, final String code) {
        show(setupPanel); hide(web); hide(errorPanel);
        connectButton.setEnabled(false);
        setupStatus.setText(R.string.setup_testing);
        new Thread(() -> {
            String found = null;
            for (String scheme : new String[]{"http", "https"}) {
                String base = scheme + "://" + host + ":" + port;
                // 1) /api/health — сервер целиком (порт 3000): API и страница игры на одном порту;
                // 2) /play/ — отдельный клиент для разработки (порты 5173–5175): страница есть,
                //    а API клиент найдёт сам на порту 3000.
                if (httpStatus(base + "/api/health") == 200 || httpStatus(base + "/play/") == 200) {
                    found = base;
                    break;
                }
            }
            final String result = found;
            runOnUiThread(() -> {
                connectButton.setEnabled(true);
                if (result == null) { setupStatus.setText(R.string.setup_failed); return; }
                finishConnect(result, code);
            });
        }, "adyge-probe").start();
    }

    /** Код ответа HTTP для проверки подключения (−1 — сервер недоступен). */
    private static int httpStatus(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(4000);
            conn.setReadTimeout(4000);
            if (conn instanceof HttpsURLConnection) {
                // Проверка подключения не опирается на хранилище доверия: сам сертификат
                // пользователь подтверждает при открытии страницы (см. onReceivedSslError)
                SSLContext ctx = SSLContext.getInstance("TLS");
                ctx.init(null, new TrustManager[]{new RecordingTrust()}, new java.security.SecureRandom());
                ((HttpsURLConnection) conn).setSSLSocketFactory(ctx.getSocketFactory());
                ((HttpsURLConnection) conn).setHostnameVerifier((h, session) -> true);
            }
            int status = conn.getResponseCode();
            InputStream in = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (in != null) in.close();
            return status;
        } catch (Exception e) {
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void finishConnect(final String base, final String code) {
        baseUrl = base;
        prefs.edit().putString(KEY_BASE, base).apply();
        openServer(code);
    }

    // ---------------------------------------------------------------- сертификат (TOFU)

    private static String fingerprintOf(android.net.http.SslCertificate cert) {
        if (cert == null) return null;
        Bundle state = SslCertificate.saveState(cert);
        byte[] encoded = state == null ? null : state.getByteArray("x509-certificate");
        if (encoded == null) return null;
        try {
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            X509Certificate x = (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(encoded));
            return sha256(x.getEncoded());
        } catch (Exception e) { return null; }
    }

    private static String sha256(byte[] data) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02X", b));
            return sb.toString();
        } catch (Exception e) { return null; }
    }

    private static String prettyFp(String fp) {
        if (fp == null) return "—";
        List<String> groups = new ArrayList<>();
        for (int i = 0; i < fp.length(); i += 8) groups.add(fp.substring(i, Math.min(fp.length(), i + 8)));
        return android.text.TextUtils.join("\n", groups);
    }

    /** Спросить пользователя: доверять серверу с таким отпечатком? */
    private void askToTrust(String hostPort, String fp, final Runnable onTrust, final Runnable onCancel) {
        String key = KEY_FP_PREFIX + hostPort;
        String stored = prefs.getString(key, null);
        if (fp != null && fp.equals(stored)) { onTrust.run(); return; }
        new AlertDialog.Builder(this)
            .setTitle(R.string.ssl_title)
            .setMessage(getString(R.string.ssl_message, hostPort) + "\n\nSHA-256:\n" + prettyFp(fp))
            .setPositiveButton(R.string.ssl_trust, (d, which) -> {
                if (fp != null) prefs.edit().putString(key, fp).apply();
                onTrust.run();
            })
            .setNegativeButton(R.string.ssl_cancel, (d, which) -> onCancel.run())
            .setCancelable(false)
            .show();
    }

    /** TrustManager для проверки подключения: не отклоняет цепочку, а запоминает листовой сертификат. */
    private static final class RecordingTrust implements X509TrustManager {
        X509Certificate leaf;
        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) { }
        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            if (chain == null || chain.length == 0) throw new CertificateException("пустая цепочка");
            leaf = chain[0];
        }
        @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
    }

    private static int parseIntOr(String s, int def) {
        try { int v = Integer.parseInt(s.trim()); return v > 0 && v < 65536 ? v : def; } catch (Exception e) { return def; }
    }

    private static void show(View v) { v.setVisibility(View.VISIBLE); }
    private static void hide(View v) { v.setVisibility(View.GONE); }

    @Override protected void onPause() {
        // Перед тем как приложение уйдёт в фон (или будет закрыто системой), сохраняем куки:
        // тогда сессия игрока переживает перезапуск приложения и вход не спрашивается заново
        CookieManager.getInstance().flush();
        if (web != null) web.onPause(); super.onPause();
    }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); }
    @Override protected void onDestroy() { if (web != null) { web.destroy(); web = null; } super.onDestroy(); }
}
