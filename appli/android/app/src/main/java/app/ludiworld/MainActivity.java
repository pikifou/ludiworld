package app.ludiworld;

import android.os.Bundle;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * L'appli Ludiworld : Capacitor affiche https://ludiworld.app/app/ (capacitor.config.json).
 * Plein écran comme un jeu : les barres d'Android (heure, batterie, boutons) sont cachées ;
 * un glissement depuis le bord les montre un instant, puis elles se cachent à nouveau.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VoixPlugin.class); // la voix des pages, avant le chargement de la première page
        registerPlugin(GooglePlugin.class); // « Continuer avec Google » dans l'appli
        registerPlugin(SortiePlugin.class); // aucune sortie hors de ludiworld.app sans la porte parentale
        super.onCreate(savedInstanceState);
        pleinEcran();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) pleinEcran();
    }

    private void pleinEcran() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat barres = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        barres.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        barres.hide(WindowInsetsCompat.Type.systemBars());
    }
}
