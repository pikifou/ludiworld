package app.ludiworld;

import android.os.CancellationSignal;

import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * « Continuer avec Google » dans l'appli. Google refuse sa page de connexion dans le moteur web d'une appli :
 * on passe par le choix du compte d'Android (Credential Manager), qui rend la même preuve d'identité
 * (un id_token pour le client Google du site, avec le nonce haché donné par la page). La page l'échange ensuite
 * contre une session Supabase, exactement comme au retour de Google sur le site (docs/site/nuage.js, retourGoogle).
 * Il faut, dans le même projet Google Cloud que le client du site, un client « Android » : app.ludiworld et l'empreinte
 * SHA-1 de la clé qui signe l'appli installée.
 */
@CapacitorPlugin(name = "LudiGoogle")
public class GooglePlugin extends Plugin {

    @PluginMethod
    public void connecter(PluginCall call) {
        String client = call.getString("client");
        String nonce = call.getString("nonce");
        if (client == null || client.isEmpty()) {
            call.reject("client Google manquant", "config");
            return;
        }
        GetSignInWithGoogleOption.Builder option = new GetSignInWithGoogleOption.Builder(client);
        if (nonce != null && !nonce.isEmpty()) option.setNonce(nonce);
        GetCredentialRequest demande = new GetCredentialRequest.Builder().addCredentialOption(option.build()).build();
        CredentialManager.create(getContext()).getCredentialAsync(
                getActivity(), demande, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse reponse) {
                        Credential c = reponse.getCredential();
                        if (c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())) {
                            try {
                                GoogleIdTokenCredential g = GoogleIdTokenCredential.createFrom(c.getData());
                                JSObject o = new JSObject();
                                o.put("jeton", g.getIdToken());
                                call.resolve(o);
                            } catch (Exception e) {
                                call.reject("réponse de Google illisible", "google");
                            }
                        } else {
                            call.reject("réponse inattendue", "google");
                        }
                    }

                    @Override
                    public void onError(GetCredentialException e) {
                        if (e instanceof GetCredentialCancellationException) call.reject("annulé", "annule");
                        else call.reject(e.getClass().getSimpleName() + " : " + e.getMessage(), "google");
                    }
                });
    }
}
