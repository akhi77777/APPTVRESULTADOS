package br.com.camatti.loterias;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

/** Abre o painel automaticamente quando a TV / TV Box liga ou quando o app é atualizado. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String acao = intent != null ? intent.getAction() : null;
        if (acao == null) return;
        // ligou a TV, ou o app acabou de ser atualizado: abre o painel de novo
        if (Intent.ACTION_BOOT_COMPLETED.equals(acao) || acao.endsWith("QUICKBOOT_POWERON")
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(acao)) {
            // o serviço reabre o painel alguns segundos depois (se a tela inicial da TV cobrir)
            // e continua rodando para trazer o painel de volta quando a TV sai do modo de espera
            ServicoPainel.iniciar(context, true);
            Intent abrir = new Intent(context, MainActivity.class);
            abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                context.startActivity(abrir);
            } catch (Exception ignorado) {
                // Android 10+ sem a permissão "sobrepor a outros apps": o sistema bloqueia.
            }
            // Muitas TV Box abrem a tela inicial delas DEPOIS e cobrem o painel: abre de novo após 25 s
            if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(acao)) {
                try {
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
                    PendingIntent pi = PendingIntent.getActivity(context, 7, abrir, flags);
                    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
                    if (am != null) am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + 25000, pi);
                } catch (Exception ignorado) { }
            }
        }
    }
}
