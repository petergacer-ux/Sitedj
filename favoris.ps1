# ============================================================
#  favoris.ps1
#  Recupere tous les favoris de Chrome, Edge ET Firefox de la
#  SESSION actuellement ouverte et les enregistre dans Documents
#  au format HTML reimportable (dans n'importe quel navigateur).
#
#  Aucune installation : PowerShell est integre a Windows.
#  Les favoris sont stockes en clair, donc aucun mot de passe
#  n'est demande ni manipule.
# ============================================================

$ErrorActionPreference = 'Stop'

# --- Encodage HTML minimal ---
function Enc($s) {
    if ($null -eq $s) { return '' }
    return ($s -replace '&', '&amp;' -replace '<', '&lt;' -replace '>', '&gt;' -replace '"', '&quot;')
}

# --- Date Chrome (us depuis 1601) -> epoch Unix (s) ---
function To-UnixFromChrome($micro) {
    try {
        $m = [int64]$micro
        if ($m -le 0) { return 0 }
        return [int64]([math]::Floor($m / 1000000) - 11644473600)
    } catch { return 0 }
}

# --- Date Firefox (us depuis 1970) -> epoch Unix (s) ---
function To-UnixFromFirefox($micro) {
    try {
        $m = [int64]$micro
        if ($m -le 0) { return 0 }
        return [int64]([math]::Floor($m / 1000000))
    } catch { return 0 }
}

# --- Decompression d'un fichier .jsonlz4 de Firefox (format mozLz4) ---
function Decompress-MozLz4([string]$path) {
    $data = [System.IO.File]::ReadAllBytes($path)
    if ($data.Length -lt 12) { return $null }
    if ([System.Text.Encoding]::ASCII.GetString($data, 0, 7) -ne 'mozLz40') { return $null }
    $outSize = [BitConverter]::ToInt32($data, 8)
    if ($outSize -le 0) { return $null }
    $out = New-Object byte[] $outSize
    $ip = 12
    $op = 0
    $n  = $data.Length
    while ($ip -lt $n) {
        $token = $data[$ip]; $ip++
        $litLen = $token -shr 4
        if ($litLen -eq 15) {
            do { $b = $data[$ip]; $ip++; $litLen += $b } while ($b -eq 255)
        }
        for ($k = 0; $k -lt $litLen; $k++) { $out[$op] = $data[$ip]; $op++; $ip++ }
        if ($ip -ge $n) { break }
        $offset = $data[$ip] -bor ($data[$ip + 1] -shl 8); $ip += 2
        $matchLen = $token -band 0x0F
        if ($matchLen -eq 15) {
            do { $b = $data[$ip]; $ip++; $matchLen += $b } while ($b -eq 255)
        }
        $matchLen += 4
        $mp = $op - $offset
        for ($k = 0; $k -lt $matchLen; $k++) { $out[$op] = $out[$mp]; $op++; $mp++ }
    }
    return [System.Text.Encoding]::UTF8.GetString($out, 0, $op)
}

$script:compteur = 0

# --- Noeud Chrome/Edge (JSON "Bookmarks") ---
function Emit-ChromeNode($node, $indent) {
    $pad = ' ' * $indent
    if ($node.type -eq 'url') {
        [void]$script:sb.AppendLine("$pad<DT><A HREF=`"$($node.url)`" ADD_DATE=`"$(To-UnixFromChrome $node.date_added)`">$(Enc $node.name)</A>")
        $script:compteur++
    }
    elseif ($node.type -eq 'folder') {
        [void]$script:sb.AppendLine("$pad<DT><H3 ADD_DATE=`"$(To-UnixFromChrome $node.date_added)`">$(Enc $node.name)</H3>")
        [void]$script:sb.AppendLine("$pad<DL><p>")
        foreach ($child in $node.children) { Emit-ChromeNode $child ($indent + 4) }
        [void]$script:sb.AppendLine("$pad</DL><p>")
    }
}

# --- Noeud Firefox (JSON de bookmarkbackups) ---
function Emit-FirefoxNode($node, $indent) {
    $pad = ' ' * $indent
    if ($node.type -eq 'text/x-moz-place' -and $node.uri) {
        if ($node.uri -match '^(https?|ftp|file)://') {
            $titre = if ([string]::IsNullOrWhiteSpace($node.title)) { $node.uri } else { $node.title }
            [void]$script:sb.AppendLine("$pad<DT><A HREF=`"$($node.uri)`" ADD_DATE=`"$(To-UnixFromFirefox $node.dateAdded)`">$(Enc $titre)</A>")
            $script:compteur++
        }
    }
    elseif ($node.type -eq 'text/x-moz-place-container') {
        [void]$script:sb.AppendLine("$pad<DT><H3 ADD_DATE=`"$(To-UnixFromFirefox $node.dateAdded)`">$(Enc $node.title)</H3>")
        [void]$script:sb.AppendLine("$pad<DL><p>")
        if ($node.children) { foreach ($child in $node.children) { Emit-FirefoxNode $child ($indent + 4) } }
        [void]$script:sb.AppendLine("$pad</DL><p>")
    }
}

function Nouveau-Document {
    $script:sb = New-Object System.Text.StringBuilder
    $script:compteur = 0
    [void]$script:sb.AppendLine('<!DOCTYPE NETSCAPE-Bookmark-file-1>')
    [void]$script:sb.AppendLine('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">')
    [void]$script:sb.AppendLine('<TITLE>Bookmarks</TITLE>')
    [void]$script:sb.AppendLine('<H1>Favoris</H1>')
    [void]$script:sb.AppendLine('<DL><p>')
}

function Ecrire-Document($chemin) {
    [void]$script:sb.AppendLine('</DL><p>')
    [System.IO.File]::WriteAllText($chemin, $script:sb.ToString(), (New-Object System.Text.UTF8Encoding $false))
}

# --- Dossier de sortie dans Documents ---
$docs   = [Environment]::GetFolderPath('MyDocuments')
$stamp  = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$outDir = Join-Path $docs ("Favoris_{0}_{1}_{2}" -f $env:COMPUTERNAME, $env:USERNAME, $stamp)
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Write-Host ""
Write-Host "Dossier de sortie : $outDir"
Write-Host ""

$totalGeneral = 0

# ============ Chrome / Edge ============
$navigateurs = [ordered]@{
    'Chrome' = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
    'Edge'   = Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data'
}

foreach ($nav in $navigateurs.Keys) {
    $userData = $navigateurs[$nav]
    if (-not (Test-Path $userData)) { Write-Host "$nav : non installe, ignore."; continue }
    Write-Host "=== $nav ==="

    $profils = Get-ChildItem -Path $userData -Directory -ErrorAction SilentlyContinue |
               Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile*' }

    foreach ($prof in $profils) {
        $bm = Join-Path $prof.FullName 'Bookmarks'
        if (-not (Test-Path $bm)) { continue }
        try { $json = Get-Content -Raw -Encoding UTF8 -Path $bm | ConvertFrom-Json }
        catch { Write-Host "  Profil $($prof.Name) : lecture impossible"; continue }

        Nouveau-Document
        foreach ($racine in $json.roots.PSObject.Properties) {
            $noeud = $racine.Value
            if ($noeud -and $noeud.type -eq 'folder') { Emit-ChromeNode $noeud 4 }
        }
        $nomFichier = "favoris_{0}_{1}.html" -f $nav.ToLower(), $prof.Name.Replace(' ', '')
        Ecrire-Document (Join-Path $outDir $nomFichier)
        Write-Host ("  Profil {0} : {1} favoris -> {2}" -f $prof.Name, $script:compteur, $nomFichier)
        $totalGeneral += $script:compteur
    }
    Write-Host ""
}

# ============ Firefox (Mozilla) ============
$ffBase = Join-Path $env:APPDATA 'Mozilla\Firefox\Profiles'
if (-not (Test-Path $ffBase)) {
    Write-Host "Firefox : non installe / aucun profil."
}
else {
    Write-Host "=== Firefox ==="
    $profilsFF = Get-ChildItem -Path $ffBase -Directory -ErrorAction SilentlyContinue
    foreach ($prof in $profilsFF) {
        $backupDir = Join-Path $prof.FullName 'bookmarkbackups'
        if (-not (Test-Path $backupDir)) { continue }

        # La sauvegarde la plus recente
        $backup = Get-ChildItem -Path $backupDir -Filter '*.jsonlz4' -ErrorAction SilentlyContinue |
                  Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $backup) {
            Write-Host "  Profil $($prof.Name) : aucune sauvegarde de favoris trouvee."
            continue
        }

        try {
            $texte = Decompress-MozLz4 $backup.FullName
            if (-not $texte) { throw "decompression vide" }
            $json = $texte | ConvertFrom-Json
        } catch {
            Write-Host "  Profil $($prof.Name) : lecture impossible ($_)"
            continue
        }

        Nouveau-Document
        if ($json.children) { foreach ($child in $json.children) { Emit-FirefoxNode $child 4 } }
        $nomFichier = "favoris_firefox_{0}.html" -f $prof.Name.Replace(' ', '')
        Ecrire-Document (Join-Path $outDir $nomFichier)
        Write-Host ("  Profil {0} : {1} favoris -> {2}  (sauvegarde du {3:yyyy-MM-dd})" -f $prof.Name, $script:compteur, $nomFichier, $backup.LastWriteTime)
        $totalGeneral += $script:compteur
    }
    Write-Host ""
}

Write-Host "-----------------------------------------------"
Write-Host ("Termine. {0} favoris exportes au total." -f $totalGeneral)
Write-Host "Dossier : $outDir"
Write-Host ""
Write-Host "Pour reimporter : dans le navigateur, Ctrl+Maj+O ->"
Write-Host "menu ... -> Importer les favoris -> fichier HTML."
Write-Host "-----------------------------------------------"
