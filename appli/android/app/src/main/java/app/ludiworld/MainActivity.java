package app.ludiworld;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;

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
        ouvrirLien(getIntent(), 1500); // ouverte par un lien : après la première page
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        ouvrirLien(intent, 0);
    }

    /**
     * Un lien de ludiworld.app (App Links, fichier .well-known/assetlinks.json du site) : seulement l'invitation d'un
     * autre parent (Julien, 2026-12-06). https://ludiworld.app/rejoindre/#K7P2QM ouvre la page du compte avec ce code.
     */
    static String pagePour(Uri lien) {
        if (lien == null || !"https".equals(lien.getScheme()) || !"ludiworld.app".equals(lien.getHost())) return null;
        String chemin = lien.getPath();
        if (chemin == null || !chemin.startsWith("/rejoindre")) return null;
        String code = lien.getFragment() == null ? "" : lien.getFragment().replaceAll("[^A-Za-z0-9]", "");
        if (code.isEmpty() || code.length() > 32) return "https://ludiworld.app/compte/#rejoindre";
        return "https://ludiworld.app/compte/#rejoindre=" + code;
    }

    private void ouvrirLien(Intent intent, long attente) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        final String page = pagePour(intent.getData());
        if (page == null) return;
        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) getBridge().getWebView().loadUrl(page);
        }, attente);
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
