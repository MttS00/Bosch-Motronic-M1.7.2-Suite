# Compila l'APK senza Gradle. Richiede JDK 17 e Android SDK (build-tools 34.0.0, platform android-34).
param(
    [string]$ToolsDirectory = (Join-Path $env:USERPROFILE 'AndroidTools')
)
$ErrorActionPreference = 'Stop'
$jdk = (Get-ChildItem $ToolsDirectory -Directory -Filter 'jdk-17*' | Select-Object -First 1).FullName
$sdk = Join-Path $ToolsDirectory 'sdk'
$buildTools = Join-Path $sdk 'build-tools\34.0.0'
$androidJar = Join-Path $sdk 'platforms\android-34\android.jar'
if (-not $jdk -or -not (Test-Path $androidJar)) { throw "Strumenti Android non trovati in $ToolsDirectory." }
$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$env:PATH"

$output = Join-Path $PSScriptRoot 'build'
$classes = Join-Path $output 'classes'
if (Test-Path $output) { Remove-Item $output -Recurse -Force }
New-Item -ItemType Directory -Force $classes | Out-Null

function Invoke-Step([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Compilazione non riuscita: $Program" }
}

# I file .bat del kit non reggono percorsi con spazi: si richiamano direttamente i .jar.
$sources = (Get-ChildItem "$PSScriptRoot\src" -Recurse -Filter *.java).FullName
Invoke-Step "$jdk\bin\javac.exe" (@('-encoding', 'UTF-8', '--release', '8', '-Xlint:-options', '-classpath', $androidJar, '-d', $classes) + $sources)
Invoke-Step "$jdk\bin\jar.exe" @('--create', '--file', "$output\classes.jar", '-C', $classes, '.')
Invoke-Step "$jdk\bin\java.exe" @('-cp', "$buildTools\lib\d8.jar", 'com.android.tools.r8.D8', '--min-api', '29', '--lib', $androidJar, '--output', $output, "$output\classes.jar")
Invoke-Step "$buildTools\aapt2.exe" @('link', '--manifest', "$PSScriptRoot\AndroidManifest.xml", '-I', $androidJar, '-o', "$output\unsigned.apk")
Invoke-Step "$jdk\bin\jar.exe" @('--update', '--file', "$output\unsigned.apk", '-C', $output, 'classes.dex')
Invoke-Step "$buildTools\zipalign.exe" @('-f', '4', "$output\unsigned.apk", "$output\aligned.apk")

# Chiave di firma locale: resta fuori dal repository. Serve la stessa chiave per aggiornare l'app.
$keystore = Join-Path $ToolsDirectory 'sw914-debug.keystore'
if (-not (Test-Path $keystore)) {
    Invoke-Step "$jdk\bin\keytool.exe" @('-genkeypair', '-keystore', $keystore, '-storepass', 'android', '-keypass', 'android',
        '-alias', 'sw914', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=SW914 Logger')
}
$apk = Join-Path $output 'SW914-Logger.apk'
Invoke-Step "$jdk\bin\java.exe" @('-jar', "$buildTools\lib\apksigner.jar", 'sign', '--ks', $keystore, '--ks-pass', 'pass:android', '--out', $apk, "$output\aligned.apk")
Invoke-Step "$jdk\bin\java.exe" @('-jar', "$buildTools\lib\apksigner.jar", 'verify', $apk)
Write-Host "Creato $apk"
