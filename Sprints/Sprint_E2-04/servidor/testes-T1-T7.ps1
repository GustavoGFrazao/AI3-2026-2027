
$BaseUrl = "http://localhost:3000"

# Identificadores dos três cidadãos
$Ana   = "11111111-1111-4111-8111-111111111111"
$Bruno = "22222222-2222-4222-8222-222222222222"
$Carla = "33333333-3333-4333-8333-333333333333"

# Chaves de idempotência
$ChaveT1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
$ChaveT2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2"
$ChaveT3 = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3"
$ChaveT4 = "dddddddd-dddd-4ddd-8ddd-ddddddddddd4"
$ChaveT6 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6"

# Função para enviar pedidos à API e obter também respostas de erro
function Invoke-Reporta {
    param(
        [string]$Method,
        [string]$Path,
        [string]$Cidadao,
        [string]$Chave,
        $Body = $null,
        [string]$AdminToken = ""
    )

    $headers = @{}

    if ($Cidadao) {
        $headers["X-Cidadao"] = $Cidadao
    }

    if ($Chave) {
        $headers["Idempotency-Key"] = $Chave
    }

    if ($AdminToken) {
        $headers["X-Admin-Token"] = $AdminToken
    }

    $params = @{
        Uri = "$BaseUrl$Path"
        Method = $Method
        Headers = $headers
        UseBasicParsing = $true
    }

    if ($null -ne $Body) {
        $params["ContentType"] = "application/json"
        $params["Body"] = ConvertTo-Json -InputObject $Body -Depth 10 -Compress
    }

    try {
        $response = Invoke-WebRequest @params
        $status = [int]$response.StatusCode
        $content = $response.Content
        $responseHeaders = $response.Headers
    }
    catch {
        $httpResponse = $_.Exception.Response

        if ($null -eq $httpResponse) {
            throw
        }

        $status = [int]$httpResponse.StatusCode
        $responseHeaders = $httpResponse.Headers

        $reader = New-Object System.IO.StreamReader(
            $httpResponse.GetResponseStream()
        )

        $content = $reader.ReadToEnd()
        $reader.Close()
    }

    $data = $null

    if ($content) {
        $data = ConvertFrom-Json -InputObject $content
    }

    return [PSCustomObject]@{
        Status = $status
        Body = $data
        Headers = $responseHeaders
    }
}

# Função para validar cada resultado
function Confirmar {
    param(
        [bool]$Condicao,
        [string]$Mensagem
    )

    if (-not $Condicao) {
        throw "FALHOU: $Mensagem"
    }

    Write-Host "OK: $Mensagem" -ForegroundColor Green
}

Write-Host "`n========== TESTES REPORTA T1-T7 ==========`n" -ForegroundColor Cyan

# Confirmar que a API está acessível
$categorias = Invoke-Reporta -Method "GET" -Path "/v1/categorias"

Confirmar ($categorias.Status -eq 200) "API acessível e categorias disponíveis."

# T1 - Ana cria uma ocorrência
$corpoAna = [ordered]@{
    categoria = "buraco"
    descricao = "Buraco na faixa de rodagem junto ao passeio."
    localizacao = [ordered]@{
        lat = 40.2810
        lng = -7.5040
    }
    recusadas = @()
}

$t1 = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Ana `
    -Chave $ChaveT1 `
    -Body $corpoAna

Confirmar ($t1.Status -eq 201) "T1: Ana cria uma ocorrência (201)."
Confirmar ($t1.Body.resultado -eq "criada") "T1: resultado criada."
Confirmar ($t1.Body.ocorrencia.comunicacoes -eq 1) "T1: comunicacoes igual a 1."

$idOcorrencia = $t1.Body.ocorrencia.id

Write-Host "ID da ocorrência criada: $idOcorrencia"

# T2 - Bruno comunica o mesmo buraco a cerca de 8 metros
$corpoBruno = [ordered]@{
    categoria = "buraco"
    descricao = "Buraco na faixa de rodagem junto ao passeio."
    localizacao = [ordered]@{
        lat = 40.281072
        lng = -7.5040
    }
    recusadas = @()
}

$t2 = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Bruno `
    -Chave $ChaveT2 `
    -Body $corpoBruno

Confirmar ($t2.Status -eq 200) "T2: Bruno reforça a ocorrência existente (200)."
Confirmar ($t2.Body.resultado -eq "reforcada") "T2: resultado reforcada."
Confirmar ($t2.Body.ocorrencia.id -eq $idOcorrencia) "T2: mantém o mesmo ID."
Confirmar ($t2.Body.ocorrencia.comunicacoes -eq 2) "T2: comunicacoes igual a 2."

# T3 - Bruno comunica novamente, mas já tinha reforçado
$t3 = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Bruno `
    -Chave $ChaveT3 `
    -Body $corpoBruno

Confirmar ($t3.Status -eq 200) "T3: pedido repetido do mesmo cidadão (200)."
Confirmar ($t3.Body.resultado -eq "ja-comunicada") "T3: resultado ja-comunicada."
Confirmar ($t3.Body.ocorrencia.comunicacoes -eq 2) "T3: comunicacoes continua em 2."

# T4 - Carla comunica um semáforo próximo.
# É uma nova ocorrência porque pertence a outra categoria.
$corpoCarla = [ordered]@{
    categoria = "semaforo"
    descricao = "Semaforo com funcionamento irregular no cruzamento."
    localizacao = [ordered]@{
        lat = 40.281072
        lng = -7.5040
    }
    recusadas = @()
}

$t4 = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Carla `
    -Chave $ChaveT4 `
    -Body $corpoCarla

Confirmar ($t4.Status -eq 201) "T4: semáforo cria uma nova ocorrência (201)."
Confirmar ($t4.Body.resultado -eq "criada") "T4: resultado criada."

# T5 - Repetir exatamente o pedido T2 com a mesma chave
$t5 = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Bruno `
    -Chave $ChaveT2 `
    -Body $corpoBruno

Confirmar ($t5.Status -eq 200) "T5: repetição com a mesma chave (200)."
Confirmar (
    [string]$t5.Headers["Idempotent-Replayed"] -eq "true"
) "T5: cabeçalho Idempotent-Replayed igual a true."

# T5 - Utilizar a mesma chave com dados diferentes
$corpoAlterado = [ordered]@{
    categoria = "buraco"
    descricao = "Descrição diferente para testar o conflito da chave."
    localizacao = [ordered]@{
        lat = 40.281072
        lng = -7.5040
    }
    recusadas = @()
}

$t5Conflito = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias" `
    -Cidadao $Bruno `
    -Chave $ChaveT2 `
    -Body $corpoAlterado

Confirmar ($t5Conflito.Status -eq 409) "T5: mesma chave com dados diferentes (409)."

# T6 - Administrador marca a ocorrência como resolvida
# O token tem de corresponder ao ADMIN_TOKEN do ficheiro .env.
$adminToken = "ReportaAdmin2026"

$t6Patch = Invoke-Reporta -Method "PATCH" `
    -Path "/v1/admin/ocorrencias/$idOcorrencia" `
    -AdminToken $adminToken `
    -Body ([ordered]@{ estado = "resolvida" })

Confirmar ($t6Patch.Status -eq 200) "T6: administrador altera o estado (200)."
Confirmar ($t6Patch.Body.estado -eq "resolvida") "T6: estado resolvida."

# T6 - Carla tenta reforçar a ocorrência resolvida
$t6Reforco = Invoke-Reporta -Method "POST" `
    -Path "/v1/ocorrencias/$idOcorrencia/reforcos" `
    -Cidadao $Carla `
    -Chave $ChaveT6 `
    -Body ([ordered]@{})

Confirmar ($t6Reforco.Status -eq 410) "T6: reforço de ocorrência resolvida (410)."

# T7 - Bruno consulta as alterações desde o cursor zero
$t7 = Invoke-Reporta -Method "GET" `
    -Path "/v1/ocorrencias/alteracoes?desde=0" `
    -Cidadao $Bruno

Confirmar ($t7.Status -eq 200) "T7: consulta de alterações (200)."

$alteracoes = @($t7.Body.alteracoes)

Confirmar (
    @($alteracoes | Where-Object { $_.id -eq $idOcorrencia }).Count -eq 1
) "T7: Bruno recebe a ocorrência que reforçou."

$cursor = $t7.Body.cursor

# Consultar novamente a partir do cursor devolvido
$t7Seguinte = Invoke-Reporta -Method "GET" `
    -Path "/v1/ocorrencias/alteracoes?desde=$cursor" `
    -Cidadao $Bruno

Confirmar ($t7Seguinte.Status -eq 200) "T7: segunda consulta (200)."
Confirmar (@($t7Seguinte.Body.alteracoes).Count -eq 0) "T7: não existem novas alterações."

Write-Host "`n========== TODOS OS TESTES T1-T7 PASSARAM ==========`n" -ForegroundColor Green
