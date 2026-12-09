# Synthetic Windows text-to-speech fixtures. No microphone or personal recordings.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$fixtureRoot = Join-Path $PSScriptRoot '../server/evals/fixtures.json'
$outputRoot = Join-Path $PSScriptRoot '../data/evals/audio'
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
$fixtures = Get-Content -LiteralPath $fixtureRoot -Raw | ConvertFrom-Json
foreach ($fixture in $fixtures) {
  $speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
  try {
    $speaker.SetOutputToWaveFile((Join-Path $outputRoot ($fixture.id + '.wav')))
    $speaker.Speak($fixture.speech)
  } finally { $speaker.Dispose() }
}
Write-Output 'Generated three synthetic speech fixtures in data/evals/audio.'
