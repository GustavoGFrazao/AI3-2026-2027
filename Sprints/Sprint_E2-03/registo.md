# Reporta — Sprint E2-03

## 5. Persistência e concorrência

A persistência passou para MongoDB através de Mongoose. Foram observadas as quatro coleções e a criação de uma ocorrência. A repetição do pedido devolveu `Idempotent-Replayed: true`.

![Coleções MongoDB](evidencias/01-colecoes.png)

![Ocorrência persistida](evidencias/02-ocorrencia.png)

![Cabeçalho de repetição](evidencias/03-idempotencia.png)

### Antes de avançar (4.2)

A consulta prévia não impede duplicados: dois pedidos podem encontrar a mesma ausência antes de qualquer escrita. Com operações assíncronas, um await permite intercalar pedidos. A solução implementada no servidor é uma fila global de promessas que serializa as escritas e as leituras do cursor, incluindo a sequência procurar, decidir e escrever. É mais conservadora do que uma fila por categoria e protege a ordem das versões numa única instância do servidor; não constitui um bloqueio distribuído. O contador usa `$inc` com `findOneAndUpdate` e `upsert`. O reforço usa `updateOne` condicionado ao cidadão ainda não constar e à ocorrência não estar resolvida, com `$inc` e `$addToSet`. O modelo de chaves define unicidade por cidadão e chave e TTL de 86400 segundos. A validação concorrente e após reinício ainda está por documentar.

## 6. IndexedDB, cache e formulário

A base reporta-bd contém as lojas meta, minhas, ocorrencias e pendentes. A cache interface-v1 contém 11 recursos da interface. A aplicação abriu com a rede desativada nas DevTools e utilizou dados locais. Não foram observadas respostas /v1 na cache apresentada. A instalação efetiva da PWA e o arranque em modo avião do sistema ainda não foram comprovados.

![Estrutura local](evidencias/04-indexeddb.png)

![Interface sem rede](evidencias/05-interface-offline.png)

![Cache da interface](evidencias/06-cache.png)

O GPS apresentou aviso com precisão insuficiente e deixou de o apresentar com precisão simulada de 5 m. O marcador foi deslocado e as coordenadas mudaram. Sem rede, o mapa desapareceu, mantendo-se o formulário utilizável.

![Aviso de precisão](evidencias/07-aviso-gps.png)

![Mapa inicial](evidencias/08-mapa.png)

![Marcador ajustado](evidencias/09-marcador.png)

![Formulário sem mapa](evidencias/10-mapa-offline.png)

![Mapa após recuperar rede](evidencias/11-mapa-online.png)

## 7. Cenários no browser (4.7)

O enunciado da sprint remete para as alíneas (a) a (i), mas não reproduz o texto integral dessas alíneas. Os cenários abaixo são organizados por comportamento observado, sem atribuir letras não confirmadas.

### Ocorrências semelhantes — É esta / É outra

A candidata n.º 1 foi apresentada a 0 m, com uma comunicação. Ao escolher É esta, a vista apresentou Juntada à n.º 1 (2 comunicações). Ao escolher É outra num novo teste, foi criada a ocorrência n.º 2. O MongoDB mostrou dois documentos, com 2 e 1 comunicações, respetivamente.

![Candidata encontrada](evidencias/12-candidata.png)

![Reforço confirmado](evidencias/13-reforco.png)

![Nova ocorrência](evidencias/14-outra.png)

![Resultado no servidor](evidencias/15-mongodb-resultados.png)

### Fotografia e repetição pelo mesmo cidadão

A fotografia apresentada no formulário tinha 242 KB, abaixo do limite de 300 KB. Foi criada a ocorrência n.º 3, e a coleção fotografias mostrou um campo binário associado ao ID 3. Uma consulta posterior mostrou a fotografia na candidata. A vista apresentou também Já tinha comunicado para esse problema.

![Fotografia no formulário](evidencias/16-fotografia.png)

![Ocorrência criada](evidencias/17-criada-foto.png)

![Fotografia binária](evidencias/18-foto-mongodb.png)

![Candidata com fotografia](evidencias/19-candidata-foto.png)

### Comunicação offline e recuperação da ligação

Com Offline ativo, a comunicação ficou na loja pendentes com estado pendente, chave própria e zero tentativas. Após recuperar a rede, a loja ficou vazia e a vista apresentou Criada — n.º 5.

![Comunicação local](evidencias/20-pendente.png)

![Fila após sincronização](evidencias/21-fila-vazia.png)

![Ocorrência n.º 5 e resultado já tinha comunicado](evidencias/22-confirmacao.png)

### Timeout na consulta de semelhantes

Foi configurada latência de 5000 ms. O pedido semelhantes foi cancelado ao fim de 3,01 s e a comunicação foi guardada no dispositivo. A rede ainda estava disponível e foram observadas respostas 200 posteriores.

![Perfil de latência](evidencias/23-perfil-timeout.png)

![Cancelamento após três segundos](evidencias/24-timeout.png)

### Correção do contador de pendentes

Num novo teste offline, Problemas Sala 8 apareceu como Por enviar (0 tentativas) e o cabeçalho passou a Sem ligação. Por enviar: 1. Após recuperar a ligação, o cabeçalho passou a Sincronizado. Por enviar: 0. A confirmação individual desta última comunicação não aparece na captura final.

![Contador com uma pendente](evidencias/25-contador-offline.png)

![Contador após recuperar rede](evidencias/26-contador-online.png)

## 8. Tabela de gatilhos

| Gatilho | Chrome | Firefox | Quem sincroniza | Resultado no servidor |
|---|---|---|---|---|
| Nova pendente com rede | Observado | Por testar | Service worker | Criação ou reforço confirmado |
| Recuperação da rede com página aberta | Observado | Por testar | Service worker | Ocorrência n.º 5 criada |
| Arranque | Por isolar | Por testar | Service worker | Por confirmar |
| Separador volta a ficar visível | Por isolar | Por testar | Service worker | Por confirmar |
| Background Sync com aplicação fechada | Por testar | Não aplicável ao plano B | Service worker | Por confirmar |
| Falha temporária e nova tentativa | Por testar | Por testar | Service worker | Por confirmar |

## 9. Fusão de uma pendente local (4.3)

Quando o servidor associa uma comunicação a uma ocorrência existente, confirmarPendente deve executar numa única transação a remoção da pendente, a gravação em minhas com o idLocal e o ID da ocorrência devolvida, e o put em ocorrencias com os dados atualizados. A chave da ocorrência existente é reutilizada, sem criar um segundo registo local para o mesmo problema. Se uma escrita falhar, a transação deve abortar por inteiro. Assim não se perde uma comunicação nem se mantém uma pendente já confirmada. O teste específico de fusão offline e a inspeção das três lojas ainda precisam de evidência.

## 10. Verificações ainda em falta

- Obter o texto integral da etapa 4.7 para associar as evidências às alíneas (a) a (i).
- Repetir T1 a T7 com MongoDB, testar reinício, repetição idempotente após reinício, índices TTL e pedidos simultâneos de criação e reforço.
- Instalar a PWA e testar modo avião com fotografia e localização, incluindo sincronização com a aplicação fechada.
- Testar Firefox, plano B e SIMULAR_503=3 com registo dos intervalos.
- Testar fusão offline numa ocorrência existente e verificar pendentes, minhas e ocorrencias.
- Testar SIMULAR_PERDA_RESPOSTA=1 num reforço, falha de rede/5xx sem perda de pendentes e erros 400/404/409/410 com continuação da fila; verificar também 401.
- Testar reforço de ocorrência entretanto resolvida (410), ação alternativa e PATCH de administração refletido sem recarregar.
- Verificar interface móvel, gatilhos isolados e restantes requisitos de implementação não demonstrados pelas capturas.
