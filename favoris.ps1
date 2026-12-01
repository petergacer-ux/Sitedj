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

# --- Deduit le nom du navigateur a partir du chemin du fichier Bookmarks ---
function Nom-Navigateur($bmPath) {
    $parts = $bmPath -split '\\'
    $idx = [array]::IndexOf($parts, 'User Data')
    if ($idx -ge 1) { return $parts[$idx - 1] }         # ...\Google\Chrome\User Data\... -> Chrome
    if ($parts.Length -ge 2) { return $parts[$parts.Length - 2] }  # cas Opera: ...\Opera Stable\Bookmarks -> Opera Stable
    return 'navigateur'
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

# ===== Navigateurs Chromium (Chrome, Edge, Brave, Opera, Vivaldi, Copilot...) =====
# Auto-detection : on cherche TOUS les fichiers "Bookmarks" sous AppData,
# quel que soit le navigateur installe, puis on regroupe par navigateur.
$sources = New-Object System.Collections.Generic.List[object]
foreach ($root in @($env:LOCALAPPDATA, $env:APPDATA)) {
    if (-not $root -or -not (Test-Path $root)) { continue }
    Get-ChildItem -Path $root -Recurse -Depth 5 -Filter 'Bookmarks' -File -ErrorAction SilentlyContinue |
        ForEach-Object { $sources.Add($_) }
}
$sources = @($sources | Sort-Object FullName -Unique)

$parNav = [ordered]@{}
foreach ($f in $sources) {
    $nav = Nom-Navigateur $f.FullName
    if (-not $parNav.Contains($nav)) { $parNav[$nav] = New-Object System.Collections.Generic.List[object] }
    $parNav[$nav].Add($f)
}

if ($parNav.Count -eq 0) { Write-Host "Aucun navigateur Chromium (Chrome/Edge/...) detecte." }

foreach ($nav in @($parNav.Keys)) {
    Write-Host "=== $nav ==="
    $script:navCourant = $nav
    $script:rows = New-Object System.Collections.Generic.List[object]
    Nouveau-Html

    foreach ($f in $parNav[$nav]) {
        try {
            $raw  = [System.IO.File]::ReadAllText($f.FullName, [System.Text.Encoding]::UTF8)
            $json = $raw | ConvertFrom-Json
        }
        catch { continue }
        if (-not $json.roots) { continue }
        $script:curProfil = Split-Path (Split-Path $f.FullName -Parent) -Leaf
        $avant = $script:rows.Count
        foreach ($racine in $json.roots.PSObject.Properties) {
            $noeud = $racine.Value
            if ($noeud -and $noeud.type -eq 'folder') { Walk-Chrome $noeud '' 4 }
        }
        Write-Host ("  Profil {0,-16} : {1} favoris" -f $script:curProfil, ($script:rows.Count - $avant))
    }

    [void]$script:sb.AppendLine('</DL><p>')
    $base = ($nav.ToLower() -replace '[^a-z0-9]+', '_').Trim('_')
    Ecrire-Csv     (Join-Path $outDir "favoris_$base.csv")
    Ecrire-Fichier (Join-Path $outDir "favoris_$base.html") $script:sb.ToString()
    Write-Host ("  => {0} favoris au total -> favoris_{1}.csv + favoris_{1}.html" -f $script:rows.Count, $base)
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

    $profilsFF = Get-ChildItem -Path $ffBase -Directory -ErrorAction SilentlyContinue
    foreach ($prof in $profilsFF) {
        $backupDir = Join-Path $prof.FullName 'bookmarkbackups'
        if (-not (Test-Path $backupDir)) { continue }
        $backup = Get-ChildItem -Path $backupDir -Filter '*.jsonlz4' -ErrorAction SilentlyContinue |
                  Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $backup) { Write-Host "  Profil $($prof.Name) : aucune sauvegarde de favoris."; continue }
        try {
            $texte = Decompress-MozLz4 $backup.FullName
            if (-not $texte) { throw "decompression vide" }
            $json = $texte | ConvertFrom-Json
        } catch { Write-Host "  Profil $($prof.Name) : lecture impossible ($_)"; continue }
        $script:curProfil = $prof.Name
        if ($json.children) { foreach ($child in $json.children) { Walk-Firefox $child '' 4 } }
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
