package app.ludiworld;

import android.net.Uri;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * La voix des pages (speechSynthesis) avec le moteur vocal d'Android.
 * Le moteur web d'une appli Android ne sait pas parler : on injecte au début de chaque page de Ludiworld
 * et des jeux (cadres compris) le script assets/ludi-voix.js, qui parle à ce pont (LudiVoixNatif).
 * Seules les origines de Ludiworld et des jeux de Julien reçoivent le pont.
 */
@CapacitorPlugin(name = "LudiVoix")
public class VoixPlugin extends Plugin {

    private static final Set<String> ORIGINES = new HashSet<>(Arrays.asList(
            "https://ludiworld.app", "https://jeux.ludiworld.app", "https://pikifou.github.io"));

    private TextToSpeech moteur;
    private boolean pret = false;
    private final List<JavaScriptReplyProxy> attendentLesVoix = new ArrayList<>();
    private final Map<String, JavaScriptReplyProxy> reponses = new HashMap<>();

    @Override
    public void load() {
        WebView vue = getBridge().getWebView();
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            return; // moteur web trop ancien : les pages restent muettes, comme avant
        }
        WebViewCompat.addWebMessageListener(vue, "LudiVoixNatif", ORIGINES, this::recu);
        WebViewCompat.addDocumentStartJavaScript(vue, lireScript(), ORIGINES);

        moteur = new TextToSpeech(getContext(), statut -> {
            pret = statut == TextToSpeech.SUCCESS;
            moteur.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { repondre(id, "debut", false); }
                @Override public void onDone(String id) { repondre(id, "fin", true); }
                @Override public void onError(String id) { repondre(id, "erreur", true); }
                @Override public void onError(String id, int code) { repondre(id, "erreur", true); }
                @Override public void onStop(String id, boolean interrompu) { reponses.remove(id); }
            });
            getActivity().runOnUiThread(() -> {
                for (JavaScriptReplyProxy r : attendentLesVoix) envoyerVoix(r);
                attendentLesVoix.clear();
            });
        });
    }

    private String lireScript() {
        try (InputStream in = getContext().getAssets().open("ludi-voix.js")) {
            ByteArrayOutputStream sortie = new ByteArrayOutputStream();
            byte[] tampon = new byte[8192];
            int n;
            while ((n = in.read(tampon)) > 0) sortie.write(tampon, 0, n);
            return sortie.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return "";
        }
    }

    private void recu(WebView vue, WebMessageCompat message, Uri origine, boolean cadrePrincipal, JavaScriptReplyProxy reponse) {
        try {
            JSONObject m = new JSONObject(message.getData());
            switch (m.optString("t")) {
                case "voix":
                    if (pret) envoyerVoix(reponse); else attendentLesVoix.add(reponse);
                    break;
                case "parler":
                    parler(m, reponse);
                    break;
                case "taire":
                    JSONArray ids = m.optJSONArray("ids");
                    if (ids != null) for (int i = 0; i < ids.length(); i++) reponses.remove(ids.optString(i));
                    if (moteur != null) moteur.stop();
                    break;
                default:
                    break;
            }
        } catch (Exception e) {
            // message mal formé : ignoré
        }
    }

    private void parler(JSONObject m, JavaScriptReplyProxy reponse) {
        String id = m.optString("id");
        if (!pret || moteur == null) {
            reponses.put(id, reponse);
            repondre(id, "erreur", true);
            return;
        }
        reponses.put(id, reponse);
        Voice choisie = null;
        String nomVoix = m.optString("voix", "");
        if (!nomVoix.isEmpty() && moteur.getVoices() != null) {
            for (Voice v : moteur.getVoices()) if (v.getName().equals(nomVoix)) { choisie = v; break; }
        }
        if (choisie != null) {
            moteur.setVoice(choisie);
        } else {
            String langue = m.optString("lang", "");
            moteur.setLanguage(langue.isEmpty() ? Locale.getDefault() : Locale.forLanguageTag(langue.replace('_', '-')));
        }
        moteur.setSpeechRate((float) m.optDouble("rate", 1));
        moteur.setPitch((float) m.optDouble("pitch", 1));
        Bundle reglages = new Bundle();
        reglages.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (float) m.optDouble("volume", 1));
        moteur.speak(m.optString("texte", ""), TextToSpeech.QUEUE_ADD, reglages, id);
    }

    private void repondre(String id, String type, boolean dernier) {
        JavaScriptReplyProxy r = dernier ? reponses.remove(id) : reponses.get(id);
        if (r == null) return;
        String message = "{\"t\":\"" + type + "\",\"id\":" + JSONObject.quote(id) + "}";
        getActivity().runOnUiThread(() -> {
            try { r.postMessage(message); } catch (Exception e) { /* la page est partie */ }
        });
    }

    private void envoyerVoix(JavaScriptReplyProxy r) {
        try {
            JSONArray liste = new JSONArray();
            Set<Voice> toutes = moteur != null ? moteur.getVoices() : null;
            Voice parDefaut = moteur != null ? moteur.getDefaultVoice() : null;
            if (toutes != null) {
                for (Voice v : toutes) {
                    if (v.isNetworkConnectionRequired()) continue;
                    if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    JSONObject o = new JSONObject();
                    o.put("nom", v.getName());
                    o.put("lang", v.getLocale().toLanguageTag());
                    o.put("defaut", parDefaut != null && parDefaut.getName().equals(v.getName()));
                    liste.put(o);
                }
            }
            r.postMessage(new JSONObject().put("t", "voix").put("liste", liste).toString());
        } catch (Exception e) {
            // rien
        }
    }

    @Override
    protected void handleOnPause() {
        if (moteur != null) moteur.stop();
    }

    @Override
    protected void handleOnDestroy() {
        if (moteur != null) moteur.shutdown();
    }
}
