package br.com.camatti.loterias;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * Mantém o painel na tela.
 *
 * TVs antigas quase nunca "reiniciam": o botão do controle só apaga a tela (modo de espera).
 * Por isso o aviso de "TV ligou" (BOOT_COMPLETED) não chega, e ao acender aparece a tela inicial
 * da TV. Este serviço fica rodando e, quando a tela acende, traz o painel de volta.
 * Também repete a abertura alguns segundos depois de ligar, porque em muitas TVs a tela inicial
 * abre por cima do painel logo depois do boot.
 */
public class ServicoPainel extends Service {

    private static final String CANAL = "painel";
    private static final long[] ESPERAS_LIGOU = {4000, 12000, 30000, 60000};
    private static final long[] ESPERAS_ACENDEU = {2500, 10000, 25000};

    private final Handler handler = new Handler(Looper.getMainLooper());
    private BroadcastReceiver tela;

    /** Liga o serviço (pode ser chamado várias vezes). */
    static void iniciar(Context ctx, boolean acabouDeLigar) {
        Intent i = new Intent(ctx, ServicoPainel.class).putExtra("ligou", acabouDeLigar);
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignorado) {
            // alguns aparelhos bloqueiam serviços; o BootReceiver ainda tenta abrir direto
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ficarEmPrimeiroPlano();
        tela = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                agendarAbertura(ESPERAS_ACENDEU);
            }
        };
        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_USER_PRESENT);
        f.addAction(Intent.ACTION_DREAMING_STOPPED); // saiu do protetor de tela
        try { registerReceiver(tela, f); } catch (Exception ignorado) { }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ficarEmPrimeiroPlano();
        if (intent != null && intent.getBooleanExtra("ligou", false)) agendarAbertura(ESPERAS_LIGOU);
        return START_STICKY; // se o Android fechar o serviço, ele volta sozinho
    }

    private void agendarAbertura(long[] esperas) {
        handler.removeCallbacksAndMessages(null);
        for (long espera : esperas) {
            handler.postDelayed(new Runnable() {
                public void run() { abrirPainelSePreciso(); }
            }, espera);
        }
    }

    private void abrirPainelSePreciso() {
        if (MainActivity.naTela) return;
        Intent abrir = new Intent(this, MainActivity.class);
        abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        try {
            startActivity(abrir);
        } catch (Exception ignorado) {
            // Android 10+ sem "sobrepor a outros apps": o sistema não deixa
        }
    }

    @SuppressWarnings("deprecation")
    private void ficarEmPrimeiroPlano() {
        try {
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                if (nm != null && nm.getNotificationChannel(CANAL) == null) {
                    NotificationChannel canal = new NotificationChannel(CANAL, "Painel na tela", NotificationManager.IMPORTANCE_MIN);
                    canal.setShowBadge(false);
                    nm.createNotificationChannel(canal);
                }
                b = new Notification.Builder(this, CANAL);
            } else {
                b = new Notification.Builder(this).setPriority(Notification.PRIORITY_MIN);
            }
            Notification n = b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(getString(R.string.app_name))
                    .setContentText("Mantendo o painel na tela")
                    .setOngoing(true)
                    .build();
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, n);
        } catch (Exception ignorado) {
            // sem notificação o serviço ainda roda enquanto o app estiver aberto
        }
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        try { if (tela != null) unregisterReceiver(tela); } catch (Exception ignorado) { }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
