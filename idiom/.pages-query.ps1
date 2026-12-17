$ErrorActionPreference = "Stop"
$fields = @{}
$record = "protocol=https`nhost=github.com`n`n"
$record | git -c safe.directory=D:/Rayon/idiom credential fill | ForEach-Object {
  $parts = $_ -split "=", 2
  if ($parts.Length -eq 2) { $fields[$parts[0]] = $parts[1] }
}
if (!$fields["password"]) { throw "GitHub credentials unavailable" }
$headers = @{ Authorization = "Bearer " + $fields["password"]; Accept = "application/vnd.github+json"; "User-Agent" = "idiom-deploy" }
$base = "https://api.github.com/repos/taitungray/idiom"
try { Invoke-RestMethod -Uri "$base/pages" -Headers $headers | Select-Object html_url,build_type,source,status | ConvertTo-Json -Depth 4 } catch { Write-Output ("Pages: " + [int]$_.Exception.Response.StatusCode) }
try { Invoke-RestMethod -Uri "$base/deployments?environment=github-pages&per_page=3" -Headers $headers | Select-Object id,sha,ref,created_at,environment | ConvertTo-Json -Depth 3 } catch { Write-Output ("Deployments: " + [int]$_.Exception.Response.StatusCode) }
