# Fails unless the `homesafe` AWS profile resolves to the FirstSignal account.
# Run before every deploy so nothing ever lands in the wrong account.
$ErrorActionPreference = 'Continue'   # aws.cmd (CLI v1) writes a harmless warning to stderr
$expected = '889081505556'
$raw = (aws sts get-caller-identity --profile homesafe --output json 2>$null) -join "`n"
$id = $null
try { $id = $raw | ConvertFrom-Json } catch { }
if ($null -eq $id -or $id.Account -ne $expected) {
    Write-Error "AWS profile 'homesafe' is not account $expected (got '$($id.Account)'). Aborting."
    exit 1
}
Write-Output "OK: profile homesafe -> account $($id.Account) ($($id.Arn))"
