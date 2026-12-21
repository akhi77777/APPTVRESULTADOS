package br.com.camatti.loterias;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.provider.Settings;
import android.view.inputmethod.InputMethodManager;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import org.json.JSONObject;
import android.webkit.JavascriptInterface;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.security.MessageDigest;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * Tela cheia com o painel de resultados.
 *
 * O painel (pasta /web) é servido de dentro do próprio app no endereço
 * https://app.local/. Os pedidos para https://app.local/proxy?u=URL são
 * feitos pelo Android diretamente na Caixa — assim não existe bloqueio de
 * CORS e não é preciso nenhum servidor intermediário (Google, site etc).
 */
public class MainActivity extends Activity {

    private static final String HOST = "app.local";
    private static final String INICIO = "https://" + HOST + "/index.html";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 10; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

    private static final long VERIFICAR_A_CADA_MS = 60L * 60L * 1000L; // 1 hora

    private WebView web;
    private long ultimoVoltar = 0;
    private final Handler handler = new Handler();
    private AtualizadorPainel atualizador;
    private volatile File pastaWeb;          // versão baixada em uso (null = a do APK)
    private volatile boolean painelOk = false;
    private String versaoCarregada;
    private AtualizadorApk atualizadorApk;
    private Intent confirmacaoInstalar;     // Android pediu "Instalar": espera alguém apertar OK
    private String ultimoAvisoApk;          // reaplicado se o painel recarregar
    private volatile boolean checagemManual = false; // alguém apertou "Procurar atualização"
    /** O painel está aparecendo na TV agora? (usado pelo ServicoPainel) */
    static volatile boolean naTela = false;

    /** Mostra/atualiza o aviso de atualização do app no rodapé do painel. */
    private void avisoApk(String estado, String texto) {
        try {
            JSONObject o = new JSONObject();
            o.put("estado", estado);
            o.put("texto", texto);
            ultimoAvisoApk = o.toString();
        } catch (Exception e) { return; }
        if (web != null) web.evaluateJavascript("window.avisoAtualizacao && window.avisoAtualizacao(" + ultimoAvisoApk + ");", null);
    }

    private final AtualizadorApk.Ouvinte ouvinteApk = new AtualizadorApk.Ouvinte() {
        public void baixando(final String v) {
            runOnUiThread(new Runnable() { public void run() { avisoApk("baixando", "Baixando atualização do app (v" + v + ")..."); } });
        }
        public void pronto(final String v) {
            runOnUiThread(new Runnable() { public void run() { avisoApk("instalando", "Instalando atualização v" + v + "..."); } });
        }
        public void falhou(final String motivo) {
            runOnUiThread(new Runnable() { public void run() {
                // só avisa se uma atualização estava em andamento (sem internet não incomoda ninguém)
                if (checagemManual || (ultimoAvisoApk != null && (ultimoAvisoApk.contains("baixando") || ultimoAvisoApk.contains("instalando"))))
                    avisoApk("erro", "Não foi possível atualizar o app (" + motivo + "). Confira a internet e tente de novo.");
                checagemManual = false;
            } });
        }
        public void jaAtualizado() {
            runOnUiThread(new Runnable() { public void run() {
                if (checagemManual) avisoApk("ok", "O app já está na versão mais nova (v" + BuildConfig.VERSION_NAME + ")");
                checagemManual = false;
            } });
        }
    };

    private final Runnable verificacaoApk = new Runnable() {
        public void run() {
            atualizadorApk.verificar(ouvinteApk);
            handler.postDelayed(this, VERIFICAR_A_CADA_MS);
        }
    };

    /** Resposta do Android sobre a instalação da atualização. */
    private void tratarStatusInstalacao(Intent i) {
        if (i == null || !AtualizadorApk.ACAO_STATUS.equals(i.getAction())) return;
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, -999);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            confirmacaoInstalar = i.getParcelableExtra(Intent.EXTRA_INTENT);
            avisoApk("confirmar", "Nova versão do app pronta — aperte OK no controle para instalar");
        } else if (st == PackageInstaller.STATUS_SUCCESS) {
            avisoApk("ok", "App atualizado!");
        } else if (st != -999) {
            String m = i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            avisoApk("erro", "A atualização do app falhou" + (m != null ? ": " + m : "") + ". Tento de novo mais tarde.");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        tratarStatusInstalacao(intent);
    }

    private final AtualizadorPainel.Ouvinte ouvinte = new AtualizadorPainel.Ouvinte() {
        public void novaVersao(final File pasta, String versao) {
            runOnUiThread(new Runnable() {
                public void run() {
                    pastaWeb = pasta;
                    carregar();
                    Toast.makeText(MainActivity.this, "Painel atualizado", Toast.LENGTH_SHORT).show();
                }
            });
        }
    };

    private final Runnable verificacaoPeriodica = new Runnable() {
        public void run() {
            atualizador.verificar(ouvinte);
            handler.postDelayed(this, VERIFICAR_A_CADA_MS);
        }
    };

    /** Se a versão baixada não abrir direito em 60 s, volta para a anterior. */
    private final Runnable vigia = new Runnable() {
        public void run() {
            if (!painelOk && versaoCarregada != null && versaoCarregada.equals(atualizador.versaoAtiva())) {
                atualizador.marcarRuim(versaoCarregada);
                pastaWeb = atualizador.pastaAtiva();
                carregar();
            }
        }
    };

    /** Ponte entre o painel (JavaScript) e o Android. */
    private class Ponte {
        @JavascriptInterface
        public void painelOk() { painelOk = true; }

        /** Último aviso de atualização do app (para mostrar de novo depois de recarregar). */
        @JavascriptInterface
        public String avisoApk() { return ultimoAvisoApk == null ? "" : ultimoAvisoApk; }

        @JavascriptInterface
        public String versao() { return BuildConfig.VERSION_NAME; }

        /** Abre o teclado da TV para digitar num campo das Configurações. */
        @JavascriptInterface
        public void mostrarTeclado() {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (web == null) return;
                    web.requestFocus();
                    InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                    if (imm != null) imm.showSoftInput(web, InputMethodManager.SHOW_IMPLICIT);
                }
            });
        }

        /** Botão "Procurar atualização" das Configurações: confere agora o painel e o app. */
        @JavascriptInterface
        public void procurarAtualizacao() {
            runOnUiThread(new Runnable() {
                public void run() {
                    if (confirmacaoInstalar != null) { // já baixou: abre direto o "Instalar"
                        Intent c = confirmacaoInstalar;
                        confirmacaoInstalar = null;
                        try { startActivity(c); return; } catch (Exception ignorado) { }
                    }
                    checagemManual = true;
                    MainActivity.this.avisoApk("baixando", "Procurando atualização...");
                    atualizador.verificar(ouvinte);
                    atualizadorApk.verificar(ouvinteApk);
                }
            });
        }

        /** Alguém apertou OK com o aviso "aperte OK para instalar" na tela. */
        @JavascriptInterface
        public boolean instalarAtualizacao() {
            final Intent c = confirmacaoInstalar;
            if (c == null) return false;
            confirmacaoInstalar = null;
            runOnUiThread(new Runnable() {
                public void run() {
                    try { startActivity(c); } catch (Exception e) { MainActivity.this.avisoApk("erro", "Não consegui abrir o instalador."); }
                }
            });
            return true;
        }

        /** Painel externo: tira uma foto pequena da tela e devolve em window.fotoPronta(img) (JPEG em base64). */
    @JavascriptInterface
    public void pedirFotoTela() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (web == null || web.getWidth() <= 0 || web.getHeight() <= 0) return;
                    int w = 640, h = Math.max(1, Math.round(640f * web.getHeight() / web.getWidth()));
                    android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.RGB_565);
                    android.graphics.Canvas tela = new android.graphics.Canvas(bmp);
                    tela.scale((float) w / web.getWidth(), (float) h / web.getHeight());
                    web.draw(tela);
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 55, out);
                    bmp.recycle();
                    String img = "data:image/jpeg;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
                    web.evaluateJavascript("window.fotoPronta && window.fotoPronta(" + JSONObject.quote(img) + ");", null);
                } catch (Throwable t) { /* sem foto desta vez */ }
            }
        });
    }

    /** Abre as configurações do Android: "wifi" = internet (Wi-Fi ou cabo), "tv" = configurações gerais. */
    @JavascriptInterface
    public String abrirAjustes(String qual) {
        String[] acoes = "wifi".equals(qual)
                ? new String[] { Settings.ACTION_WIFI_SETTINGS, Settings.ACTION_WIRELESS_SETTINGS, Settings.ACTION_SETTINGS }
                : new String[] { Settings.ACTION_SETTINGS };
        for (String a : acoes) {
            try {
                startActivity(new Intent(a).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return "aberto";
            } catch (Exception e) { /* tenta a próxima */ }
        }
        return "semOpcao";
    }

    /** Desfaz o "painel como tela inicial": volta para a tela inicial normal da TV Box. */
        @JavascriptInterface
        public String sairDaTelaInicial() {
            if (!ehTelaInicial()) return "ok";
            Intent[] telas = Build.VERSION.SDK_INT >= 29
                ? new Intent[] { new Intent(Settings.ACTION_HOME_SETTINGS),
                    new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())) }
                : new Intent[0];
            for (Intent t : telas) {
                try { startActivity(t.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return "aberto"; } catch (Exception e) { }
            }
            // Android até 9: muda a lista de telas iniciais e aperta a "casinha"; o Android pergunta de novo
            if (perguntarTelaInicial()) return "aberto";
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return "aberto";
            } catch (Exception e) { }
            try { startActivity(new Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return "aberto"; } catch (Exception e) { }
            return "semOpcao";
        }

        /** O app pode abrir sozinho quando a TV liga? (Android 10+ exige "sobrepor a outros apps") */
        @JavascriptInterface
        public boolean abrirSozinho() {
            return Build.VERSION.SDK_INT < 29 || Settings.canDrawOverlays(MainActivity.this);
        }

        /** Abre a tela do Android onde se liga "sobrepor a outros apps" para este app. */
        @JavascriptInterface
        public String liberarAbrirSozinho() {
            if (abrirSozinho()) return "ok";
            Intent[] tentativas = {
                new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())),
                new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)
            };
            for (Intent i : tentativas) {
                try {
                    startActivity(i);
                    return "aberto";
                } catch (Exception e) { /* tenta a próxima */ }
            }
            return "semOpcao";
        }

        /** O painel é a "tela inicial" (launcher) padrão? Então a TV Box sempre liga direto nele. */
        @JavascriptInterface
        public boolean ehTelaInicial() {
            try {
                Intent casa = new Intent(Intent.ACTION_MAIN);
                casa.addCategory(Intent.CATEGORY_HOME);
                ResolveInfo r = getPackageManager().resolveActivity(casa, PackageManager.MATCH_DEFAULT_ONLY);
                return r != null && r.activityInfo != null && getPackageName().equals(r.activityInfo.packageName);
            } catch (Exception e) {
                return false;
            }
        }

        /**
         * Faz o Android perguntar qual tela inicial usar, com "Sempre".
         * Android 10+: pedido oficial ("definir como app de início"). Antes disso: liga ou desliga uma
         * segunda tela inicial do app; como a lista de telas iniciais mudou, o Android esquece a escolha
         * antiga e pergunta de novo ao abrir a "casinha".
         */
        @JavascriptInterface
        public String escolherTelaInicial() {
            if (ehTelaInicial()) return "ok";
            if (Build.VERSION.SDK_INT >= 29) {
                try {
                    RoleManager rm = (RoleManager) getSystemService(ROLE_SERVICE);
                    if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME) && !rm.isRoleHeld(RoleManager.ROLE_HOME)) {
                        final Intent pedido = rm.createRequestRoleIntent(RoleManager.ROLE_HOME);
                        runOnUiThread(new Runnable() {
                            public void run() {
                                try { startActivityForResult(pedido, 41); } catch (Exception e) { perguntarTelaInicial(); }
                            }
                        });
                        return "aberto";
                    }
                } catch (Exception e) { /* tenta o jeito antigo */ }
            }
            return perguntarTelaInicial() ? "aberto" : "semOpcao";
        }
    }

    /** Liga/desliga a tela inicial extra e abre a "casinha": o Android mostra a lista com "Sempre". */
    private boolean perguntarTelaInicial() {
        try {
            PackageManager pm = getPackageManager();
            ComponentName extra = new ComponentName(this, TelaInicialPainel.class);
            boolean ligada = pm.getComponentEnabledSetting(extra) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
            pm.setComponentEnabledSetting(extra, ligada ? PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                    : PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            Intent casa = new Intent(Intent.ACTION_MAIN);
            casa.addCategory(Intent.CATEGORY_HOME);
            casa.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(casa);
            return true;
        } catch (Exception e) { /* TV sem essa lista: tenta a tela de configurações */ }
        try {
            startActivity(new Intent(Settings.ACTION_HOME_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void carregar() {
        if (web == null) return;
        painelOk = false;
        handler.removeCallbacks(vigia);
        versaoCarregada = pastaWeb != null ? atualizador.versaoAtiva() : null;
        web.loadUrl(INICIO);
        if (versaoCarregada != null) handler.postDelayed(vigia, 60000);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        atualizador = new AtualizadorPainel(this, BuildConfig.REPO);
        pastaWeb = atualizador.pastaAtiva();
        criarWebView();
        handler.postDelayed(verificacaoPeriodica, 20000); // 1ª verificação 20 s depois de abrir
        atualizadorApk = new AtualizadorApk(this, BuildConfig.REPO);
        handler.postDelayed(verificacaoApk, 90000);        // confere se há app novo 1,5 min depois de abrir
        ServicoPainel.iniciar(this, false);                 // traz o painel de volta quando a TV acende
        tratarStatusInstalacao(getIntent());
    }

    private void criarWebView() {
        try {
            web = new WebView(this);
        } catch (Throwable t) {
            TextView erro = new TextView(this);
            erro.setText("Este aparelho está sem o componente \"Android System WebView\".\n"
                    + "Instale ou atualize o Android System WebView pela loja e abra o app de novo.");
            erro.setTextSize(24);
            erro.setTextColor(Color.WHITE);
            erro.setBackgroundColor(Color.rgb(2, 67, 161));
            erro.setPadding(60, 60, 60, 60);
            setContentView(erro);
            return;
        }
        web.setBackgroundColor(Color.rgb(2, 67, 161));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        web.setWebViewClient(new Cliente());
        web.addJavascriptInterface(new Ponte(), "AppTV");
        setContentView(web);
        web.requestFocus();
        carregar();
    }

    /* ------------------------------------------------------------------ */

    private class Cliente extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null || !HOST.equals(u.getHost())) return null;
            String caminho = u.getPath() == null ? "/" : u.getPath();
            if ("/proxy".equals(caminho)) return proxy(u.getQueryParameter("u"));
            if ("/cache".equals(caminho)) return cacheFonte(u.getQueryParameter("u"));
            return arquivo(caminho);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            // Não deixa o painel navegar para fora do app
            return url == null || !url.startsWith("https://" + HOST + "/");
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // O motor da página travou/fechou (falta de memória na TV): recria tudo
            try {
                if (web != null) {
                    ((android.view.ViewGroup) web.getParent()).removeView(web);
                    web.destroy();
                }
            } catch (Exception ignorado) { }
            web = null;
            criarWebView();
            return true;
        }
    }

    /** Entrega os arquivos do painel (pasta /web, empacotada como assets). */
    private WebResourceResponse arquivo(String caminho) {
        String nome = caminho.startsWith("/") ? caminho.substring(1) : caminho;
        if (nome.length() == 0) nome = "index.html";
        Map<String, String> cab = new HashMap<String, String>();
        cab.put("Cache-Control", "no-cache");
        try {
            File pasta = pastaWeb;
            if (pasta != null && nome.indexOf("..") < 0) {
                File f = new File(pasta, nome);
                if (f.isFile()) return new WebResourceResponse(tipo(nome), "UTF-8", 200, "OK", cab, new FileInputStream(f));
            }
            InputStream in = getAssets().open(nome);
            return new WebResourceResponse(tipo(nome), "UTF-8", 200, "OK", cab, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", cab,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String tipo(String nome) {
        String n = nome.toLowerCase();
        if (n.endsWith(".html") || n.endsWith(".htm")) return "text/html";
        if (n.endsWith(".js")) return "application/javascript";
        if (n.endsWith(".css")) return "text/css";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".svg")) return "image/svg+xml";
        if (n.endsWith(".json")) return "application/json";
        if (n.endsWith(".woff2")) return "font/woff2";
        if (n.endsWith(".ttf")) return "font/ttf";
        return "application/octet-stream";
    }

    /** Busca a URL pedida pelo painel direto da internet (sem CORS). */
    private WebResourceResponse proxy(String alvo) {
        Map<String, String> cab = new HashMap<String, String>();
        cab.put("Cache-Control", "no-cache");
        cab.put("Access-Control-Allow-Origin", "*");
        HttpURLConnection c = null;
        try {
            if (alvo == null || !(alvo.startsWith("https://") || alvo.startsWith("http://"))) {
                return resposta(400, "Bad Request", cab, "{\"erro\":\"url invalida\"}");
            }
            c = (HttpURLConnection) new URL(alvo).openConnection();
            c.setConnectTimeout(12000);
            c.setReadTimeout(18000);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", USER_AGENT);
            c.setRequestProperty("Accept", "application/json, text/plain, */*");
            c.setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9");
            c.setRequestProperty("Cache-Control", "no-cache");
            c.setRequestProperty("Pragma", "no-cache");
            int codigo = c.getResponseCode();
            InputStream in = codigo >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] corpo = ler(in);
            if (codigo < 200 || codigo > 599 || (codigo >= 300 && codigo < 400)) codigo = 502;
            String motivo = c.getResponseMessage();
            if (motivo == null || motivo.trim().length() == 0) motivo = codigo < 400 ? "OK" : "Erro";
            return new WebResourceResponse("application/json", "UTF-8", codigo, motivo, cab,
                    new ByteArrayInputStream(corpo));
        } catch (Exception e) {
            return resposta(502, "Bad Gateway", cab, "{\"erro\":\"" + e.getClass().getSimpleName() + "\"}");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /**
     * Fontes do Google: baixa uma vez e guarda na TV, para funcionar mesmo sem internet.
     * Só aceita fonts.googleapis.com e fonts.gstatic.com.
     */
    private WebResourceResponse cacheFonte(String alvo) {
        Map<String, String> cab = new HashMap<String, String>();
        cab.put("Access-Control-Allow-Origin", "*");
        cab.put("Cache-Control", "max-age=31536000");
        try {
            if (alvo == null || !(alvo.startsWith("https://fonts.googleapis.com/") || alvo.startsWith("https://fonts.gstatic.com/"))) {
                return resposta(400, "Bad Request", cab, "");
            }
            File pasta = new File(getFilesDir(), "fontes");
            if (!pasta.exists()) pasta.mkdirs();
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            StringBuilder h = new StringBuilder();
            for (byte b : md.digest(alvo.getBytes("UTF-8"))) h.append(String.format("%02x", b & 0xff));
            File arq = new File(pasta, h.toString());
            String mime = alvo.contains("fonts.googleapis.com") ? "text/css"
                    : alvo.endsWith(".woff2") ? "font/woff2" : alvo.endsWith(".woff") ? "font/woff" : "font/ttf";
            if (!arq.exists() || arq.length() == 0) {
                HttpURLConnection c = (HttpURLConnection) new URL(alvo).openConnection();
                try {
                    c.setConnectTimeout(12000);
                    c.setReadTimeout(20000);
                    c.setRequestProperty("User-Agent", USER_AGENT);
                    if (c.getResponseCode() != 200) return resposta(c.getResponseCode() >= 400 ? c.getResponseCode() : 502, "Erro", cab, "");
                    byte[] dados = ler(c.getInputStream());
                    File tmp = new File(pasta, h + ".tmp");
                    FileOutputStream out = new FileOutputStream(tmp);
                    try { out.write(dados); } finally { out.close(); }
                    if (!tmp.renameTo(arq)) return new WebResourceResponse(mime, "UTF-8", 200, "OK", cab, new ByteArrayInputStream(dados));
                } finally {
                    c.disconnect();
                }
            }
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", cab, new FileInputStream(arq));
        } catch (Exception e) {
            return resposta(502, "Bad Gateway", cab, "");
        }
    }

    private static WebResourceResponse resposta(int codigo, String motivo, Map<String, String> cab, String corpo) {
        try {
            return new WebResourceResponse("application/json", "UTF-8", codigo, motivo, cab,
                    new ByteArrayInputStream(corpo.getBytes("UTF-8")));
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] ler(InputStream in) throws Exception {
        if (in == null) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        try {
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        } finally {
            in.close();
        }
        return out.toByteArray();
    }

    /* ------------------------------------------------------------------ */
    /* Controle remoto: OK, setas e "segurar OK" são tratados pelo painel (JavaScript).  */
    /* MENU = abrir Configurações | VOLTAR = fecha as Configurações; 2x = sair            */

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (web != null && (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS
                || keyCode == KeyEvent.KEYCODE_PROG_RED)) {
            web.evaluateJavascript("window.abrirConfiguracoes && window.abrirConfiguracoes();", null);
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (web == null) { finish(); return true; }
            web.evaluateJavascript("window.voltar ? window.voltar() : false", new ValueCallback<String>() {
                public void onReceiveValue(String r) {
                    if ("true".equals(r)) return; // as Configurações trataram o VOLTAR
                    long agora = System.currentTimeMillis();
                    if (agora - ultimoVoltar < 2500 && new Ponte().ehTelaInicial()) {
                        // o painel é a tela inicial: "sair" só abriria o painel de novo, então abre as configurações da TV
                        ultimoVoltar = 0;
                        new Ponte().abrirAjustes("tv");
                    } else if (agora - ultimoVoltar < 2500) {
                        finish();
                    } else {
                        ultimoVoltar = agora;
                        Toast.makeText(MainActivity.this, new Ponte().ehTelaInicial() ? "Aperte VOLTAR de novo para abrir as configurações da TV"
                                : "Aperte VOLTAR de novo para sair", Toast.LENGTH_SHORT).show();
                    }
                }
            });
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) esconderBarras();
    }

    @SuppressWarnings("deprecation")
    private void esconderBarras() {
        View d = getWindow().getDecorView();
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN;
        if (Build.VERSION.SDK_INT >= 19) flags |= View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        d.setSystemUiVisibility(flags);
    }

    @Override
    protected void onResume() {
        super.onResume();
        naTela = true;
        if (web != null) {
            web.onResume();
            web.resumeTimers();
            web.evaluateJavascript("window.aoVoltarAoApp && window.aoVoltarAoApp();", null);
        }
    }

    @Override
    protected void onPause() {
        // Não pausa os timers: o painel continua atualizando mesmo sem foco
        naTela = false;
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
