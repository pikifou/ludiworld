package app.ludiworld;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

/**
 * Aucune sortie de l'appli sans la porte parentale (pret-testeurs/porte-parentale, tâche 1).
 *
 * Sans ce module, Capacitor ouvre tout seul, sans rien demander, toute adresse qui n'est pas ludiworld.app :
 * un autre site dans Chrome, « mailto: » dans l'appli d'e-mails, « tel: », « intent: »... (Bridge.launchIntent).
 * Ici, la coquille ne laisse passer que les pages de ludiworld.app (et ce que le moteur web charge lui-même :
 * data:, blob:, about:, javascript:). Tout le reste est bloqué, et la page est prévenue par l'événement « sortie »
 * ({ url }). La page peut ensuite ouvrir l'adresse dehors avec ouvrir({ url }), seulement après la porte.
 *
 * Seule la page de ludiworld.app peut appeler ouvrir() : Capacitor n'accepte les appels que du cadre principal
 * et des origines de l'appli ; un jeu, dans son cadre, ne le peut pas.
 */
@CapacitorPlugin(name = "LudiSortie")
public class SortiePlugin extends Plugin {

    static final String DOMAINE = "ludiworld.app";

    /** Ce que le moteur web charge lui-même, sans jamais quitter l'appli : Capacitor en décide comme avant. */
    static boolean interne(String schema) {
        return "data".equals(schema) || "blob".equals(schema) || "about".equals(schema) || "javascript".equals(schema);
    }

    /** Une page de Ludiworld : https (ou http) sur ludiworld.app ou un de ses sous-domaines. */
    static boolean chezLudiworld(String schema, String hote) {
        if (!"https".equals(schema) && !"http".equals(schema)) return false;
        if (hote == null) return false;
        return hote.equals(DOMAINE) || hote.endsWith("." + DOMAINE);
    }

    /** true : la coquille bloque l'adresse (et prévient la page). false : elle laisse Capacitor faire comme avant. */
    static boolean bloquer(String schema, String hote) {
        schema = minuscules(schema);
        hote = minuscules(hote);
        if (interne(schema)) return false;
        return !chezLudiworld(schema, hote);
    }

    /** Ce que ouvrir() accepte d'ouvrir dehors : un site, ou un e-mail. Jamais intent:, tel:, file:... */
    static boolean ouvrable(String schema) {
        schema = minuscules(schema);
        return "https".equals(schema) || "http".equals(schema) || "mailto".equals(schema);
    }

    private static String minuscules(String s) {
        return s == null ? "" : s.toLowerCase(Locale.ROOT);
    }

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (!bloquer(url.getScheme(), url.getHost())) return null; // Capacitor garde la page dans l'appli
        JSObject o = new JSObject();
        o.put("url", url.toString());
        notifyListeners("sortie", o);
        return true; // bloquée : ni Chrome, ni l'appli d'e-mails, rien
    }

    /** Ouvre l'adresse hors de l'appli (navigateur, e-mails). La page ne l'appelle qu'après la porte parentale. */
    @PluginMethod
    public void ouvrir(PluginCall call) {
        String adresse = call.getString("url");
        if (adresse == null || adresse.isEmpty()) {
            call.reject("adresse manquante", "adresse");
            return;
        }
        Uri u = Uri.parse(adresse);
        String schema = minuscules(u.getScheme());
        if (!ouvrable(schema)) {
            call.reject("adresse refusée", "refusee");
            return;
        }
        Intent i;
        if ("mailto".equals(schema)) {
            i = new Intent(Intent.ACTION_SENDTO, u);
        } else {
            i = new Intent(Intent.ACTION_VIEW, u);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
        }
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("aucune appli pour l'ouvrir", "introuvable");
        }
    }
}
