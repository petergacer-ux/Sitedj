# ============================================================
#  favoris.ps1
#  Recupere les favoris de Chrome, Edge ET Firefox de la session
#  ouverte et les enregistre dans Documents, SEPARES PAR NAVIGATEUR :
#    - un CSV par navigateur  (favoris_chrome.csv, favoris_edge.csv,
#      favoris_firefox.csv)  -> lisible / exploitable
#    - un HTML par navigateur -> pour REIMPORTER dans un navigateur
#
#  Aucune installation : PowerShell est integre a Windows.
#  Les favoris sont en clair, aucun mot de passe n'est manipule.
# ============================================================

$ErrorActionPreference = 'Stop'

# --- Acces SQLite via winsqlite3.dll (fourni avec Windows 10/11, rien a installer) ---
$script:sqliteReady = $false
try {
    Add-Type -ErrorAction Stop -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;
public static class WinSqlite {
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_open16", CharSet=CharSet.Unicode)]
    static extern int Open(string f, out IntPtr db);
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_prepare16_v2", CharSet=CharSet.Unicode)]
    static extern int Prepare(IntPtr db, string sql, int n, out IntPtr stmt, IntPtr tail);
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_step")]
    static extern int Step(IntPtr stmt);
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_column_text16")]
    static extern IntPtr ColText(IntPtr stmt, int i);
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_finalize")]
    static extern int FinalizeStmt(IntPtr stmt);
    [DllImport("winsqlite3.dll", EntryPoint="sqlite3_close")]
    static extern int CloseDb(IntPtr db);
    public static List<string[]> Query(string dbPath, string sql, int ncols) {
        var rows = new List<string[]>();
        IntPtr db = IntPtr.Zero;
        if (Open(dbPath, out db) != 0) { if (db != IntPtr.Zero) CloseDb(db); return rows; }
        try {
            IntPtr stmt = IntPtr.Zero;
            if (Prepare(db, sql, -1, out stmt, IntPtr.Zero) != 0) return rows;
            try {
                while (Step(stmt) == 100) {
                    var r = new string[ncols];
                    for (int i = 0; i < ncols; i++) {
                        IntPtr p = ColText(stmt, i);
                        r[i] = (p == IntPtr.Zero) ? "" : Marshal.PtrToStringUni(p);
                    }
                    rows.Add(r);
                }
            } finally { FinalizeStmt(stmt); }
        } finally { CloseDb(db); }
        return rows;
    }
}
"@
    $script:sqliteReady = $true
}
catch { $script:sqliteReady = $false }

# --- Encodage HTML minimal ---
function Enc($s) {
    if ($null -eq $s) { return '' }
    return ($s -replace '&', '&amp;' -replace '<', '&lt;' -replace '>', '&gt;' -replace '"', '&quot;')
}

# --- Champ CSV (guillemets doubles, style Chrome / RFC 4180) ---
function CsvField($s) {
    if ($null -eq $s) { $s = '' }
    return '"' + ([string]$s -replace '"', '""') + '"'
}

# --- Dates ---
function To-UnixFromChrome($micro) {
    try { $m = [int64]$micro; if ($m -le 0) { return 0 }; return [int64]([math]::Floor($m / 1000000) - 11644473600) } catch { return 0 }
}
function To-UnixFromFirefox($micro) {
    try { $m = [int64]$micro; if ($m -le 0) { return 0 }; return [int64]([math]::Floor($m / 1000000)) } catch { return 0 }
}
function Fmt-Date($unix) {
    try { if ($unix -le 0) { return '' }; return ([DateTimeOffset]::FromUnixTimeSeconds([int64]$unix)).LocalDateTime.ToString('yyyy-MM-dd HH:mm') } catch { return '' }
}

# --- Decompression d'un fichier .jsonlz4 de Firefox (format mozLz4) ---
function Decompress-MozLz4([string]$path) {
    $data = [System.IO.File]::ReadAllBytes($path)
    if ($data.Length -lt 12) { return $null }
    if ([System.Text.Encoding]::ASCII.GetString($data, 0, 7) -ne 'mozLz40') { return $null }
    $outSize = [BitConverter]::ToInt32($data, 8)
    if ($outSize -le 0) { return $null }
    $out = New-Object byte[] $outSize
    $ip = 12; $op = 0; $n = $data.Length
    while ($ip -lt $n) {
        $token = $data[$ip]; $ip++
        $litLen = $token -shr 4
        if ($litLen -eq 15) { do { $b = $data[$ip]; $ip++; $litLen += $b } while ($b -eq 255) }
        for ($k = 0; $k -lt $litLen; $k++) { $out[$op] = $data[$ip]; $op++; $ip++ }
        if ($ip -ge $n) { break }
        $offset = $data[$ip] -bor ($data[$ip + 1] -shl 8); $ip += 2
        $matchLen = $token -band 0x0F
        if ($matchLen -eq 15) { do { $b = $data[$ip]; $ip++; $matchLen += $b } while ($b -eq 255) }
        $matchLen += 4
        $mp = $op - $offset
        for ($k = 0; $k -lt $matchLen; $k++) { $out[$op] = $out[$mp]; $op++; $mp++ }
    }
    return [System.Text.Encoding]::UTF8.GetString($out, 0, $op)
}

# --- Collecte Chrome/Edge : remplit $script:rows + HTML ---
function Walk-Chrome($node, $path, $indent) {
    $pad = ' ' * $indent
    if ($node.type -eq 'url') {
        $script:rows.Add([pscustomobject]@{ Profil = $script:curProfil; Dossier = $path; Nom = $node.name; URL = $node.url; Date = (Fmt-Date (To-UnixFromChrome $node.date_added)) }) | Out-Null
        [void]$script:sb.AppendLine("$pad<DT><A HREF=`"$($node.url)`" ADD_DATE=`"$(To-UnixFromChrome $node.date_added)`">$(Enc $node.name)</A>")
    }
    elseif ($node.type -eq 'folder') {
        $sub = if ($path) { "$path / $($node.name)" } else { [string]$node.name }
        [void]$script:sb.AppendLine("$pad<DT><H3>$(Enc $node.name)</H3>")
        [void]$script:sb.AppendLine("$pad<DL><p>")
        foreach ($child in $node.children) { Walk-Chrome $child $sub ($indent + 4) }
        [void]$script:sb.AppendLine("$pad</DL><p>")
    }
}

# --- Collecte Firefox : remplit $script:rows + HTML ---
function Walk-Firefox($node, $path, $indent) {
    $pad = ' ' * $indent
    if ($node.type -eq 'text/x-moz-place' -and $node.uri) {
        if ($node.uri -match '^(https?|ftp|file)://') {
            $titre = if ([string]::IsNullOrWhiteSpace($node.title)) { $node.uri } else { $node.title }
            $script:rows.Add([pscustomobject]@{ Profil = $script:curProfil; Dossier = $path; Nom = $titre; URL = $node.uri; Date = (Fmt-Date (To-UnixFromFirefox $node.dateAdded)) }) | Out-Null
            [void]$script:sb.AppendLine("$pad<DT><A HREF=`"$($node.uri)`" ADD_DATE=`"$(To-UnixFromFirefox $node.dateAdded)`">$(Enc $titre)</A>")
        }
    }
    elseif ($node.type -eq 'text/x-moz-place-container') {
        $sub = if ($path) { "$path / $($node.title)" } else { [string]$node.title }
        [void]$script:sb.AppendLine("$pad<DT><H3>$(Enc $node.title)</H3>")
        [void]$script:sb.AppendLine("$pad<DL><p>")
        if ($node.children) { foreach ($child in $node.children) { Walk-Firefox $child $sub ($indent + 4) } }
        [void]$script:sb.AppendLine("$pad</DL><p>")
    }
}

# --- Lecture directe de places.sqlite (donnees actuelles) via winsqlite3 ---
function Add-FirefoxSqlite($placesPath, $profil) {
    if (-not $script:sqliteReady) { return 0 }
    if (-not (Test-Path $placesPath)) { return 0 }
    $tmp = Join-Path $env:TEMP ("places_{0}.sqlite" -f ([guid]::NewGuid().ToString('N')))
    try { Copy-Item -LiteralPath $placesPath -Destination $tmp -Force } catch { return 0 }
    $res = $null
    try {
        $sql = "SELECT COALESCE(par.title,''), b.title, p.url, CAST(b.dateAdded AS TEXT) " +
               "FROM moz_bookmarks b JOIN moz_places p ON b.fk = p.id " +
               "LEFT JOIN moz_bookmarks par ON b.parent = par.id " +
               "WHERE b.type = 1 AND p.url LIKE 'http%' ORDER BY b.dateAdded"
        $res = [WinSqlite]::Query($tmp, $sql, 4)
    }
    catch { $res = $null }
    finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    if (-not $res) { return 0 }

    $n = 0
    foreach ($r in $res) {
        $dossier = $r[0]
        $nom = if ([string]::IsNullOrWhiteSpace($r[1])) { $r[2] } else { $r[1] }
        $url = $r[2]
        $script:rows.Add([pscustomobject]@{ Profil = $profil; Dossier = $dossier; Nom = $nom; URL = $url; Date = (Fmt-Date (To-UnixFromFirefox $r[3])) }) | Out-Null
        [void]$script:sb.AppendLine("    <DT><A HREF=`"$url`">$(Enc $nom)</A>")
        $n++
    }
    return $n
}

function Nouveau-Html {
    $script:sb = New-Object System.Text.StringBuilder
    [void]$script:sb.AppendLine('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
    [void]$script:sb.AppendLine('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">')
    [void]$script:sb.AppendLine('<TITLE>Bookmarks</TITLE>')
    [void]$script:sb.AppendLine('<H1>Favoris</H1>')
    [void]$script:sb.AppendLine('<DL><p>')
}
function Ecrire-Fichier($chemin, $contenu) {
    [System.IO.File]::WriteAllText($chemin, $contenu, (New-Object System.Text.UTF8Encoding $true))
}
function Ecrire-Csv($chemin) {
    $lignes = New-Object System.Collections.Generic.List[string]
    $lignes.Add((@('Navigateur', 'Profil', 'Dossier', 'Nom', 'URL', "Date d'ajout") | ForEach-Object { CsvField $_ }) -join ',')
    foreach ($r in $script:rows) {
        $lignes.Add((@($script:navCourant, $r.Profil, $r.Dossier, $r.Nom, $r.URL, $r.Date) | ForEach-Object { CsvField $_ }) -join ',')
    }
    Ecrire-Fichier $chemin ($lignes -join "`r`n")
}

# --- Dossier de sortie ---
$docs   = [Environment]::GetFolderPath('MyDocuments')
$stamp  = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$outDir = Join-Path $docs ("Favoris_{0}_{1}_{2}" -f $env:COMPUTERNAME, $env:USERNAME, $stamp)
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
Write-Host ""
Write-Host "Dossier de sortie : $outDir"
Write-Host ""

$totalGeneral = 0

# ================= Chrome / Edge =================
$navigateurs = [ordered]@{
    'Chrome' = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
    'Edge'   = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'
}
foreach ($nav in $navigateurs.Keys) {
    $userData = $navigateurs[$nav]
    if (-not (Test-Path $userData)) { Write-Host "$nav : non installe, ignore."; continue }
    Write-Host "=== $nav ==="

    $script:navCourant = $nav
    $script:rows = New-Object System.Collections.Generic.List[object]
    Nouveau-Html

    # On scanne TOUS les dossiers contenant un fichier "Bookmarks"
    # (quel que soit le nom du profil : Default, Profile 1, ou autre).
    $profils = Get-ChildItem -Path $userData -Directory -ErrorAction SilentlyContinue
    foreach ($prof in $profils) {
        $bm = Join-Path $prof.FullName 'Bookmarks'
        if (-not (Test-Path $bm)) { continue }
        try {
            $raw  = [System.IO.File]::ReadAllText($bm, [System.Text.Encoding]::UTF8)
            $json = $raw | ConvertFrom-Json
        }
        catch { Write-Host "  Profil $($prof.Name) : lecture impossible ($_)"; continue }
        $script:curProfil = $prof.Name
        $avant = $script:rows.Count
        foreach ($racine in $json.roots.PSObject.Properties) {
            $noeud = $racine.Value
            if ($noeud -and $noeud.type -eq 'folder') { Walk-Chrome $noeud '' 4 }
        }
        Write-Host ("  Profil {0,-12} : {1} favoris" -f $prof.Name, ($script:rows.Count - $avant))
    }

    [void]$script:sb.AppendLine('</DL><p>')
    $base = $nav.ToLower()
    Ecrire-Csv     (Join-Path $outDir "favoris_$base.csv")
    Ecrire-Fichier (Join-Path $outDir "favoris_$base.html") $script:sb.ToString()
    Write-Host ("  {0} favoris -> favoris_{1}.csv  +  favoris_{1}.html" -f $script:rows.Count, $base)
    $totalGeneral += $script:rows.Count
    Write-Host ""
}

# ================= Firefox (Mozilla) =================
$ffBase = Join-Path $env:APPDATA 'Mozilla\Firefox\Profiles'
if (-not (Test-Path $ffBase)) {
    Write-Host "Firefox : non installe / aucun profil."
}
else {
    Write-Host "=== Firefox ==="
    $script:navCourant = 'Firefox'
    $script:rows = New-Object System.Collections.Generic.List[object]
    Nouveau-Html

    if (-not $script:sqliteReady) {
        Write-Host "  (winsqlite3 indisponible : lecture via sauvegardes .jsonlz4 uniquement)"
    }
    $profilsFF = Get-ChildItem -Path $ffBase -Directory -ErrorAction SilentlyContinue
    foreach ($prof in $profilsFF) {
        $script:curProfil = $prof.Name
        $avant = $script:rows.Count

        # 1) places.sqlite : les marque-pages ACTUELS (via winsqlite3)
        $places = Join-Path $prof.FullName 'places.sqlite'
        $n = Add-FirefoxSqlite $places $prof.Name

        # 2) Repli : la sauvegarde .jsonlz4 la plus recente
        if ($n -eq 0) {
            $backupDir = Join-Path $prof.FullName 'bookmarkbackups'
            if (Test-Path $backupDir) {
                $backup = Get-ChildItem -Path $backupDir -Filter '*.jsonlz4' -ErrorAction SilentlyContinue |
                          Sort-Object LastWriteTime -Descending | Select-Object -First 1
                if ($backup) {
                    try {
                        $texte = Decompress-MozLz4 $backup.FullName
                        if ($texte) {
                            $json = $texte | ConvertFrom-Json
                            if ($json.children) { foreach ($child in $json.children) { Walk-Firefox $child '' 4 } }
                        }
                    } catch { }
                }
            }
        }

        $compte = $script:rows.Count - $avant
        if ($compte -eq 0) { Write-Host ("  Profil {0,-22} : aucun marque-page." -f $prof.Name) }
        else { Write-Host ("  Profil {0,-22} : {1} favoris" -f $prof.Name, $compte) }
    }

    [void]$script:sb.AppendLine('</DL><p>')
    Ecrire-Csv     (Join-Path $outDir 'favoris_firefox.csv')
    Ecrire-Fichier (Join-Path $outDir 'favoris_firefox.html') $script:sb.ToString()
    Write-Host ("  {0} favoris -> favoris_firefox.csv  +  favoris_firefox.html" -f $script:rows.Count)
    $totalGeneral += $script:rows.Count
    Write-Host ""
}

Write-Host "-----------------------------------------------"
Write-Host ("Termine. {0} favoris exportes au total." -f $totalGeneral)
Write-Host "Dossier : $outDir"
Write-Host ""
Write-Host "CSV  = liste lisible, un fichier par navigateur."
Write-Host "HTML = pour reimporter : Ctrl+Maj+O -> Importer les favoris."
Write-Host "-----------------------------------------------"
