package app.ludiworld;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** Ce que la coquille laisse passer et ce qu'elle bloque (SortiePlugin). Lancer : gradlew testDebugUnitTest. */
public class SortiePluginTest {

    @Test
    public void lesPagesDeLudiworldRestentDansLAppli() {
        assertFalse(SortiePlugin.bloquer("https", "ludiworld.app"));
        assertFalse(SortiePlugin.bloquer("HTTPS", "LudiWorld.App"));
        assertFalse(SortiePlugin.bloquer("https", "www.ludiworld.app"));
        assertFalse(SortiePlugin.bloquer("http", "ludiworld.app"));
    }

    @Test
    public void ceQueLeMoteurChargeLuiMemeNeChangePas() {
        assertFalse(SortiePlugin.bloquer("data", null));
        assertFalse(SortiePlugin.bloquer("blob", null));
        assertFalse(SortiePlugin.bloquer("about", null));
        assertFalse(SortiePlugin.bloquer("javascript", null));
    }

    @Test
    public void toutLeResteEstBloque() {
        assertTrue(SortiePlugin.bloquer("https", "pikifou.github.io"));   // « Essayer le jeu »
        assertTrue(SortiePlugin.bloquer("https", "accounts.google.com"));
        assertTrue(SortiePlugin.bloquer("https", "ludiworld.app.exemple.com"));
        assertTrue(SortiePlugin.bloquer("https", "fauxludiworld.app"));
        assertTrue(SortiePlugin.bloquer("mailto", null));                  // « Nous écrire »
        assertTrue(SortiePlugin.bloquer("tel", null));
        assertTrue(SortiePlugin.bloquer("intent", null));
        assertTrue(SortiePlugin.bloquer("sms", null));
        assertTrue(SortiePlugin.bloquer("market", "details"));
        assertTrue(SortiePlugin.bloquer("file", null));
        assertTrue(SortiePlugin.bloquer(null, null));
    }

    @Test
    public void ouvrirNOuvreQueDesSitesEtDesEmails() {
        assertTrue(SortiePlugin.ouvrable("https"));
        assertTrue(SortiePlugin.ouvrable("http"));
        assertTrue(SortiePlugin.ouvrable("mailto"));
        assertFalse(SortiePlugin.ouvrable("intent"));
        assertFalse(SortiePlugin.ouvrable("tel"));
        assertFalse(SortiePlugin.ouvrable("file"));
        assertFalse(SortiePlugin.ouvrable("javascript"));
        assertFalse(SortiePlugin.ouvrable(null));
    }
}
