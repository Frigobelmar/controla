$token = $env:SUPABASE_ACCESS_TOKEN
$ref = $env:SUPABASE_PROJECT_REF
if (-not $token -or -not $ref) {
    Write-Error "Defina as variaveis de ambiente SUPABASE_ACCESS_TOKEN e SUPABASE_PROJECT_REF antes de rodar."
    exit 1
}
$sql = Get-Content -Raw "schema.sql"

$headers = @{
    "Authorization" = "Bearer $token"
    "Content-Type" = "application/json"
}

$body = @{
    "query" = $sql
} | ConvertTo-Json -Depth 10

try {
    $response = Invoke-RestMethod -Uri "https://api.supabase.com/v1/projects/$ref/sql" -Method Post -Headers $headers -Body $body
    Write-Output "Success!"
    Write-Output $response
} catch {
    Write-Error $_.Exception.Message
    if ($_.ErrorDetails) {
        Write-Error $_.ErrorDetails.Message
    }
}
