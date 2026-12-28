# -*- coding: utf-8 -*-
"""
Récupération des favoris et des mots de passe des navigateurs
(Google Chrome, Microsoft Edge, Mozilla Firefox) — Windows uniquement.

Outil de SAUVEGARDE personnelle : il ne fonctionne que pour la session
Windows actuellement connectée (le déchiffrement des mots de passe Chrome/Edge
repose sur DPAPI, lié à votre compte Windows).

Tout est enregistré dans :
    Documents\\Sauvegarde_Navigateurs_AAAA-MM-JJ_HHhMM\\

Dépendances :
    pip install cryptography

tkinter est inclus avec Python sur Windows.
"""

import os
import sys
import json
import base64
import shutil
import sqlite3
import csv
import glob
import tempfile
import ctypes
import ctypes.wintypes
import threading
from datetime import datetime, timezone, timedelta

# --- Dépendance pour le déchiffrement AES-GCM (Chrome / Edge récents) ---
try:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    CRYPTO_OK = True
except Exception:
    CRYPTO_OK = False

import tkinter as tk
from tkinter import ttk, messagebox


# =====================================================================
#  Utilitaires génériques
# =====================================================================

def dossier_documents():
    """Retourne le chemin du dossier Documents de l'utilisateur."""
    # Tentative via l'API Windows (fonctionne même si Documents est redirigé)
    try:
        from ctypes import windll, wintypes, create_unicode_buffer
        CSIDL_PERSONAL = 5          # Mes Documents
        SHGFP_TYPE_CURRENT = 0
        buf = create_unicode_buffer(wintypes.MAX_PATH)
        windll.shell32.SHGetFolderPathW(None, CSIDL_PERSONAL, None,
                                        SHGFP_TYPE_CURRENT, buf)
        if buf.value:
            return buf.value
    except Exception:
        pass
    return os.path.join(os.path.expanduser("~"), "Documents")


def temps_chrome(microsecondes):
    """Convertit un timestamp WebKit/Chrome (µs depuis 1601) en date lisible."""
    try:
        micro = int(microsecondes or 0)
        if micro <= 0:
            return ""
        base = datetime(1601, 1, 1, tzinfo=timezone.utc)
        return (base + timedelta(microseconds=micro)).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def temps_unix_us(microsecondes):
    """Convertit un timestamp Firefox (µs depuis 1970) en date lisible."""
    try:
        micro = int(microsecondes or 0)
        if micro <= 0:
            return ""
        return datetime.fromtimestamp(micro / 1_000_000).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def copie_temporaire(chemin):
    """Copie un fichier (souvent verrouillé par le navigateur) vers un fichier temporaire."""
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".db")
    tmp.close()
    shutil.copy2(chemin, tmp.name)
    return tmp.name


def ecrire_csv(chemin, entetes, lignes):
    with open(chemin, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(entetes)
        w.writerows(lignes)


# =====================================================================
#  DPAPI (Windows) — déchiffrement lié à la session utilisateur
# =====================================================================

class DATA_BLOB(ctypes.Structure):
    _fields_ = [("cbData", ctypes.wintypes.DWORD),
                ("pbData", ctypes.POINTER(ctypes.c_char))]


def dpapi_dechiffrer(donnees):
    """Déchiffre un blob DPAPI avec le contexte de l'utilisateur courant."""
    blob_in = DATA_BLOB(len(donnees),
                        ctypes.cast(ctypes.create_string_buffer(donnees, len(donnees)),
                                    ctypes.POINTER(ctypes.c_char)))
    blob_out = DATA_BLOB()
    ok = ctypes.windll.crypt32.CryptUnprotectData(
        ctypes.byref(blob_in), None, None, None, None, 0, ctypes.byref(blob_out))
    if not ok:
        raise RuntimeError("Échec DPAPI (CryptUnprotectData).")
    data = ctypes.string_at(blob_out.pbData, blob_out.cbData)
    ctypes.windll.kernel32.LocalFree(blob_out.pbData)
    return data


# =====================================================================
#  CHROMIUM (Chrome / Edge) : favoris + mots de passe
# =====================================================================

def chromium_cle_aes(user_data_dir):
    """Récupère la clé AES-GCM à partir de 'Local State' (déchiffrée via DPAPI)."""
    local_state = os.path.join(user_data_dir, "Local State")
    with open(local_state, "r", encoding="utf-8") as f:
        data = json.load(f)
    cle = base64.b64decode(data["os_crypt"]["encrypted_key"])
    cle = cle[5:]  # on retire le préfixe "DPAPI"
    return dpapi_dechiffrer(cle)


def chromium_dechiffrer_valeur(buff, cle_aes):
    """Déchiffre un mot de passe stocké par Chrome/Edge."""
    if buff is None or len(buff) == 0:
        return ""
    try:
        # Format moderne : v10 / v11 + nonce(12) + chiffré + tag(16)
        if buff[:3] in (b"v10", b"v11"):
            if not CRYPTO_OK:
                return "[installez 'cryptography' pour déchiffrer]"
            nonce = buff[3:15]
            chiffre = buff[15:]  # contient le tag à la fin
            clair = AESGCM(cle_aes).decrypt(nonce, chiffre, None)
            return clair.decode("utf-8", errors="replace")
        # Ancien format : DPAPI direct
        return dpapi_dechiffrer(buff).decode("utf-8", errors="replace")
    except Exception as e:
        return f"[erreur déchiffrement: {e}]"


def chromium_profils(user_data_dir):
    """Liste les dossiers de profils d'un navigateur Chromium."""
    profils = []
    if not os.path.isdir(user_data_dir):
        return profils
    for nom in os.listdir(user_data_dir):
        chemin = os.path.join(user_data_dir, nom)
        if os.path.isdir(chemin) and (nom == "Default" or nom.startswith("Profile")):
            profils.append((nom, chemin))
    return profils


def chromium_favoris(profil_dir):
    """Extrait les favoris (fichier JSON 'Bookmarks')."""
    chemin = os.path.join(profil_dir, "Bookmarks")
    resultats = []
    if not os.path.exists(chemin):
        return resultats

    def parcourir(noeud, dossier):
        if isinstance(noeud, dict):
            if noeud.get("type") == "url":
                resultats.append([
                    dossier,
                    noeud.get("name", ""),
                    noeud.get("url", ""),
                    temps_chrome(noeud.get("date_added")),
                ])
            elif noeud.get("type") == "folder":
                sous = (dossier + " / " + noeud.get("name", "")).strip(" /")
                for enfant in noeud.get("children", []):
                    parcourir(enfant, sous)

    with open(chemin, "r", encoding="utf-8") as f:
        data = json.load(f)
    for racine in data.get("roots", {}).values():
        if isinstance(racine, dict):
            # On démarre avec un dossier parent vide : le nom de la racine
            # (ex. « Barre de favoris ») devient alors le premier niveau.
            parcourir(racine, "")
    return resultats


def chromium_mots_de_passe(profil_dir, cle_aes):
    """Extrait et déchiffre les identifiants (fichier 'Login Data')."""
    chemin = os.path.join(profil_dir, "Login Data")
    resultats = []
    if not os.path.exists(chemin):
        return resultats
    tmp = copie_temporaire(chemin)
    try:
        con = sqlite3.connect(tmp)
        cur = con.cursor()
        cur.execute("SELECT origin_url, username_value, password_value, "
                    "date_created FROM logins")
        for url, user, pwd, date_c in cur.fetchall():
            mdp = chromium_dechiffrer_valeur(pwd, cle_aes)
            if url or user or mdp:
                resultats.append([url, user, mdp, temps_chrome(date_c)])
        con.close()
    finally:
        try:
            os.remove(tmp)
        except Exception:
            pass
    return resultats


# =====================================================================
#  FIREFOX : favoris (places.sqlite) + mots de passe (via NSS)
# =====================================================================

def firefox_profils():
    """Liste les profils Firefox."""
    base = os.path.join(os.environ.get("APPDATA", ""), "Mozilla", "Firefox", "Profiles")
    profils = []
    if os.path.isdir(base):
        for nom in os.listdir(base):
            chemin = os.path.join(base, nom)
            if os.path.isdir(chemin):
                profils.append((nom, chemin))
    return profils


def firefox_favoris(profil_dir):
    """Extrait les favoris depuis places.sqlite."""
    chemin = os.path.join(profil_dir, "places.sqlite")
    resultats = []
    if not os.path.exists(chemin):
        return resultats
    tmp = copie_temporaire(chemin)
    try:
        con = sqlite3.connect(tmp)
        cur = con.cursor()
        cur.execute("""
            SELECT b.title, p.url, b.dateAdded
            FROM moz_bookmarks b
            JOIN moz_places p ON b.fk = p.id
            WHERE b.type = 1 AND p.url LIKE 'http%'
            ORDER BY b.dateAdded
        """)
        for titre, url, date_a in cur.fetchall():
            resultats.append([titre or "", url or "", temps_unix_us(date_a)])
        con.close()
    finally:
        try:
            os.remove(tmp)
        except Exception:
            pass
    return resultats


def firefox_dossier_install():
    """Tente de localiser le dossier d'installation de Firefox (pour nss3.dll)."""
    candidats = [
        os.path.join(os.environ.get("PROGRAMFILES", r"C:\Program Files"), "Mozilla Firefox"),
        os.path.join(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"), "Mozilla Firefox"),
    ]
    for c in candidats:
        if os.path.exists(os.path.join(c, "nss3.dll")):
            return c
    return None


class SECItem(ctypes.Structure):
    _fields_ = [("type", ctypes.c_uint),
                ("data", ctypes.c_char_p),
                ("len", ctypes.c_uint)]


def firefox_mots_de_passe(profil_dir, mot_de_passe_principal, log):
    """Déchiffre logins.json via la bibliothèque NSS de Firefox."""
    logins_path = os.path.join(profil_dir, "logins.json")
    if not os.path.exists(logins_path):
        return []

    dossier = firefox_dossier_install()
    if not dossier:
        log("  Firefox installé introuvable (nss3.dll) : mots de passe ignorés.")
        return []

    # Charger nss3.dll et ses dépendances
    try:
        try:
            os.add_dll_directory(dossier)  # Python 3.8+
        except Exception:
            os.environ["PATH"] = dossier + os.pathsep + os.environ.get("PATH", "")
        nss = ctypes.CDLL(os.path.join(dossier, "nss3.dll"))
    except Exception as e:
        log(f"  Impossible de charger NSS : {e}")
        return []

    resultats = []
    initialise = False
    try:
        if nss.NSS_Init(profil_dir.encode("utf-8")) != 0:
            log("  NSS_Init a échoué (profil Firefox).")
            return []
        initialise = True

        slot = nss.PK11_GetInternalKeySlot()
        if not slot:
            log("  NSS : slot de clés indisponible.")
            return []

        # Authentification avec le mot de passe principal (vide si non défini)
        mdp = (mot_de_passe_principal or "").encode("utf-8")
        if nss.PK11_CheckUserPassword(slot, mdp) != 0:
            log("  Mot de passe principal Firefox incorrect ou requis : "
                "mots de passe ignorés.")
            nss.PK11_FreeSlot(slot)
            return []
        nss.PK11_FreeSlot(slot)

        with open(logins_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        for entree in data.get("logins", []):
            url = entree.get("hostname", "")
            user = firefox_dechiffrer_champ(nss, entree.get("encryptedUsername", ""))
            pwd = firefox_dechiffrer_champ(nss, entree.get("encryptedPassword", ""))
            if url or user or pwd:
                resultats.append([url, user, pwd])
    except Exception as e:
        log(f"  Erreur Firefox NSS : {e}")
    finally:
        if initialise:
            try:
                nss.NSS_Shutdown()
            except Exception:
                pass
    return resultats


def firefox_dechiffrer_champ(nss, valeur_b64):
    """Déchiffre un champ (identifiant/mot de passe) Firefox via NSS."""
    try:
        brut = base64.b64decode(valeur_b64)
        entree = SECItem(0, brut, len(brut))
        sortie = SECItem(0, None, 0)
        if nss.PK11SDR_Decrypt(ctypes.byref(entree), ctypes.byref(sortie), None) != 0:
            return "[erreur déchiffrement]"
        if sortie.len == 0 or not sortie.data:
            return ""
        return ctypes.string_at(sortie.data, sortie.len).decode("utf-8", errors="replace")
    except Exception as e:
        return f"[erreur: {e}]"


# =====================================================================
#  Orchestration : extraire + enregistrer
# =====================================================================

def lancer_extraction(mot_de_passe_firefox, log):
    if os.name != "nt":
        log("Ce script doit être exécuté sous Windows.")
        return None

    horodatage = datetime.now().strftime("%Y-%m-%d_%Hh%M")
    dossier_sortie = os.path.join(dossier_documents(),
                                  f"Sauvegarde_Navigateurs_{horodatage}")
    os.makedirs(dossier_sortie, exist_ok=True)
    log(f"Dossier de sauvegarde : {dossier_sortie}\n")

    local = os.environ.get("LOCALAPPDATA", "")

    navigateurs_chromium = {
        "Chrome": os.path.join(local, "Google", "Chrome", "User Data"),
        "Edge":   os.path.join(local, "Microsoft", "Edge", "User Data"),
    }

    # ----- Chrome / Edge -----
    for nom, user_data in navigateurs_chromium.items():
        if not os.path.isdir(user_data):
            log(f"{nom} : non installé, ignoré.")
            continue
        log(f"=== {nom} ===")
        try:
            cle = chromium_cle_aes(user_data)
        except Exception as e:
            log(f"  Clé de déchiffrement indisponible : {e}")
            cle = None

        favoris_tot, mdp_tot = [], []
        for prof_nom, prof_dir in chromium_profils(user_data):
            fav = chromium_favoris(prof_dir)
            for ligne in fav:
                favoris_tot.append([prof_nom] + ligne)
            if cle is not None:
                mdp = chromium_mots_de_passe(prof_dir, cle)
                for ligne in mdp:
                    mdp_tot.append([prof_nom] + ligne)

        if favoris_tot:
            f = os.path.join(dossier_sortie, f"favoris_{nom.lower()}.csv")
            ecrire_csv(f, ["Profil", "Dossier", "Nom", "URL", "Ajouté le"], favoris_tot)
            log(f"  Favoris : {len(favoris_tot)} -> {os.path.basename(f)}")
        else:
            log("  Favoris : aucun.")

        if mdp_tot:
            f = os.path.join(dossier_sortie, f"mots_de_passe_{nom.lower()}.csv")
            ecrire_csv(f, ["Profil", "Site", "Identifiant", "Mot de passe", "Créé le"], mdp_tot)
            log(f"  Mots de passe : {len(mdp_tot)} -> {os.path.basename(f)}")
        else:
            log("  Mots de passe : aucun.")
        log("")

    # ----- Firefox -----
    profils_ff = firefox_profils()
    if not profils_ff:
        log("Firefox : non installé / aucun profil.")
    else:
        log("=== Firefox ===")
        favoris_tot, mdp_tot = [], []
        for prof_nom, prof_dir in profils_ff:
            for ligne in firefox_favoris(prof_dir):
                favoris_tot.append([prof_nom] + ligne)
            for ligne in firefox_mots_de_passe(prof_dir, mot_de_passe_firefox, log):
                mdp_tot.append([prof_nom] + ligne)

        if favoris_tot:
            f = os.path.join(dossier_sortie, "favoris_firefox.csv")
            ecrire_csv(f, ["Profil", "Nom", "URL", "Ajouté le"], favoris_tot)
            log(f"  Favoris : {len(favoris_tot)} -> {os.path.basename(f)}")
        else:
            log("  Favoris : aucun.")

        if mdp_tot:
            f = os.path.join(dossier_sortie, "mots_de_passe_firefox.csv")
            ecrire_csv(f, ["Profil", "Site", "Identifiant", "Mot de passe"], mdp_tot)
            log(f"  Mots de passe : {len(mdp_tot)} -> {os.path.basename(f)}")
        else:
            log("  Mots de passe : aucun.")
        log("")

    log("Terminé.")
    return dossier_sortie


# =====================================================================
#  Interface graphique (fenêtre de départ)
# =====================================================================

class Application(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Sauvegarde des navigateurs — Favoris & Mots de passe")
        self.geometry("680x520")
        self.resizable(True, True)
        self.dossier_resultat = None

        cadre = ttk.Frame(self, padding=15)
        cadre.pack(fill="both", expand=True)

        ttk.Label(cadre, text="Sauvegarde des favoris et mots de passe",
                  font=("Segoe UI", 13, "bold")).pack(anchor="w")
        ttk.Label(cadre, text="Chrome • Edge • Firefox  —  session Windows actuelle",
                  foreground="#555").pack(anchor="w", pady=(0, 10))

        info = ("Les mots de passe Chrome / Edge sont déchiffrés automatiquement "
                "(compte Windows).\nSi votre Firefox a un « mot de passe principal », "
                "saisissez-le ci-dessous.")
        ttk.Label(cadre, text=info, foreground="#333", justify="left").pack(anchor="w")

        ligne = ttk.Frame(cadre)
        ligne.pack(fill="x", pady=10)
        ttk.Label(ligne, text="Mot de passe principal Firefox (facultatif) :").pack(side="left")
        self.var_mdp = tk.StringVar()
        self.champ_mdp = ttk.Entry(ligne, textvariable=self.var_mdp, show="•", width=25)
        self.champ_mdp.pack(side="left", padx=8)
        self.var_voir = tk.BooleanVar(value=False)
        ttk.Checkbutton(ligne, text="Afficher", variable=self.var_voir,
                        command=self._basculer_visibilite).pack(side="left")

        barre = ttk.Frame(cadre)
        barre.pack(fill="x", pady=5)
        self.bouton = ttk.Button(barre, text="Démarrer la sauvegarde",
                                 command=self._demarrer)
        self.bouton.pack(side="left")
        self.bouton_ouvrir = ttk.Button(barre, text="Ouvrir le dossier",
                                        command=self._ouvrir_dossier, state="disabled")
        self.bouton_ouvrir.pack(side="left", padx=8)

        self.journal = tk.Text(cadre, height=16, wrap="word", font=("Consolas", 9))
        self.journal.pack(fill="both", expand=True, pady=(10, 0))
        self.journal.configure(state="disabled")

        if not CRYPTO_OK:
            self._log("ATTENTION : module 'cryptography' absent.\n"
                      "Installez-le avec :  pip install cryptography\n"
                      "(les mots de passe Chrome/Edge récents ne seront pas déchiffrés sinon)\n")

    def _basculer_visibilite(self):
        self.champ_mdp.configure(show="" if self.var_voir.get() else "•")

    def _log(self, texte):
        self.journal.configure(state="normal")
        self.journal.insert("end", texte + "\n")
        self.journal.see("end")
        self.journal.configure(state="disabled")
        self.update_idletasks()

    def _demarrer(self):
        self.bouton.configure(state="disabled")
        self.bouton_ouvrir.configure(state="disabled")
        self.journal.configure(state="normal")
        self.journal.delete("1.0", "end")
        self.journal.configure(state="disabled")
        mdp = self.var_mdp.get()
        threading.Thread(target=self._travail, args=(mdp,), daemon=True).start()

    def _travail(self, mdp):
        try:
            self.dossier_resultat = lancer_extraction(mdp, self._log)
            if self.dossier_resultat:
                self.bouton_ouvrir.configure(state="normal")
                messagebox.showinfo("Terminé",
                                    "Sauvegarde terminée.\n\n" + self.dossier_resultat)
        except Exception as e:
            self._log(f"ERREUR : {e}")
            messagebox.showerror("Erreur", str(e))
        finally:
            self.bouton.configure(state="normal")

    def _ouvrir_dossier(self):
        if self.dossier_resultat and os.path.isdir(self.dossier_resultat):
            os.startfile(self.dossier_resultat)


if __name__ == "__main__":
    if os.name != "nt":
        print("Ce script est conçu pour Windows (Chrome / Edge / Firefox).")
    Application().mainloop()
