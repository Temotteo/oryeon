# ORYEON

Site responsivo em português de Portugal, simulador de domótica, gestão de preços e histórico persistente em PostgreSQL. Frontend HTML/CSS/JavaScript, servidor Node.js e driver `pg`.

## Executar localmente

Requer Node.js 22 ou superior e npm.

```sh
npm ci
npm start
```

Abrir http://localhost:3000. Sem `DATABASE_URL`, a pré-visualização funciona em memória: os dados desaparecem ao reiniciar. Em produção, o servidor recusa iniciar sem PostgreSQL.

Definir variáveis de ambiente antes de iniciar (não colocar segredos no Git):

- `DATABASE_URL`: ligação PostgreSQL. No Render usar a ligação interna, na mesma região.
- `ADMIN_PASSWORD`: palavra-passe com pelo menos 12 caracteres para `/admin`.
- `PORT`: porta, por defeito 3000; definida automaticamente pelo Render.
- `NODE_ENV=production`: exige base de dados.

O servidor cria as tabelas e os índices no primeiro arranque. As alterações de preços são transacionais, com controlo de versão para evitar sobrepor alterações simultâneas.

## Render

O `render.yaml` prepara um Web Service e uma base PostgreSQL em Frankfurt, com planos pagos. Rever os planos no painel antes de criar os recursos. Configuração segundo a [referência oficial de Blueprints](https://render.com/docs/blueprint-spec).

1. Publicar este código no repositório `Temotteo/oryeon`.
2. No Render, criar um **Blueprint** a partir desse repositório.
3. Definir `ADMIN_PASSWORD` quando solicitado. A ligação à base de dados é configurada pelo Blueprint.
4. Após o deploy, abrir `/admin`, rever todos os preços e retirar a opção de valores demonstrativos apenas quando estiverem validados.
5. Configurar `www.oryeon.pt` em Custom Domains no Render e aplicar os registos DNS indicados no painel.

Se já existir uma base de dados, criar apenas o Web Service com `npm ci && npm run check` como build e `npm start` como start. Configurar `DATABASE_URL` com a ligação interna dessa base, em vez de criar uma segunda. Ativar e verificar a política de backups apropriada no Render.

## Preços e histórico

### Gestão de gastos

Em `/admin`, a secção **Gastos** permite criar e editar despesas com descrição, data, valor total em euros (incluindo IVA quando aplicável), categoria, fornecedor, referência de projeto e notas. Pode marcar cada despesa como paga ou pendente, filtrar por mês/categoria/pagamento e consultar os totais de todos os registos filtrados, mesmo quando a lista tem várias páginas.

Os valores são guardados em cêntimos inteiros na tabela PostgreSQL `expenses`, criada automaticamente no arranque. O arquivo é reversível através do filtro **Arquivados** e do botão **Restaurar**. Edições simultâneas são protegidas por versão. Todos os endpoints de gastos exigem autenticação de administrador. Esta área é um registo de despesas, sem pagamentos automáticos nem substituição de software de contabilidade.

### Receitas e saldo mensal

Em **Receitas**, registe descrição, data, valor total (incluindo IVA quando aplicável), categoria, cliente, referência de projeto e notas. Marque como recebido ou pendente. A tabela `revenues` é criada automaticamente no PostgreSQL, sem alterar os gastos existentes. Edição, arquivo reversível, filtros e proteção contra alterações simultâneas funcionam como nos gastos.

Em **Saldo mensal**, selecione o mês para comparar todos os movimentos ativos desse período, independentemente da paginação e dos filtros usados nas outras secções:

- **Saldo previsto:** receitas totais menos gastos totais, incluindo pendentes.
- **Saldo liquidado:** receitas marcadas como recebidas menos gastos marcados como pagos, pela data registada em cada movimento.
- **Por receber / por pagar:** valores pendentes do mês.

O resumo exclui movimentos arquivados e mostra saldos negativos. É um resumo dos registos do mês, não o saldo bancário: não há data separada de liquidação nem saldo inicial acumulado. Valores monetários são calculados em cêntimos inteiros.

O separador **Saldo mensal** inclui gráficos dos últimos 6 ou 12 meses até ao mês selecionado: barras de receitas/gastos e linha do saldo mensal (não acumulado). O seletor distingue valores registados, incluindo pendentes, de receitas recebidas/gastos pagos. Meses sem movimentos aparecem a zero; arquivados são excluídos. Uma tabela apresenta todos os valores exatos e os gráficos podem ser deslocados horizontalmente em ecrãs pequenos. O endpoint autenticado `/api/finance/evolution` agrega os dados no PostgreSQL numa única consulta.

### Propostas comerciais

Em **Admin → Propostas**, crie e edite propostas ORYEON com dados do cliente/obra, identificação fiscal e morada do emissor, validade, apresentação e condições gerais. O modelo por especialidades prepara secções de elétrica, ITED, iluminação, domótica, gestão de potência, segurança, som e fotovoltaico, sem copiar preços ou dados do fornecedor do documento de referência. Pode acrescentar, reordenar e remover secções, adicionar materiais/serviços e marcar secções como opcionais.

Cada linha indica descrição, quantidade (até três casas decimais), unidade, preço unitário, taxa de IVA e se o preço já inclui IVA. O servidor recalcula os totais em cêntimos, arredondados por linha, separa base e imposto e exclui opções do total principal. Limites: 30 secções, 100 linhas por secção e 300 linhas por proposta. Valores desta área são independentes da tabela do simulador.

As tabelas PostgreSQL `proposals` e `proposal_revisions` são criadas automaticamente no arranque. A referência sequencial começa em **ORP00001**; cada gravação cria uma revisão do documento, em transação e com controlo de concorrência. É possível pesquisar, duplicar uma proposta e descarregar o PDF de qualquer revisão. Sem PostgreSQL, os dados de teste são temporários. As APIs de consulta, edição, revisões e PDF exigem a sessão de administrador; não existem links públicos para documentos de clientes.

O PDF, gerado no servidor com PDFKit, inclui identidade/contactos ORYEON, resumo por secção, detalhe, opções, condições e numeração de páginas. **O envio é manual:** descarregue e anexe o PDF ao email ou WhatsApp do cliente. O estado Rascunho/Enviada/Aceite/Recusada é manual; guardar ou descarregar não envia mensagens. Uma proposta aceite não cria receitas automaticamente, e o documento não é uma fatura. Não são necessárias novas variáveis no Render: o deploy instala a dependência e usa a base existente.

### Simulador

- `pricing.json` contém exclusivamente os valores de arranque, atualmente demonstrativos.
- `/admin` permite alterar preços unitários, custo de integração, percentagem de instalação, amplitude do intervalo, multiplicadores e WhatsApp.
- `pricing_versions` conserva todas as tabelas de preços. A gestão mostra as 25 versões mais recentes.
- `simulations` conserva a configuração e o resultado calculado no servidor, associados à versão de preços. A gestão permite consultar páginas de 25 resultados.
- As alterações futuras não recalculam simulações antigas.
- Cada simulação tem uma referência pública sequencial (`OR0001`, `OR0002`, …), atribuída por uma sequência PostgreSQL e preservada entre reinícios. A migração adiciona referências aos registos existentes sem substituir os UUIDs anteriores, que continuam visíveis na gestão. Podem existir saltos na numeração após operações abortadas.
- O WhatsApp e o resumo descarregado usam uma mensagem orientada ao cliente, sem versão da tabela, nível de personalização nem quantidades. A gestão mantém esses detalhes.
- A área sugere quantidades; o preço é calculado pelas quantidades efetivamente escolhidas. O perfil profissional não aumenta o preço.
- A estimativa arredonda o limite inferior para baixo e o superior para cima, em múltiplos de 50 €. Os valores excluem IVA.
- A sessão de gestão dura uma hora e é mantida só em memória; reiniciar o servidor exige novo login. Esta versão destina-se a uma única instância do servidor.

O WhatsApp abre uma mensagem com referência e resumo; não envia mensagens automaticamente. Contactos configurados: `351939648882`, `geral@oryeon.pt`.

## Validação

```sh
npm run check
npm test
```

Os testes cobrem cálculo, multiplicadores, validação, proteção da gestão, atualizações de preço, conflitos de versão e preservação do resultado histórico no modo de pré-visualização. A integração real com PostgreSQL deve também ser verificada após disponibilizar a base de dados.

## Imagem e identidade

A identidade azul profundo/dourado e o símbolo vetorial são inspirados na referência fornecida. A fotografia ilustrativa de interior vem de [Unsplash](https://images.unsplash.com/photo-1600210492486-724fe5c67fb0) e está guardada localmente; não é apresentada como projeto realizado pela ORYEON. Substituir pelo logótipo vetorial oficial quando disponível.
