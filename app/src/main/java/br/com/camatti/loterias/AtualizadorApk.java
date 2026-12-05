package br.com.camatti.loterias;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Atualiza o próprio APK.
 * 1. Confere a versão mais nova publicada no GitHub (página Releases).
 * 2. Se for mais nova que a instalada, baixa em segundo plano.
 * 3. Pede a instalação ao Android (que pode pedir um "Instalar" no controle).
 */
class AtualizadorApk {

    static final String ACAO_STATUS = "br.com.camatti.loterias.ATUALIZACAO_STATUS";

    interface Ouvinte {
        void baixando(String versao);
        void pronto(String versao); // baixado e enviado para instalar
        void falhou(String motivo);
        void jaAtualizado(); // já está na versão mais nova
    }

    private final Context ctx;
    private final String repo;
    private volatile boolean rodando = false;

    AtualizadorApk(Context ctx, String repo) {
        this.ctx = ctx.getApplicationContext();
        this.repo = repo == null ? "" : repo;
    }

    void verificar(final Ouvinte ouvinte) {
        if (rodando || repo.length() == 0) return;
        rodando = true;
        new Thread(new Runnable() {
            public void run() {
                try {
                    try { verificarAgora(ouvinte); }
                    catch (java.net.UnknownHostException primeira) {
                        // a internet às vezes demora a achar o endereço (DNS): tenta de novo uma vez
                        Thread.sleep(20000);
                        verificarAgora(ouvinte);
                    }
                } catch (Throwable t) { ouvinte.falhou(motivo(t)); }
                finally { rodando = false; }
            }
        }, "atualizador-apk").start();
    }

    /** Explica o erro em português; no de endereço, diz qual site a TV não achou. */
    private static String motivo(Throwable t) {
        if (t instanceof java.net.UnknownHostException) {
            String m = String.valueOf(t.getMessage());
            java.util.regex.Matcher h = java.util.regex.Pattern.compile("\"([^\"]+)\"").matcher(m);
            return "a TV não achou o site " + (h.find() ? h.group(1) : "do GitHub") + " — confira a internet ou o DNS da rede";
        }
        if (t instanceof java.net.SocketTimeoutException) return "a internet demorou demais para responder";
        return t.getClass().getSimpleName();
    }

    private void verificarAgora(Ouvinte ouvinte) throws Exception {
        JSONObject j = new JSONObject(new String(baixar("https://api.github.com/repos/" + repo + "/releases/latest",
                "application/vnd.github+json"), "UTF-8"));
        String tag = j.optString("tag_name", "");
        int codigo = numeroDaTag(tag);
        String nome = tag.startsWith("v") ? tag.substring(1) : tag;
        String url = "";
        JSONArray assets = j.optJSONArray("assets");
        if (assets != null) for (int i = 0; i < assets.length(); i++) {
            JSONObject a = assets.getJSONObject(i);
            if ("painel-loterias.apk".equals(a.optString("name"))) url = a.optString("browser_download_url");
        }
        if (codigo <= BuildConfig.VERSION_CODE || url.length() == 0) { ouvinte.jaAtualizado(); return; }

        ouvinte.baixando(nome);
        File apk = new File(ctx.getCacheDir(), "atualizacao.apk");
        File tmp = new File(ctx.getCacheDir(), "atualizacao.tmp");
        baixarArquivo(url, tmp);

        // confere se é mesmo o nosso app e se é mais novo
        PackageInfo info = ctx.getPackageManager().getPackageArchiveInfo(tmp.getAbsolutePath(), 0);
        if (info == null || !ctx.getPackageName().equals(info.packageName) || info.versionCode <= BuildConfig.VERSION_CODE) {
            tmp.delete();
            ouvinte.falhou("arquivo inválido");
            return;
        }
        apk.delete();
        if (!tmp.renameTo(apk)) { ouvinte.falhou("sem espaço"); return; }

        instalar(apk);
        ouvinte.pronto(nome);
    }

    private void instalar(File apk) throws Exception {
        PackageInstaller instalador = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) {
            // Android 12+: se o próprio app foi quem instalou a versão atual, atualiza sem perguntar
            p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        }
        int id = instalador.createSession(p);
        PackageInstaller.Session sessao = instalador.openSession(id);
        try {
            OutputStream out = sessao.openWrite("painel", 0, apk.length());
            InputStream in = new FileInputStream(apk);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                sessao.fsync(out);
            } finally {
                in.close();
                out.close();
            }
            Intent volta = new Intent(ctx, MainActivity.class).setAction(ACAO_STATUS);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE; // o Android preenche o resultado
            PendingIntent pi = PendingIntent.getActivity(ctx, 7001, volta, flags);
            sessao.commit(pi.getIntentSender());
        } finally {
            sessao.close();
        }
    }

    static int numeroDaTag(String tag) {
        // "v1.0.27" -> 27
        try {
            String t = tag.replaceAll("[^0-9.]", "");
            return Integer.parseInt(t.substring(t.lastIndexOf('.') + 1));
        } catch (Exception e) {
            return 0;
        }
    }

    private static byte[] baixar(String endereco, String accept) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(endereco).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent", "PainelLoterias-TV");
            c.setRequestProperty("Accept", accept);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            try { while ((n = in.read(buf)) != -1) out.write(buf, 0, n); } finally { in.close(); }
            return out.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private static void baixarArquivo(String endereco, File destino) throws Exception {
        String atual = endereco;
        for (int saltos = 0; saltos < 5; saltos++) {
            HttpURLConnection c = (HttpURLConnection) new URL(atual).openConnection();
            try {
                c.setInstanceFollowRedirects(false); // o GitHub redireciona para outro domínio
                c.setConnectTimeout(15000);
                c.setReadTimeout(60000);
                c.setRequestProperty("User-Agent", "PainelLoterias-TV");
                int cod = c.getResponseCode();
                if (cod >= 300 && cod < 400) {
                    String loc = c.getHeaderField("Location");
                    if (loc == null) throw new Exception("redirecionamento sem destino");
                    atual = new URL(new URL(atual), loc).toString();
                    continue;
                }
                if (cod != 200) throw new Exception("HTTP " + cod);
                InputStream in = c.getInputStream();
                OutputStream out = new FileOutputStream(destino);
                byte[] buf = new byte[65536];
                int n;
                try { while ((n = in.read(buf)) != -1) out.write(buf, 0, n); } finally { in.close(); out.close(); }
                return;
            } finally {
                c.disconnect();
            }
        }
        throw new Exception("muitos redirecionamentos");
    }
}
