package br.com.camatti.loterias;

import android.app.Activity;
import android.os.Bundle;

/**
 * "Tela inicial" falsa: fica desligada e só é ligada por um instante quando a lotérica escolhe
 * "Painel como tela inicial", para o Android esquecer a escolha antiga e perguntar de novo.
 * Se por acaso for aberta, abre o painel e fecha.
 */
public class FalsoInicio extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            startActivity(new android.content.Intent(this, MainActivity.class));
        } catch (Exception ignorado) { }
        finish();
    }
}
