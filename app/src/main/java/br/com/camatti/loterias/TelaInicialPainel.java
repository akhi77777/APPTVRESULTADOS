package br.com.camatti.loterias;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/**
 * Segunda "tela inicial" do app, ligada só quando se escolhe o painel como tela inicial.
 * Ligar este item faz o Android esquecer a tela inicial atual e perguntar de novo qual usar.
 * Se for escolhido, apenas abre o painel.
 */
public class TelaInicialPainel extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent abrir = new Intent(this, MainActivity.class);
        abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        try { startActivity(abrir); } catch (Exception ignorado) { }
        finish();
    }
}
