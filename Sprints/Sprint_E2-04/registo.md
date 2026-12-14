# Reporta — Sprint E2-04

## 5. Persistência e concorrência

A persistência passou para MongoDB através de Mongoose. Foram utilizadas as coleções da base de dados `reporta`, incluindo as coleções de ocorrências, fotografias e chaves de idempotência.

A criação de uma ocorrência foi confirmada na base de dados. A repetição de um pedido com a mesma chave de idempotência foi testada e reconhecida pelo servidor, que devolveu o cabeçalho `Idempotent-Replayed: true` nos testes T1–T7.

![Coleções MongoDB](evidencias/01-colecoes.png)

![Ocorrência persistida](evidencias/02-ocorrencia.png)

![Cabeçalho de repetição](evidencias/03-idempotencia.png)

### Antes de avançar (4.2)

A consulta prévia não impede duplicados: dois pedidos podem encontrar a mesma ausência antes de qualquer escrita. Com operações assíncronas, um `await` permite intercalar pedidos.

A solução implementada no servidor é uma fila global de promessas que serializa as escritas e as leituras do cursor, incluindo a sequência procurar, decidir e escrever. É mais conservadora do que uma fila por categoria e protege a ordem das versões numa única instância do servidor; não constitui um bloqueio distribuído.

O contador utiliza `$inc` com `findOneAndUpdate` e `upsert`. O reforço utiliza `updateOne`, condicionado a o cidadão ainda não constar e a ocorrência não estar resolvida, com `$inc` e `$addToSet`.

O modelo de chaves de idempotência define unicidade por cidadão e chave, bem como um índice TTL de 86400 segundos.

Os testes T1–T7 foram executados com sucesso. A simulação de perda de resposta e a repetição do pedido foram também testadas no cenário (f).

Não foi realizada uma validação específica de concorrência entre vários pedidos simultâneos nem um teste específico de idempotência após reinício do servidor.

## 6. IndexedDB, cache e formulário

A base de dados local `reporta-bd` contém as lojas:

- `meta`;
- `minhas`;
- `ocorrencias`;
- `pendentes`.

A cache da interface foi atualizada para `interface-v2`, contendo os recursos necessários à utilização da aplicação sem ligação à Internet.

A aplicação foi testada com a rede desativada nas DevTools e utilizou os dados locais. Os pedidos à API não são guardados na cache da interface.

A instalação efetiva da PWA e o arranque em modo avião do sistema operativo não foram comprovados.

![Estrutura local](evidencias/04-indexeddb.png)

![Interface sem rede](evidencias/05-interface-offline.png)

![Cache da interface](evidencias/06-cache.png)

O GPS apresentou um aviso quando a precisão era insuficiente. Para os testes de localização foram utilizadas coordenadas simuladas, permitindo reproduzir posições específicas e verificar a deteção de ocorrências semelhantes.

O marcador foi deslocado e as coordenadas foram atualizadas. Sem rede, o mapa deixou de estar disponível, mantendo-se o formulário utilizável.

![Aviso de precisão](evidencias/07-aviso-gps.png)

![Mapa inicial](evidencias/08-mapa.png)

![Marcador ajustado](evidencias/09-marcador.png)

![Formulário sem mapa](evidencias/10-mapa-offline.png)

![Mapa após recuperar rede](evidencias/11-mapa-online.png)

## 7. Cenários no browser (4.7)

Foram realizados os cenários de (a) a (i), utilizando o Chrome e vários perfis do Firefox para simular cidadãos diferentes.

### (a) Criação de ocorrências sem ligação

Com a rede desativada, foram criadas duas ocorrências: uma da categoria Buraco e outra da categoria Iluminação.

As duas comunicações ficaram guardadas localmente na loja `pendentes`, com zero tentativas de envio. A aplicação apresentou o estado «Sem ligação. Por enviar: 2».

![Criação offline de duas ocorrências](evidencias/27-cenario-a-criacao-offline.png)

### (b) Sincronização após recuperar a ligação

Depois de recuperar a ligação à Internet, as comunicações pendentes foram enviadas para o servidor. A aplicação passou a apresentar «Sincronizado. Por enviar: 0» e as ocorrências foram identificadas como criadas, com os respetivos números.

Foi também testada a API Background Sync no Chrome. O registo da tarefa `sincronizar-reporta` foi confirmado através de `reg.sync.getTags()`, e a sincronização foi observada após recuperar a ligação.

A execução em Firefox apresentou uma limitação: o navegador não disponibilizou a API Background Sync, sendo necessário recorrer ao mecanismo alternativo através de mensagens para o Service Worker.

### (c) Reforço de uma ocorrência por outro cidadão

Foi utilizado um segundo perfil do Firefox para simular um cidadão diferente. A localização foi ajustada para coincidir com a ocorrência n.º 3, criada anteriormente no Chrome.

A aplicação identificou a ocorrência semelhante a uma distância de 0 metros, com uma comunicação. Ao escolher «É esta», o cidadão reforçou a ocorrência existente.

O resultado apresentado foi «Juntada à n.º 3 (2 comunicações)», confirmando que não foi criada uma nova ocorrência.

![Reforço por outro cidadão](evidencias/28-cenario-c-reforco-entre-cidadaos.png)

### (d) Reforço offline de uma ocorrência existente

Num segundo perfil do Firefox, foi desativada a ligação à Internet e realizado um reforço da ocorrência n.º 3.

A comunicação ficou guardada localmente, na loja `pendentes`, com zero tentativas. Depois de recuperar a ligação, foi sincronizada e associada à ocorrência n.º 3.

O resultado passou a apresentar «Juntada à n.º 3 (3 comunicações)».

A loja `minhas` foi consultada para confirmar a associação entre o cidadão, a ocorrência n.º 3 e o resultado `reforcada`.

![Reforço offline](evidencias/29-cenario-d-reforco-offline.png)

![Reforço sincronizado](evidencias/30-cenario-d-reforco-sincronizado.png)

![Associação na IndexedDB](evidencias/31-cenario-d-indexeddb-associacao.png)

### (e) Escolha de «É outra»

Foi criado um novo perfil do Firefox e utilizada a localização da ocorrência n.º 3.

Depois de a aplicação apresentar a ocorrência semelhante, foi selecionada a opção «É outra». A aplicação criou uma nova ocorrência, com o número 7, em vez de reforçar a ocorrência existente.

![Criação de nova ocorrência](evidencias/32-cenario-e-nova-ocorrencia.png)

### (f) Perda da resposta e idempotência

Foi ativada a variável `SIMULAR_PERDA_RESPOSTA=1` no ficheiro `.env`, provocando a perda simulada da primeira resposta do servidor.

O código do servidor guarda primeiro a chave de idempotência na coleção `ChaveIdempotencia` e só depois envia a resposta. Quando a resposta é perdida, a repetição do pedido com a mesma chave pode ser reconhecida e respondida a partir do registo persistido, evitando a duplicação da operação.

O teste foi realizado com um cidadão que ainda não tinha reforçado a ocorrência n.º 3. Após o processo, a aplicação apresentou o reforço associado à ocorrência existente e o contador passou a 5 comunicações.

A simulação foi posteriormente desativada, através de `SIMULAR_PERDA_RESPOSTA=0`.

![Reforço idempotente](evidencias/33-cenario-f-reforco-idempotente.png)

### (g) Três erros HTTP 503 e nova tentativa

Foi configurada a variável `SIMULAR_503=3` para provocar três respostas HTTP 503 consecutivas.

Foi criada uma comunicação enquanto o Chrome estava offline. Depois de recuperar a ligação, foram observadas três tentativas com resposta 503, seguidas de uma quarta tentativa com resposta 200.

A consulta de alterações também devolveu 200. No final, a aplicação apresentou «Sincronizado. Por enviar: 0», confirmando que a comunicação foi enviada com sucesso.

A interface apresentou ainda o estado «Por enviar (3 tentativas)» durante as falhas.

Os intervalos exatos entre tentativas não foram registados, pelo que não são apresentados valores temporais neste relatório.

![Três erros 503](evidencias/34-cenario-g-tres-erros-503.png)

![Sincronização concluída](evidencias/35-cenario-g-sincronizacao-concluida.png)

### (h) Atualização do estado através de PATCH

Foi utilizado o pedido administrativo `PATCH /v1/admin/ocorrencias/3` para alterar o estado da ocorrência n.º 3 para `resolvida`.

O servidor respondeu com HTTP 200 e devolveu a ocorrência atualizada.

A aplicação aberta no Chrome refletiu a alteração para «Estado: resolvida» sem ser necessário recarregar a página.

![Atualização do estado sem recarregar](evidencias/36-cenario-h-atualizacao-estado-sem-recarregar.png)

### (i) Reforço offline de uma ocorrência entretanto resolvida

Foi criada a ocorrência n.º 8, com a descrição «Teste do cenário i - reforço de ocorrência resolvida.».

Inicialmente, a ocorrência foi guardada no dispositivo com o estado `por tratar`. Posteriormente, através de um pedido administrativo PATCH, o servidor alterou o seu estado para `resolvida`.

Sem atualizar a cópia local, foi desativada a ligação à Internet e tentado um reforço da ocorrência n.º 8.

A aplicação encontrou a ocorrência na sua base de dados local, a uma distância de 0 metros, e permitiu selecionar «É esta». O reforço ficou guardado na loja `pendentes` com:

- `tipo`: `reforco`;
- `ocorrenciaId`: `8`;
- `tentativas`: `0`;
- `estado`: `pendente`.

Depois de executar a sincronização, o servidor rejeitou o reforço por a ocorrência já estar resolvida. A IndexedDB passou a apresentar:

- `tentativas`: `1`;
- `estado`: `erro`;
- `erro`: «Esta ocorrência já foi resolvida.».

Este resultado confirma que a aplicação preserva a comunicação e regista a rejeição definitiva, sem a tratar como uma nova ocorrência.

![Reforço offline da ocorrência resolvida](evidencias/37-cenario-i-reforco-offline.png)

![Rejeição da ocorrência resolvida na IndexedDB](evidencias/38-cenario-i-rejeicao-ocorrencia-resolvida.png)

![Erro apresentado na aplicação após a rejeição do reforço](evidencias/39-cenario-i-erro-apresentado-na-aplicacao.png)

### Vídeo de demonstração

O vídeo de demonstração dos cenários (b), (d) e (f), com duração máxima de três minutos, será disponibilizado na pasta `evidencias`, com o nome `video-demonstracao.mp4`.

## 8. Tabela de gatilhos

| Gatilho | Chrome | Firefox | Quem sincroniza | Resultado observado |
|---|---|---|---|---|
| Nova pendente com rede | Observado | Observado | Aplicação / mecanismo disponível no navegador | Comunicação enviada |
| Recuperação da rede com página aberta | Observado | Observado | Service Worker / mecanismo alternativo | Pendentes sincronizadas |
| Arranque | Não isolado | Não isolado | Service Worker | Não isolado |
| Separador volta a ficar visível | Não isolado | Não isolado | Aplicação | Não isolado |
| Background Sync | API disponível e testada | API não disponível | Service Worker | Chrome registou e executou tarefa |
| Falha temporária e nova tentativa | Observado | Não validado com o mesmo mecanismo | Service Worker | Três respostas 503 seguidas de 200 |

O Firefox não disponibilizou `reg.sync`, pelo que foi necessário recorrer ao mecanismo alternativo através de `postMessage` para o Service Worker.

## 9. Fusão de uma pendente local (4.3)

Quando o servidor associa uma comunicação a uma ocorrência existente, `confirmarPendente` deve executar numa única transação a remoção da pendente, a gravação em `minhas` com o `idLocal` e o ID da ocorrência devolvida, e a atualização da loja `ocorrencias` com os dados atualizados.

A chave da ocorrência existente é reutilizada, sem criar um segundo registo local para o mesmo problema. Se uma escrita falhar, a transação deve abortar por inteiro.

O cenário (d) permitiu verificar a fusão de uma comunicação offline com uma ocorrência existente. A loja `minhas` foi consultada e apresentou o cidadão, a ocorrência n.º 3 e o resultado `reforcada`.

## 10. Testes e verificações

### 10.1. Testes T1–T7 com MongoDB Atlas

Os testes T1 a T7 foram executados através do script `servidor/testes-T1-T7.ps1`, com o servidor ligado ao MongoDB Atlas.

Foi realizada uma execução na instalação principal e, posteriormente, uma instalação limpa numa pasta temporária, sem copiar `node_modules` nem o ficheiro `.env` original. As dependências foram instaladas com `npm ci` e os testes foram executados numa base de dados separada, denominada `reporta_teste_limpo`.

Na instalação limpa, todos os testes T1–T7 passaram.

| Teste | Resultado obtido | Validação |
|---|---|---|
| T1 | 201 — criada | Ana criou uma ocorrência com uma comunicação. |
| T2 | 200 — reforcada | Bruno reforçou a ocorrência existente; o ID manteve-se e o contador passou a 2. |
| T3 | 200 — ja-comunicada | A segunda comunicação de Bruno não aumentou o contador. |
| T4 | 201 — criada | Carla criou uma ocorrência independente de categoria diferente. |
| T5 | 200 e 409 | A repetição da mesma chave foi reconhecida; a reutilização da chave com dados diferentes foi rejeitada. |
| T6 | 200 e 410 | A ocorrência foi marcada como resolvida e deixou de aceitar reforços. |
| T7 | 200 e 200 | A consulta devolveu a alteração esperada e a consulta seguinte, usando o cursor, não devolveu novas alterações. |

**Resultado:** todos os testes T1–T7 passaram na execução realizada na instalação limpa.

Esta validação confirma o comportamento observado nessa execução, mas não substitui o teste final de clonagem da tag `entrega-final`.

### 10.2. Verificações complementares

Foram realizadas as seguintes verificações complementares:

- Persistência do armazenamento através de `navigator.storage.persist()` no Chrome e no Firefox.
- Auditoria de acessibilidade com Lighthouse, em modo Mobile.
- Navegação pela interface através da tecla `Tab`.

No teste de persistência, o Chrome devolveu `false`, indicando que não concedeu a persistência do armazenamento. O Firefox devolveu `true`, indicando que a persistência estava concedida.

Na primeira auditoria Lighthouse, a aplicação obteve 94/100 pontos, tendo sido identificado um problema de contraste nos elementos `body` e `p`. Após a correção das cores em `estilos.css`, a aplicação obteve 100/100 pontos.

A navegação por teclado foi testada com a tecla `Tab`, tendo sido possível percorrer os elementos interativos da página.

Permanecem por realizar ou confirmar:

- Testar pedidos simultâneos de criação e reforço, incluindo a proteção contra duplicados.
- Testar a persistência das chaves de idempotência após reinício do servidor e o comportamento depois da expiração do índice TTL.
- Confirmar a instalação efetiva da PWA e o arranque em modo avião do sistema operativo.
- Isolar e validar os gatilhos de arranque e de regresso do separador à visibilidade.
- Avaliar manualmente os restantes requisitos de acessibilidade, incluindo a ordem do foco, a identificação dos controlos e a apresentação de novos conteúdos.
- Efetuar a clonagem final do repositório a partir da tag `entrega-final` e validar essa cópia.
- Finalizar o vídeo de demonstração com duração máxima de três minutos.
- Efetuar a revisão final do repositório e preparar a entrega.

### Persistência do armazenamento — Chrome

Foi executado o pedido `navigator.storage.persist()` no Chrome.

O resultado foi `false`, tanto antes como depois do pedido, indicando que o navegador não concedeu a persistência do armazenamento.

A estimativa apresentada foi de aproximadamente 10 GB de quota disponível e 178 KB de armazenamento utilizado. Apesar de a persistência não ter sido concedida, a IndexedDB e a cache continuaram funcionais durante os testes.

![Persistência do armazenamento no Chrome](evidencias/40-persistencia-chrome.png)

### Persistência do armazenamento — Firefox

Foi executado o pedido `navigator.storage.persist()` no Firefox.

O resultado foi `true` antes e depois do pedido, indicando que o navegador já tinha concedido a persistência do armazenamento.

A estimativa apresentada foi de aproximadamente 255,5 GB de quota disponível e 185 KB de armazenamento utilizado.

![Persistência do armazenamento no Firefox](evidencias/41-persistencia-firefox.png)

### Comparação entre navegadores

O Chrome não concedeu a persistência do armazenamento (`false`), enquanto o Firefox apresentou persistência concedida (`true`). Apesar desta diferença, ambos permitiram utilizar a IndexedDB e a cache durante os testes.

### Auditoria de acessibilidade — Lighthouse

Foi realizada uma auditoria de acessibilidade com o Lighthouse 13.5.0, utilizando o perfil Mobile e um dispositivo emulado Moto G Power.

Na primeira execução, a aplicação obteve 94/100 pontos. Foi identificado um problema de contraste entre o texto e o fundo, associado aos elementos `body` e `p`.

Após a revisão das cores no ficheiro `estilos.css`, foi realizada uma nova auditoria.

**Resultado final: 100/100 pontos.**

- Auditorias aprovadas: 15.
- Verificações manuais recomendadas: 10.
- Verificações não aplicáveis: 48.

As verificações manuais foram identificadas como aspetos a avaliar adicionalmente, nomeadamente navegação por teclado, ordem do foco e identificação dos controlos.

A navegação por teclado foi também testada manualmente através da tecla `Tab`, tendo sido possível percorrer os elementos interativos da página.

![Resultado final do Lighthouse](evidencias/43-lighthouse-acessibilidade-100.png)

## 11. Reflexão (4.8)

### 1. Problemas distintos dentro do raio de 40 metros

O raio de 40 metros permite identificar ocorrências próximas e evitar a criação de várias comunicações para o mesmo problema. No entanto, pode também juntar problemas diferentes que se encontram na mesma zona.

Por exemplo, num cruzamento com quatro semáforos, um semáforo avariado e outro apagado podem representar dois problemas distintos, apesar de estarem a menos de 40 metros um do outro.

Para distinguir estas situações sem exigir mais trabalho ao cidadão, poderia ser utilizada informação geográfica adicional, como um mapa dos equipamentos públicos, com a localização individual e um identificador único de cada semáforo. O sistema poderia comparar a localização da comunicação com os equipamentos registados e associá-la ao equipamento mais próximo. Também poderia considerar a orientação ou o sentido da via.

Desta forma, a proximidade geográfica deixaria de ser o único critério para determinar se duas comunicações dizem respeito ao mesmo problema.

### 2. O contador `comunicacoes` mede a urgência?

O contador `comunicacoes` indica quantas comunicações ou reforços estão associados a uma ocorrência, mas não representa necessariamente a sua urgência.

Existem várias situações que podem distorcer este valor. Por exemplo, uma ocorrência numa zona com muito trânsito ou elevada densidade populacional pode receber mais comunicações do que outra numa zona menos movimentada, mesmo que esta última represente um problema mais grave. Além disso, no sistema anónimo, podem existir identificadores diferentes para o mesmo cidadão ou identificadores falsos, o que pode aumentar artificialmente o contador.

Para reduzir estas distorções, poderia ser considerada a identificação de cidadãos distintos, a evolução temporal das comunicações e a gravidade do problema. Também seria importante impedir que vários reforços da mesma identidade fossem contabilizados como apoios independentes.

Com OAuth, passa a ser possível associar as comunicações à mesma conta, mesmo quando são feitas a partir de dispositivos diferentes. Isto permite reduzir a duplicação de identidades associadas a vários dispositivos, embora não elimine a possibilidade de existirem várias contas da mesma pessoa. Assim, o contador continua a ser um indicador de apoio à ocorrência e não uma medida direta da sua urgência.

### 3. Persistência das chaves de idempotência

Inicialmente, se as chaves de idempotência fossem guardadas apenas em memória, um reinício do servidor eliminaria os registos existentes. Por exemplo, se o servidor recebesse uma comunicação, mas a resposta se perdesse, um segundo pedido com a mesma chave poderia chegar depois do reinício. Como o servidor já não teria registo do primeiro pedido, poderia processá-lo novamente, provocando uma duplicação.

Com a criação da coleção `ChaveIdempotencia` no MongoDB, os registos passam a estar guardados de forma persistente, sobrevivendo aos reinícios do servidor. O índice TTL permite ainda eliminar automaticamente as chaves após o período de validade definido.

Contudo, esta proteção tem um limite temporal. Se a segunda tentativa chegar depois de a chave ter expirado e o respetivo registo já ter sido eliminado, o servidor poderá tratar o pedido como uma nova operação. A deteção de ocorrências semelhantes poderá ainda evitar uma duplicação da ocorrência, mas a garantia de idempotência associada à chave já não se mantém.

### 4. Dados pessoais e RGPD

O Reporta pode recolher ou tratar vários dados pessoais, nomeadamente a localização das ocorrências, fotografias que podem incluir pessoas ou matrículas de veículos e, caso seja implementada a autenticação OAuth, dados associados à conta do cidadão, como o identificador da conta e o nome.

Para cumprir o Regulamento Geral sobre a Proteção de Dados (RGPD), seria necessário aplicar medidas como:

- **Minimização dos dados:** recolher apenas a informação necessária para comunicar e acompanhar as ocorrências.
- **Transparência:** informar os cidadãos sobre os dados recolhidos, a finalidade do tratamento e o respetivo período de conservação.
- **Proteção das fotografias:** evitar a recolha desnecessária de rostos e matrículas e, sempre que possível, aplicar técnicas de desfocagem.
- **Segurança:** proteger as comunicações através de HTTPS, restringir o acesso aos dados e proteger as credenciais e os segredos utilizados pelo servidor.
- **Conservação limitada:** definir prazos de conservação e eliminar ou anonimizar os dados quando deixarem de ser necessários.
- **Direitos dos titulares:** disponibilizar mecanismos adequados para o exercício dos direitos de acesso, retificação, apagamento e outros direitos previstos no RGPD.

No caso da autenticação OAuth, também seria importante limitar os dados recebidos do fornecedor ao estritamente necessário e nunca expor ou guardar desnecessariamente os tokens de acesso na aplicação cliente.

## 12. Como arrancar o servidor do zero

### Pré-requisitos

- Node.js instalado;
- npm disponível no terminal;
- Acesso a uma instância MongoDB Atlas;
- Utilizador e palavra-passe da base de dados criados no MongoDB Atlas;
- Endereço IP autorizado no Network Access do Atlas.

### Configuração do MongoDB Atlas

O projeto utiliza o MongoDB Atlas para alojar a base de dados na cloud, evitando a necessidade de instalar e executar o MongoDB localmente.

A base de dados utilizada pela aplicação tem o nome `reporta`. A ligação é realizada através da variável de ambiente `MONGODB_URI`.

Para configurar o acesso:

1. Criar ou selecionar um projeto e um cluster no MongoDB Atlas.
2. Criar um utilizador da base de dados em Database Access.
3. Autorizar o endereço IP do computador em Network Access.
4. No cluster, selecionar Connect e depois Drivers.
5. Copiar a connection string disponibilizada pelo Atlas.
6. Substituir os campos relativos ao utilizador, palavra-passe e cluster, acrescentando o nome da base de dados `reporta` à URI.

### Instalação e configuração

1. Abrir o terminal na pasta `Sprints/Sprint_E2-04/servidor`.
2. Instalar as dependências:

```bash
npm install
```

3. Criar uma cópia do ficheiro `.env.exemplo` com o nome `.env`.
4. Preencher as variáveis de ambiente com os valores adequados:

```env
MONGODB_URI=
ADMIN_TOKEN=
SIMULAR_PERDA_RESPOSTA=0
SIMULAR_503=0
```

A variável `MONGODB_URI` deve conter a ligação ao MongoDB Atlas. A variável `ADMIN_TOKEN` deve conter um token administrativo definido para a instalação.

As variáveis `SIMULAR_PERDA_RESPOSTA` e `SIMULAR_503` devem permanecer a `0` na utilização normal. São utilizadas apenas nos testes de simulação de falhas.

O ficheiro `.env` não deve ser partilhado nem incluído no repositório, pois contém credenciais e configurações privadas.

### Arranque do servidor

Com a base de dados MongoDB disponível e o ficheiro `.env` configurado, executar:

```bash
node --env-file=.env servidor.js
```

O servidor fica disponível localmente no endereço:

```text
http://localhost:3000
```

### Vídeo de demonstração

O vídeo de demonstração dos cenários (b), (d) e (f), com duração máxima de três minutos, será colocado em:

```text
evidencias/video-demonstracao.mp4
```

### Estado da entrega

Antes da entrega final, devem ser confirmados os seguintes elementos:

- Existência do ficheiro `.env.exemplo` com todas as variáveis necessárias e sem credenciais reais.
- Exclusão do ficheiro `.env` através do `.gitignore`.
- Exclusão da pasta `node_modules` do repositório.
- Validação do contrato OpenAPI.
- Execução dos testes T1–T7.
- Existência do vídeo de demonstração com duração máxima de três minutos.
- Criação da tag `entrega-final` no commit final.
- Teste de clonagem limpa a partir da tag `entrega-final`.
