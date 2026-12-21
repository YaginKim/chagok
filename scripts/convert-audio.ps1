# Converts the original game's Wwise sounds into mp3 files the browser can play.
# Output goes to public/licensed/audio/ (git-ignored, classroom-only; see ASSET_PERMISSION.md).
#   bgm/<id>.mp3  tracks of a minute or longer
#   amb/<id>.mp3  shorter loops (ambience candidates)
#   sfx/<n>.mp3   short clips taken from the sound bank
# usage: powershell -File scripts/convert-audio.ps1 "<asset root>" [maxSfx]
param([string]$Root, [int]$MaxSfx = 60)

$ErrorActionPreference = 'Stop'
$vgm = "$env:USERPROFILE\tools\vgmstream\vgmstream-cli.exe"
$out = Join-Path $PSScriptRoot '..\public\licensed\audio'
$tmp = Join-Path $env:TEMP 'chagok-audio'
New-Item -ItemType Directory -Force "$out\bgm", "$out\amb", "$out\sfx", $tmp | Out-Null

function Get-Seconds([string]$info) {
  if ($info -match 'play duration: \d+ samples \((\d+):([\d.]+) seconds\)') { return [int]$Matches[1] * 60 + [double]$Matches[2] }
  return -1
}

$list = @()
foreach ($f in Get-ChildItem "$Root\Wwise_Audio\Media" -Filter *.wem) {
  $sec = Get-Seconds (& $vgm -m $f.FullName 2>&1 | Out-String)
  $kind = if ($sec -ge 60) { 'bgm' } else { 'amb' }
  $mp3 = "$out\$kind\$($f.BaseName).mp3"
  if (-not (Test-Path $mp3)) {
    & $vgm -o "$tmp\x.wav" $f.FullName | Out-Null
    & ffmpeg -hide_banner -loglevel error -y -i "$tmp\x.wav" -ac 2 -ar 44100 -b:a 96k $mp3
  }
  $list += [pscustomobject]@{ id = $f.BaseName; kind = $kind; file = "$kind/$($f.BaseName).mp3"; seconds = [math]::Round($sec, 1) }
  Write-Host "$kind $($f.BaseName) $([math]::Round($sec,1))s"
}

# short sound effects from the bank: walk the subsongs and keep the short ones
$bank = "$Root\Wwise_Audio\New_SoundBank.bnk"
$count = 0; $n = 0
while ($count -lt $MaxSfx -and $n -lt 2024) {
  $n += 1
  $sec = Get-Seconds (& $vgm -m -s $n $bank 2>&1 | Out-String)
  if ($sec -le 0.08 -or $sec -gt 2.5) { continue }
  $count += 1
  $mp3 = "$out\sfx\$n.mp3"
  if (-not (Test-Path $mp3)) {
    & $vgm -s $n -o "$tmp\x.wav" $bank | Out-Null
    & ffmpeg -hide_banner -loglevel error -y -i "$tmp\x.wav" -ac 2 -ar 44100 -b:a 128k $mp3
  }
  $list += [pscustomobject]@{ id = "s$n"; kind = 'sfx'; file = "sfx/$n.mp3"; seconds = [math]::Round($sec, 2) }
  Write-Host "sfx $n $([math]::Round($sec,2))s"
}

$list | ConvertTo-Json -Depth 3 | Set-Content -Encoding utf8 "$out\audio.json"
Write-Host "done: $($list.Count) sounds"
